using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Xml.Linq;

// Inspect stored text only. Do not follow external relationships, execute formulas,
// render a document, or concatenate separate paragraphs, shapes or cells.
static class OfficeTextEvidence {
    static readonly XNamespace W="http://schemas.openxmlformats.org/wordprocessingml/2006/main";
    static readonly XNamespace P="http://schemas.openxmlformats.org/presentationml/2006/main";
    static readonly XNamespace A="http://schemas.openxmlformats.org/drawingml/2006/main";
    static readonly XNamespace S="http://schemas.openxmlformats.org/spreadsheetml/2006/main";
    static readonly XNamespace R="http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    static readonly XNamespace Rel="http://schemas.openxmlformats.org/package/2006/relationships";
    const string Invalid="无法核实 Office 正文结构。请检查文档，或留空原文只核对文件变化。";
    static void Need(bool ok){if(!ok)throw new InvalidDataException(Invalid);}
    static XElement Read(ZipArchive zip,string path,XName root){
        var node=SheetReview.Part(zip,path).Root;Need(node!=null&&node.Name==root);
        return node;
    }
    static string[] Parts(ZipArchive zip,string folder,string main,string collection,string member,string part,XNamespace ns){
        var root=Read(zip,folder+"/"+main+".xml",ns+main);
        var rels=Read(zip,folder+"/_rels/"+main+".xml.rels",Rel+"Relationships").Elements(Rel+"Relationship").ToArray();
        var list=root.Elements(ns+collection).ToArray();Need(list.Length==1);
        var targets=new List<string>();
        foreach(var item in list[0].Elements(ns+member)){
            var key=(string)item.Attribute(R+"id");Need(!String.IsNullOrEmpty(key));
            var found=rels.Where(r=>(string)r.Attribute("Id")==key).ToArray();
            Need(found.Length==1&&(string)found[0].Attribute("Type")==R.NamespaceName+"/"+part&&
                ((string)found[0].Attribute("TargetMode")??"Internal")=="Internal");
            var name=(string)found[0].Attribute("Target")??"";
            if(name.StartsWith("/"+folder+"/",StringComparison.Ordinal))name=name.Substring(folder.Length+2);
            Need(Regex.IsMatch(name,part=="slide"?@"\Aslides/slide[1-9][0-9]*[.]xml\z":@"\Aworksheets/sheet[1-9][0-9]*[.]xml\z"));
            targets.Add(folder+"/"+name);
        }
        Need(targets.Count>0&&targets.Count<=128&&targets.Distinct().Count()==targets.Count);return targets.ToArray();
    }
    static bool Paragraph(XElement p,XNamespace ns,string wanted){
        var text=new StringBuilder();
        foreach(var run in p.Elements()){
            if(run.Name==ns+"pPr"||run.Name==ns+"endParaRPr")continue;
            if(run.Name!=ns+"r"||run.Descendants(W+"vanish").Any()){text.Clear();continue;}
            foreach(var part in run.Elements()){
                if(part.Name==ns+"rPr")continue;
                if(part.Name!=ns+"t"||part.HasElements){text.Clear();continue;}
                text.Append(part.Value);
                if(text.ToString().IndexOf(wanted,StringComparison.Ordinal)>=0)return true;
                if(text.Length>wanted.Length)text.Remove(0,text.Length-wanted.Length);
            }
        }
        return false;
    }
    static string CellText(XElement value){
        Need(value!=null);var result=new StringBuilder();
        foreach(var part in value.Elements()){
            if(part.Name==S+"rPh"||part.Name==S+"phoneticPr")continue;
            var t=part.Name==S+"t"?part:part.Name==S+"r"?part.Element(S+"t"):null;
            Need(t!=null&&!t.HasElements);result.Append(t.Value);
        }
        return result.ToString();
    }
    static bool Workbook(ZipArchive zip,string wanted,Func<bool> live){
        var names=Parts(zip,"xl","workbook","sheets","sheet","worksheet",S);
        var table=zip.GetEntry("xl/sharedStrings.xml")==null?new string[0]:
            Read(zip,"xl/sharedStrings.xml",S+"sst").Elements(S+"si").Select(CellText).ToArray();
        bool present=false;
        foreach(var name in names){
            if(!live())throw new OperationCanceledException();
            var root=Read(zip,name,S+"worksheet");Need(root.Elements(S+"sheetData").Count()==1);
            foreach(var cell in root.Element(S+"sheetData").Elements(S+"row").Elements(S+"c")){
                if(cell.Element(S+"f")!=null)continue;
                var type=(string)cell.Attribute("t");string text;
                if(type=="inlineStr")text=CellText(cell.Element(S+"is"));
                else if(type=="s"){
                    int index;Need(Int32.TryParse((string)cell.Element(S+"v"),out index)&&index>=0&&index<table.Length);
                    text=table[index];
                }else continue;
                if(text.IndexOf(wanted,StringComparison.Ordinal)>=0)present=true;
            }
        }
        return present;
    }
    internal static bool Contains(FileStream input,string ext,string wanted,Func<bool> live){
        using(var zip=new ZipArchive(input,ZipArchiveMode.Read,true)){
            Need(zip.Entries.Count<=1024&&zip.Entries.Sum(x=>x.Length)<=32*1024*1024&&
                zip.Entries.Select(x=>x.FullName).Distinct(StringComparer.OrdinalIgnoreCase).Count()==zip.Entries.Count);
            Need(!zip.Entries.Any(x=>Regex.IsMatch(x.FullName,"vbaProject|/activeX/|/embeddings/",RegexOptions.IgnoreCase)));
            if(!live())throw new OperationCanceledException();
            if(ext==".xlsx")return Workbook(zip,wanted,live);
            if(ext==".docx"){
                var root=Read(zip,"word/document.xml",W+"document");Need(root.Elements(W+"body").Count()==1);
                return root.Element(W+"body").Descendants(W+"p").Where(p=>!p.Ancestors(W+"del").Any()&&!p.Ancestors(W+"moveFrom").Any())
                    .Any(p=>Paragraph(p,W,wanted));
            }
            Need(ext==".pptx");bool found=false;
            foreach(var name in Parts(zip,"ppt","presentation","sldIdLst","sldId","slide",P)){
                if(!live())throw new OperationCanceledException();
                var content=Read(zip,name,P+"sld").Element(P+"cSld");Need(content!=null);
                if(content.Descendants(A+"p").Any(p=>Paragraph(p,A,wanted)))found=true;
            }
            return found;
        }
    }
}
