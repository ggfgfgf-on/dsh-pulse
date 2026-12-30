using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Text;
using System.Security.Cryptography;
using System.Web.Script.Serialization;

static partial class FlowStore {
    internal const int BundleLimit=32;
    const int MemberLimit=131072,IndexLimit=65536;
    const string BundleExtension=".pulse-skills",BundleMagic="PULSES01";
    static readonly byte[] IndexContext=Encoding.UTF8.GetBytes("Pulse/skill-set/index/1");
    static readonly UTF8Encoding StrictUtf8=new UTF8Encoding(false,true);

    sealed class PartInfo {
        public string Name,Digest;
        public int Length;
        public PartInfo(){}
    }
    sealed class SetIndex {
        public int Format;
        public string Batch,Created,Producer;
        public PartInfo[] Entries;
        public SetIndex(){}
    }
    internal sealed class SkillInfo {
        internal string Name,Stamp,Content,Problem;
        internal int Revision,Count,Steps;
        internal bool HasWeb;
        internal Edition[] Versions;
        internal bool Valid {get{return Problem==null&&Content!=null;}}
        internal void Describe(Edition[] versions,bool preview){
            ValidateVersions(versions);
            var bytes=Encode(versions);
            try{Content=Digest(bytes);}finally{Array.Clear(bytes,0,bytes.Length);}
            Revision=versions[0].Revision;Count=versions.Length;
            Steps=versions[0].Steps.Length+versions[0].Deferred.Length;
            HasWeb=versions.Any(v=>v.Lesson!=null);
            Versions=preview?versions:null;
        }
    }
    internal sealed class SkillSet {
        internal string Path,Identity,Hash,Created,Producer;
        internal SkillInfo[] Items;
    }
    static void RequireSet(bool condition){if(!condition)throw new InvalidDataException("备份目录或格式不完整。");}
    static string Digest(byte[] data){
        using(var sha=SHA256.Create())return Convert.ToBase64String(sha.ComputeHash(data));
    }
    static byte[] Encode(object value){
        var json=new JavaScriptSerializer{MaxJsonLength=MemberLimit,RecursionLimit=14};
        return StrictUtf8.GetBytes(json.Serialize(value));
    }
    static byte[] SealPart(object value,byte[] purpose,int limit){
        byte[] raw=Encode(value);
        try{
            var data=ProtectedData.Protect(raw,purpose,DataProtectionScope.CurrentUser);
            if(data.Length>limit)throw new InvalidOperationException("所选技能或目录超过备份大小限制。请检查固定文字和历史版本的长度。");
            return data;
        }finally{Array.Clear(raw,0,raw.Length);}
    }
    static T UnsealPart<T>(byte[] data,byte[] purpose){
        byte[] raw=ProtectedData.Unprotect(data,purpose,DataProtectionScope.CurrentUser);
        try{
            RequireSet(raw.Length>0&&raw.Length<=MemberLimit);
            return new JavaScriptSerializer{MaxJsonLength=MemberLimit,RecursionLimit=14}.Deserialize<T>(StrictUtf8.GetString(raw));
        }finally{Array.Clear(raw,0,raw.Length);}
    }
    static byte[] MemberContext(string batch,int n,string name){
        return StrictUtf8.GetBytes("Pulse/skill-set/1/"+batch+"/"+n.ToString(System.Globalization.CultureInfo.InvariantCulture)+"/"+name);
    }
    static string SetPath(string file,bool create){
        var full=SheetReview.Local(file,BundleExtension);
        if(full!=file||!Directory.Exists(Path.GetDirectoryName(full))||Directory.Exists(full)||create&&File.Exists(full))
            throw new InvalidOperationException("请在本机固定磁盘选择独立备份文件。导出须用未占用的文件名。");
        return full;
    }
    static string PartIssue(Exception e){
        if(e is CryptographicException)return "当前账户无法解密或内容已损坏";
        if(e is InvalidDataException||e is ArgumentException||e is FormatException)return "版本或内容格式不符";
        if(e is IOException||e is UnauthorizedAccessException)return "文件不可读、被占用或已变化";
        return "无法核对技能内容";
    }

    // Only the protected index supplies member names and offsets. Individual
    // errors cannot shift later entries or make another member eligible.
    static SkillSet InspectSet(FileStream input,string file,Func<bool> live){
        var result=new SkillSet{Path=file,Identity=SheetReview.ID(input),Hash=SheetReview.Hash(input)};
        input.Position=0;
        using(var reader=new BinaryReader(input,StrictUtf8,true)){
            RequireSet(Encoding.ASCII.GetString(reader.ReadBytes(8))==BundleMagic);
            int length=reader.ReadInt32();RequireSet(length>0&&length<=IndexLimit&&length<=input.Length-input.Position);
            var index=UnsealPart<SetIndex>(reader.ReadBytes(length),IndexContext);Guid batch;
            RequireSet(index!=null&&index.Format==1&&Guid.TryParseExact(index.Batch,"N",out batch)&&index.Entries!=null&&
                index.Entries.Length>=1&&index.Entries.Length<=BundleLimit&&index.Producer!=null&&System.Text.RegularExpressions.Regex.IsMatch(index.Producer,@"\A(?:preview|beta)[.][1-9][0-9]{0,6}\z")&&
                !String.IsNullOrEmpty(index.Created)&&index.Created.Length<40&&!index.Created.Any(Char.IsControl));
            long end=input.Position;var names=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach(var part in index.Entries){
                RequireSet(part!=null&&part.Length>0&&part.Length<=MemberLimit&&part.Digest!=null&&part.Digest.Length==44&&names.Add(part.Name));
                Recipe(part.Name);end=checked(end+part.Length);
            }
            RequireSet(input.Length<=end&&end<=8*1024*1024);
            result.Created=index.Created;result.Producer=index.Producer;result.Items=new SkillInfo[index.Entries.Length];
            for(int i=0;i<index.Entries.Length;i++){
                if(!live())throw new OperationCanceledException();
                var part=index.Entries[i];var item=result.Items[i]=new SkillInfo{Name=part.Name};
                var data=reader.ReadBytes(part.Length);
                if(data.Length!=part.Length){item.Problem="文件被截断，缺少完整条目";continue;}
                if(Digest(data)!=part.Digest){item.Problem="条目摘要不符";continue;}
                try{item.Describe(UnsealPart<Edition[]>(data,MemberContext(index.Batch,i,part.Name)),true);}
                catch(Exception e){item.Problem=PartIssue(e);}
            }
        }
        return result;
    }
    internal static SkillSet ReadSet(string file,Func<bool> live){
        try{using(var input=SheetReview.Open(SetPath(file,false)))return InspectSet(input,file,live);}
        catch(OperationCanceledException){throw;}
        catch(CryptographicException){throw new InvalidOperationException("不能打开备份目录。请核对原 Windows 账户和文件完整性。");}
        catch(InvalidOperationException){throw;}
        catch(Exception){throw new InvalidOperationException("无法读取备份目录。请检查文件是否完整且位于本机固定磁盘。");}
    }

    internal static SkillSet ExportSet(SkillInfo[] selected,string file,Func<bool> live){
        if(selected.Length<1||selected.Length>BundleLimit||selected.Any(s=>!s.Valid)||
           selected.Select(x=>x.Name).Distinct(StringComparer.OrdinalIgnoreCase).Count()!=selected.Length)throw new InvalidDataException();
        var path=SetPath(file,true);
        var index=new SetIndex{Batch=Guid.NewGuid().ToString("N"),Format=1,Producer="beta.120",
            Created=DateTime.UtcNow.ToString("yyyy-MM-dd HH:mm:ss",System.Globalization.CultureInfo.InvariantCulture)+" UTC",Entries=new PartInfo[selected.Length]};
        var bodies=new List<byte[]>();
        using(Lock()){
            for(int n=0;n<selected.Length;n++){
                if(!live())throw new OperationCanceledException();
                var s=selected[n];CheckStamp(s.Name,s.Stamp);
                var versions=Versions(s.Name);ValidateVersions(versions);
                var body=SealPart(versions,MemberContext(index.Batch,n,s.Name),MemberLimit);
                bodies.Add(body);index.Entries[n]=new PartInfo{Name=s.Name,Digest=Digest(body),Length=body.Length};
            }
        }
        byte[] header=SealPart(index,IndexContext,IndexLimit);
        string tmp=Path.Combine(Path.GetDirectoryName(path),".pulse-"+Guid.NewGuid().ToString("N")+".tmp");
        bool own=false;
        try{
            using(var f=new FileStream(tmp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                own=true;using(var b=new BinaryWriter(f,StrictUtf8,true)){
                    b.Write(Encoding.ASCII.GetBytes(BundleMagic));b.Write(header.Length);b.Write(header);
                    foreach(var body in bodies)b.Write(body);
                }
                f.Flush(true);
            }
            SkillSet checkedSet;using(var input=SheetReview.Open(SheetReview.Local(tmp,".tmp")))checkedSet=InspectSet(input,tmp,live);
            if(checkedSet.Items.Any(x=>!x.Valid)||!checkedSet.Items.Select(x=>x.Content).SequenceEqual(selected.Select(x=>x.Content)))
                throw new InvalidOperationException("写入前比对不一致，未发布备份。请重新检查所选技能。");
            using(Lock()){
                foreach(var s in selected)CheckStamp(s.Name,s.Stamp);
                if(!live())throw new OperationCanceledException();
                File.Move(tmp,SetPath(path,true));own=false;
            }
            try{
                using(var input=SheetReview.Open(SetPath(path,false))){
                    if(SheetReview.ID(input)!=checkedSet.Identity||SheetReview.Hash(input)!=checkedSet.Hash)throw new IOException();
                }
            }catch{throw new InvalidOperationException("备份已移到目标路径，最终核对未完成。请先打开该文件核对，不要直接重复导出。");}
            checkedSet.Path=path;return checkedSet;
        }finally{if(own&&File.Exists(tmp))File.Delete(tmp);}
    }
}
