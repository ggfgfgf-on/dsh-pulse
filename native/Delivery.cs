using System;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Xml.Linq;
using System.Collections.Generic;
using System.Threading;

// A new document is published once. A local receipt contains no paths or cell text.
sealed partial class Delivery {
    static readonly XNamespace W="http://schemas.openxmlformats.org/wordprocessingml/2006/main";
    static readonly XNamespace C="http://schemas.openxmlformats.org/package/2006/content-types";
    static readonly XNamespace P="http://schemas.openxmlformats.org/package/2006/relationships";
    readonly string store;
    internal Delivery():this(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"DSH-Pulse","receipts-v1")){}
    internal Delivery(string folder){store=folder;}
    static XElement Paragraph(string value,int size,string color,bool bold){
        var font=new XElement(W+"rFonts",new XAttribute(W+"ascii","Calibri"),new XAttribute(W+"eastAsia","Microsoft YaHei"));
        return new XElement(W+"p",new XElement(W+"pPr",new XElement(W+"spacing",new XAttribute(W+"before",90),new XAttribute(W+"after",90))),
            new XElement(W+"r",new XElement(W+"rPr",font,bold?new XElement(W+"b"):null,
                new XElement(W+"color",new XAttribute(W+"val",color)),new XElement(W+"sz",new XAttribute(W+"val",size))),
                new XElement(W+"t",new XAttribute(XNamespace.Xml+"space","preserve"),value)));
    }
    static XElement Row(string[] content,int number){
        int[] widths={1630,1630,3070,3070};bool top=number==0;
        var line=new XElement(W+"tr",new XElement(W+"trPr",new XElement(W+"cantSplit"),top?new XElement(W+"tblHeader"):null));
        for(int i=0;i<4;i++){
            var props=new XElement(W+"tcPr",new XElement(W+"tcW",new XAttribute(W+"w",widths[i]),new XAttribute(W+"type","dxa")),
                new XElement(W+"shd",new XAttribute(W+"val","clear"),new XAttribute(W+"fill",top?"16394D":number%2==0?"EAF5F3":"F4F7F9")));
            line.Add(new XElement(W+"tc",props,Paragraph(content[i],20,top?"FFFFFF":i==3?"076653":"16394D",top||i==3)));
        }
        return line;
    }
    static void Part(ZipArchive z,string name,XElement root){
        using(var f=z.CreateEntry(name).Open())new XDocument(root).Save(f,SaveOptions.DisableFormatting);
    }
    internal static void Render(Stream output,string id,List<SheetReview.Difference> rows){
        using(var z=new ZipArchive(output,ZipArchiveMode.Create,true)){
            Part(z,"[Content_Types].xml",new XElement(C+"Types",
                new XElement(C+"Default",new XAttribute("Extension","rels"),new XAttribute("ContentType","application/vnd.openxmlformats-package.relationships+xml")),
                new XElement(C+"Override",new XAttribute("PartName","/word/document.xml"),new XAttribute("ContentType","application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"))));
            Part(z,"_rels/.rels",new XElement(P+"Relationships",new XElement(P+"Relationship",new XAttribute("Id","rId1"),
                new XAttribute("Type","http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument"),new XAttribute("Target","word/document.xml"))));
            var table=new XElement(W+"tbl",new XElement(W+"tblPr",
                new XElement(W+"tblW",new XAttribute(W+"w",9400),new XAttribute(W+"type","dxa")),
                new XElement(W+"tblLayout",new XAttribute(W+"type","fixed"))),
                new XElement(W+"tblGrid",new[]{1630,1630,3070,3070}.Select(x=>new XElement(W+"gridCol",new XAttribute(W+"w",x)))));
            table.Add(Row(new[]{"编号","实例","原内容","新内容"},0));int number=0;
            foreach(var r in rows)table.Add(Row(new[]{r.Before.Key,r.Before.Instance,r.Before.Value,r.After.Value},++number));
            var body=new XElement(W+"body",Paragraph("PULSE    /    本地交接",21,"087866",true),Paragraph("差异交接单",38,"16394D",true),
                Paragraph("已选 "+number+" 项变更    ·    来源工作簿保持原样",21,"4E6873",false),table,
                Paragraph("本地核验编号  "+id,17,"506877",false),new XElement(W+"sectPr",
                new XElement(W+"pgSz",new XAttribute(W+"w",11906),new XAttribute(W+"h",16838)),
                new XElement(W+"pgMar",new XAttribute(W+"top",1280),new XAttribute(W+"bottom",1200),new XAttribute(W+"left",1250),new XAttribute(W+"right",1250))));
            Part(z,"word/document.xml",new XElement(W+"document",new XAttribute(XNamespace.Xmlns+"w",W),body));
        }
    }
    static string CheckBody(FileStream f,List<SheetReview.Difference> expected){
        f.Position=0;using(var z=new ZipArchive(f,ZipArchiveMode.Read,true)){
            SheetReview.Need(z.Entries.Count==3,"不是原始交接单。");
            XElement root=SheetReview.Part(z,"word/document.xml").Root;
            var rows=root.Descendants(W+"tr").Skip(1).ToList();
            string label=root.Descendants(W+"t").Last().Value;const string tag="本地核验编号  ";Guid id;
            if(!label.StartsWith(tag,StringComparison.Ordinal)||!Guid.TryParseExact(label.Substring(tag.Length),"N",out id))throw new InvalidDataException("没有找到本机核验编号。");
            SheetReview.Need(rows.Count>=1&&rows.Count<=32,"交接单行数不符。");
            if(expected!=null){
                SheetReview.Need(rows.Count==expected.Count,"交接内容不完整。");
                for(int i=0;i<rows.Count;i++){var r=expected[i];
                    SheetReview.Need(rows[i].Descendants(W+"t").Select(x=>x.Value).SequenceEqual(new[]{r.Before.Key,r.Before.Instance,r.Before.Value,r.After.Value}),"交接内容与选择不符。");
                }
            }
            return id.ToString("N");
        }
    }
    string PathFor(string id,string ext){return Path.Combine(store,id+ext);}
    static string Pin(FileStream f){return SheetReview.ID(f)+":"+SheetReview.Hash(f);}
    void Log(string id,string suffix,string pin){
        using(var f=new FileStream(PathFor(id,suffix),FileMode.CreateNew,FileAccess.Write,FileShare.None)){
            var data=Encoding.ASCII.GetBytes(pin);f.Write(data,0,data.Length);f.Flush(true);
        }
    }
    internal string Verify(string path){
        using(var f=SheetReview.Open(SheetReview.Local(path,".docx"))){
            var id=CheckBody(f,null);var pin=Pin(f);
            var intent=PathFor(id,".intent");var receipt=PathFor(id,".ok");
            if(!File.Exists(intent)){
                var history=PathFor(id,".history");
                return !File.Exists(history)?"unknown":File.ReadAllText(history)==pin?"historical":"changed";
            }
            if(File.ReadAllText(intent)!=pin)return "changed";
            if(!File.Exists(receipt))return "pending";
            return File.ReadAllText(receipt)==pin?"verified":"changed";
        }
    }
    internal bool Published {get;private set;}
    internal void Save(SheetReview plan,int[] selected,string destination,CancellationToken stop,SheetReview.SourceWatch watch=null){
        Published=false;stop.ThrowIfCancellationRequested();
        SheetReview.Need(selected.Length>0&&selected.Distinct().Count()==selected.Length&&selected.All(i=>i>=0&&i<plan.Changes.Count),"请逐项勾选要交接的记录。");
        var rows=selected.OrderBy(x=>x).Select(i=>plan.Changes[i]).ToList();
        string dest=SheetReview.Local(destination,".docx"),id=Guid.NewGuid().ToString("N");
        string temp=Path.Combine(Path.GetDirectoryName(dest),".pulse-"+id+".tmp");
        Directory.CreateDirectory(store);
        bool owned=false;
        try{
            SheetReview.Need(watch==null||!watch.Changed,"复核期间工作簿已变动，未生成文件，请重新比较。");
            plan.WithFreshSources(delegate{
                SheetReview.Need(!File.Exists(dest)&&!Directory.Exists(dest),"文件已存在，请使用新名称。");
                string pin;
                using(var f=new FileStream(temp,FileMode.CreateNew,FileAccess.ReadWrite,FileShare.None)){
                    owned=true;Render(f,id,rows);f.Flush(true);
                    SheetReview.Need(CheckBody(f,rows)==id,"生成后核对失败。");pin=Pin(f);
                }
                stop.ThrowIfCancellationRequested();Log(id,".intent",pin);
#if DELIVERY_CHECK
                if(Hook!=null)Hook("before");
#endif
                stop.ThrowIfCancellationRequested();
                SheetReview.Need(watch==null||!watch.Changed,"复核期间工作簿已变动，未生成文件，请重新比较。");
                File.Move(temp,dest);Published=true;owned=false;
#if DELIVERY_CHECK
                if(Hook!=null)Hook("after");
#endif
                using(var f=SheetReview.Open(dest)){
                    SheetReview.Need(Pin(f)==pin&&CheckBody(f,rows)==id,"保存后文件身份或内容已变更。");
                    Log(id,".ok",pin);
                }
            },watch);
        }finally{if(owned)try{File.Delete(temp);}catch(IOException){}}
    }
#if DELIVERY_CHECK
    internal Action<string> Hook;
#endif
}
