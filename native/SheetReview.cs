using System;
using System.IO;
using System.IO.Compression;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Xml;
using System.Xml.Linq;
using System.Text.RegularExpressions;
using Microsoft.Win32.SafeHandles;

// Parsing and review stay in the local process. Only stage names go to the host.
sealed class SheetReview {
    internal sealed class Row {
        public readonly string Key,Instance,Value;
        public Row(string key,string instance,string value){Key=key;Instance=instance;Value=value;}
    }
    internal sealed class Difference {
        public readonly Row Before,After;
        public Difference(Row a,Row b){Before=a;After=b;}
    }
    [StructLayout(LayoutKind.Sequential)] struct FileID {
        public uint attributes,createdLow,createdHigh,readLow,readHigh,writtenLow,writtenHigh,volume,high,low,links,idHigh,idLow;
    }
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool GetFileInformationByHandle(SafeFileHandle handle,out FileID info);
    internal static void Need(bool ok,string why){if(!ok)throw new InvalidDataException(why);}
    internal static string ID(FileStream f){
        FileID info;Need(GetFileInformationByHandle(f.SafeFileHandle,out info)&&(info.idLow|info.idHigh)!=0,"无法确认本地文件身份。");
        return String.Format("{0:x8}{1:x8}{2:x8}{3:x8}{4:x8}",info.volume,info.idHigh,info.idLow,info.createdHigh,info.createdLow);
    }
    internal static string Hash(Stream s){
        s.Position=0;using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(s)).Replace("-","");
    }
    internal static string Local(string path,string extension){
        var full=Path.GetFullPath(path);
        Need(full.Length>=3&&Char.IsLetter(full[0])&&full[1]==':'&&full[2]==Path.DirectorySeparatorChar&&full.IndexOf(':',2)<0 &&
            Path.GetExtension(full).Equals(extension,StringComparison.OrdinalIgnoreCase) &&
            new DriveInfo(Path.GetPathRoot(full)).DriveType==DriveType.Fixed,"请使用本机固定磁盘上的 "+extension+" 文件。");
        for(var d=new DirectoryInfo(Path.GetDirectoryName(full));d!=null;d=d.Parent)
            Need((d.Attributes&FileAttributes.ReparsePoint)==0,"请使用本地目录，避开链接和云端占位文件。");
        if(File.Exists(full))Need((File.GetAttributes(full)&FileAttributes.ReparsePoint)==0,"不能使用链接或云端占位文件。");
        return full;
    }
    internal static FileStream Open(string path){
        var f=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read);
        if(f.Length>0&&f.Length<=8*1024*1024)return f;
        f.Dispose();throw new InvalidDataException("只接受不超过 8 MiB 的非空文档。");
    }
    static readonly XNamespace S="http://schemas.openxmlformats.org/spreadsheetml/2006/main";
    static readonly XNamespace R="http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    static readonly XNamespace P="http://schemas.openxmlformats.org/package/2006/relationships";
    internal static XDocument Part(ZipArchive z,string name){
        var part=z.GetEntry(name);Need(part!=null&&part.Length<=2097152,"缺少工作表或文档结构过大。");
        var cfg=new XmlReaderSettings{DtdProcessing=DtdProcessing.Prohibit,XmlResolver=null,MaxCharactersInDocument=2097152};
        using(var s=part.Open())using(var xml=XmlReader.Create(s,cfg))return XDocument.Load(xml,LoadOptions.PreserveWhitespace);
    }
    static string Plain(XElement e){
        // Excel adds empty phonetic display properties to edited Chinese text.
        Need(e!=null&&e.Elements(S+"t").Count()==1&&!e.Element(S+"t").HasElements&&
            e.Elements().All(n=>n.Name==S+"t"||n.Name==S+"phoneticPr"&&!n.HasElements&&n.Value.Length==0),
            "只接受单段纯文本，请去掉富文本格式。");
        return e.Element(S+"t").Value;
    }
    static string Text(XElement cell,string[] shared){
        string type=(string)cell.Attribute("t"),text;int i;
        Need(cell.Elements().Count()==1,"检测到公式、空白或异常单元格。请先粘贴为文本值。");
        if(type=="inlineStr")text=Plain(cell.Element(S+"is"));
        else if(type=="s"&&Int32.TryParse((string)cell.Element(S+"v"),out i)&&i>=0&&i<shared.Length)text=shared[i];
        else throw new InvalidDataException("只接受文本单元格。请将数字、公式和日期转换为文本值。");
        Need(!String.IsNullOrWhiteSpace(text)&&text==text.Trim()&&text.Length<=160 &&
            !Regex.IsMatch(text,@"[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]|_[xX][a-fA-F0-9]{4}_"),"每格限 1–160 字符，不含首尾空白、控制符或转义码。");
        return text;
    }
    static string Column(string name){
        switch(name){
            case "编号":case "key":case "订单号":return "key";
            case "实例":case "instance":case "批次":return "instance";
            case "内容":case "value":case "状态":return "value";
            default:return "other:"+name;
        }
    }
    static readonly string Shape="请只保留一个可见工作表，从 A 列连续填写 3–12 列，去掉隐藏、筛选、合并和公式。";
    static SortedDictionary<string,Row> ReadRows(FileStream input,out Dictionary<string,string[]> side){
        side=new Dictionary<string,string[]>(StringComparer.Ordinal);
        input.Position=0;using(var z=new ZipArchive(input,ZipArchiveMode.Read,true)){
            Need(z.Entries.Count<=96&&z.Entries.Sum(e=>e.Length)<=16777216 &&
                z.Entries.Select(e=>e.FullName).Distinct(StringComparer.OrdinalIgnoreCase).Count()==z.Entries.Count,Shape);
            Need(!z.Entries.Any(e=>Regex.IsMatch(e.FullName,@"(vbaProject|externalLinks|connections[.]xml|embeddings|activeX)",RegexOptions.IgnoreCase)),"不支持含外部数据或嵌入对象的表。");
            var book=Part(z,"xl/workbook.xml").Root;
            var sheets=book.Descendants(S+"sheet").ToList();
            Need(book.Name==S+"workbook"&&sheets.Count==1&&((string)sheets[0].Attribute("state")??"visible")=="visible",Shape);
            var rels=Part(z,"xl/_rels/workbook.xml.rels").Root.Elements(P+"Relationship").ToList();
            var edges=rels.Where(e=>(string)e.Attribute("Id")== (string)sheets[0].Attribute(R+"id")).ToList();
            Need(edges.Count==1&&(string)edges[0].Attribute("Type")==R.NamespaceName+"/worksheet" &&
                !rels.Any(e=>(string)e.Attribute("TargetMode")=="External"),Shape);
            var target=(string)edges[0].Attribute("Target")??"";
            Need(Regex.IsMatch(target,@"^(?:/xl/)?worksheets/sheet[1-9][0-9]*[.]xml$"),Shape);
            var root=Part(z,target.StartsWith("/")?target.Substring(1):"xl/"+target).Root;
            Need(root.Name==S+"worksheet"&&root.Elements(S+"sheetData").Count()==1 &&
                !root.Descendants().Any(e=>e.Name==S+"f"||e.Name==S+"mergeCell"||e.Name==S+"autoFilter"||e.Name==S+"tableParts"||e.Name==S+"hyperlinks" ||
                new[]{"1","true"}.Contains((string)e.Attribute("hidden"))),Shape);
            var shared=z.GetEntry("xl/sharedStrings.xml")==null?new string[0]:Part(z,"xl/sharedStrings.xml").Root.Elements(S+"si").Select(Plain).ToArray();
            var rows=root.Element(S+"sheetData").Elements().ToArray();Need(rows.Length>=2&&rows.Length<=257,"请提供表头及 1–256 行记录。");
            var result=new SortedDictionary<string,Row>(StringComparer.Ordinal);string[] names=null;
            for(int i=0;i<rows.Length;i++){
                var cells=rows[i].Elements().ToList();
                Need(rows[i].Name==S+"row"&&(string)rows[i].Attribute("r")== (i+1).ToString()&&cells.Count>=3&&cells.Count<=12&&(names==null||cells.Count==names.Length),Shape);
                string[] values=new string[cells.Count];
                for(int j=0;j<cells.Count;j++){
                    Need(cells[j].Name==S+"c"&&(string)cells[j].Attribute("r")=="ABCDEFGHIJKL"[j].ToString()+(i+1),Shape);
                    values[j]=Text(cells[j],shared);
                }
                if(i==0){
                    names=values.Select(Column).ToArray();
                    Need(names.Distinct().Count()==names.Length&&new[]{"key","instance","value"}.All(names.Contains),"表头须包括：编号、实例、内容。请勿重复或同时使用同义列。");
                    continue;
                }
                string key=values[Array.IndexOf(names,"key")],instance=values[Array.IndexOf(names,"instance")];
                Need(key.Length<=60&&instance.Length<=60&&!result.ContainsKey(key),"编号必须唯一。编号和实例各限 60 字符。");
                side.Add(key,names.Select((n,j)=>new {n,j}).Where(x=>x.n.StartsWith("other:",StringComparison.Ordinal))
                    .OrderBy(x=>x.n,StringComparer.Ordinal).SelectMany(x=>new[]{x.n,values[x.j]}).ToArray());
                result.Add(key,new Row(key,instance,values[Array.IndexOf(names,"value")]));
            }
            return result;
        }
    }
    internal readonly string PathA,PathB;
    readonly string identityA,identityB,hashA,hashB;
    internal readonly List<Difference> Changes=new List<Difference>();
    internal readonly int Rows;
    internal SheetReview(string a,string b){
        PathA=Local(a,".xlsx");PathB=Local(b,".xlsx");
        using(var left=Open(PathA))using(var right=Open(PathB)){
            identityA=ID(left);identityB=ID(right);Need(identityA!=identityB,"请选择两个不同的工作簿。");
            Dictionary<string,string[]> extraA,extraB;
            hashA=Hash(left);hashB=Hash(right);var x=ReadRows(left,out extraA);var y=ReadRows(right,out extraB);
            Rows=x.Count;Need(x.Keys.SequenceEqual(y.Keys),"两表编号不一致，请先核对新增或缺少的记录。");
            foreach(var item in x.Values){
                var next=y[item.Key];Need(next.Instance==item.Instance,"相同编号对应的实例已变更。请重新核对来源。");
                Need(extraA[item.Key].SequenceEqual(extraB[item.Key]),"附加列或其中的内容已变化。请先复核，不能忽略其他差异。");
                if(next.Value!=item.Value)Changes.Add(new Difference(item,next));
            }
            Need(Changes.Count<=32,"一次最多复核 32 项差异，请分批处理。");
        }
    }
    // Watch only the selected names. Events invalidate even a replacement whose bytes match.
    internal sealed class SourceWatch : IDisposable {
        FileSystemWatcher first,second;int changed,checking;
        readonly SheetReview review;
        readonly System.Diagnostics.Stopwatch sinceProbe=System.Diagnostics.Stopwatch.StartNew();
        internal bool Changed {get{return System.Threading.Volatile.Read(ref changed)!=0;}}
        internal void Flag(){System.Threading.Interlocked.Exchange(ref changed,1);}
        FileSystemWatcher Listen(string path){
            var w=new FileSystemWatcher(Path.GetDirectoryName(path),Path.GetFileName(path));
            try{
                w.NotifyFilter=NotifyFilters.FileName|NotifyFilters.LastWrite|NotifyFilters.Size;
                w.Changed+=(s,e)=>Flag();w.Created+=(s,e)=>Flag();w.Deleted+=(s,e)=>Flag();
                w.Renamed+=(s,e)=>Flag();w.Error+=(s,e)=>Flag();
                w.EnableRaisingEvents=true;return w;
            }catch{w.Dispose();throw;}
        }
        internal SourceWatch(SheetReview snapshot){
            review=snapshot;
            try{
                first=Listen(snapshot.PathA);second=Listen(snapshot.PathB);
                // A change between parsing and registering must invalidate this review too.
                snapshot.WithFreshSources(delegate{});
                Need(!Changed,"比较时工作簿已变动，请等保存结束后重新比较。");
            }catch{Dispose();throw;}
        }
        // A directory can be renamed or locked without a reliable event for either name.
        // A delayed result belongs only to this watch, never to a later comparison.
        static bool Matches(string path,string identity,string hash){
            using(var f=new FileStream(Local(path,".xlsx"),FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete)){
                return f.Length>0&&f.Length<=8*1024*1024&&ID(f)==identity&&Hash(f)==hash;
            }
        }
        internal void Probe(){
            if(Changed||sinceProbe.ElapsedMilliseconds<1500||System.Threading.Interlocked.Exchange(ref checking,1)!=0)return;
            sinceProbe.Restart();
            System.Threading.ThreadPool.QueueUserWorkItem(delegate{
                try{
                    if(!Matches(review.PathA,review.identityA,review.hashA)||!Matches(review.PathB,review.identityB,review.hashB))Flag();
                }catch(IOException){Flag();}catch(UnauthorizedAccessException){Flag();}
                catch(InvalidDataException){Flag();}catch(System.Security.SecurityException){Flag();}
                finally{System.Threading.Interlocked.Exchange(ref checking,0);}
            });
        }
        public void Dispose(){
            if(first!=null){first.Dispose();first=null;}
            if(second!=null){second.Dispose();second=null;}
        }
    }
    internal void WithFreshSources(Action write,SourceWatch watch=null){
        bool confirmed=false;
        try{
            using(var a=Open(Local(PathA,".xlsx")))using(var b=Open(Local(PathB,".xlsx"))){
                Need(ID(a)==identityA&&ID(b)==identityB&&Hash(a)==hashA&&Hash(b)==hashB,"来源已改动或被替换。已清空选择，请重新比较。");
                confirmed=true;
                write();
            }
        }catch{
            if(!confirmed&&watch!=null)watch.Flag();
            throw;
        }
    }
}
