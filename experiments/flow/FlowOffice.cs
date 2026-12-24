// Dedicated, noninteractive Office instances. There is no input filename or generic edit primitive.
using System;
using System.IO;
using System.Text;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;
using System.Collections.Generic;

class FlowOffice {
    static readonly JavaScriptSerializer Json=new JavaScriptSerializer();
    static readonly string Root=Path.GetFullPath(AppDomain.CurrentDomain.BaseDirectory);
    static dynamic excel,word;
    static string stage="folder";
    static void Check(bool ok){if(!ok)throw new InvalidDataException();}
    static void Emit(object value){Console.WriteLine(Json.Serialize(value));Console.Out.Flush();}
    static string FileOf(string app){
        Check(app=="base"||app=="inbox"||app=="report");
        return Path.Combine(Root,app+(app=="report"?".docx":".xlsx"));
    }
    static void Create(string app,int[] order){
        string path=FileOf(app);Check(!File.Exists(path));bool book=app!="report";
        dynamic doc=null;
        try{
            dynamic grid;
            if(book){
                doc=excel.Workbooks.Add(-4167);doc.Worksheets[1].Name="Queue";
                grid=doc.Worksheets[1].Range["A1","E6"];grid.NumberFormat="@";
            }else{doc=word.Documents.Add(Visible:false);grid=doc.Tables.Add(doc.Range(0,0),6,5);}
            for(int i=0;i<order.Length;i++){
                int n=order[i];string v="base"+n;
                if(app=="inbox"&&n==1)v="verified1";
                if(!book)v=n==4?"ready4":"blank"+n;
                string[] values={"K0"+n,"r"+n,v,"keep"+n,app+"-"+n};
                for(int j=0;j<5;j++){
                    if(book)grid.Cells[i+1,j+1].Value2=values[j];
                    else grid.Cell(i+1,j+1).Range.Text=values[j];
                }
            }
            if(book)doc.SaveAs(Filename:path,FileFormat:51,AddToMru:false);
            else doc.SaveAs2(FileName:path,FileFormat:12,AddToRecentFiles:false);
            Check(doc.Saved);
        }finally{if(doc!=null)doc.Close(false);}
    }
    static string[][] Visit(string app,string key=null,string proposed=null,string expected=null){
        string path=FileOf(app);bool book=app!="report",write=key!=null;
        Check(File.Exists(path)&&(File.GetAttributes(path)&FileAttributes.ReparsePoint)==0);
        dynamic doc=null;
        try{
            dynamic grid;
            if(book){
                doc=excel.Workbooks.Open(path,UpdateLinks:0,ReadOnly:!write,AddToMru:false);
                Check(doc.Worksheets.Count==1&&doc.Worksheets[1].Name=="Queue");
                grid=doc.Worksheets[1].UsedRange;
                Check(grid.Row==1&&grid.Column==1&&grid.HasFormula is bool&&!(bool)grid.HasFormula);
            }else{
                doc=word.Documents.Open(FileName:path,ConfirmConversions:false,ReadOnly:!write,AddToRecentFiles:false,Visible:false);
                Check(doc.Tables.Count==1&&!doc.TrackRevisions);grid=doc.Tables[1];
            }
            Check(String.Equals((string)doc.FullName,path,StringComparison.OrdinalIgnoreCase));
            Check(grid.Rows.Count==6&&grid.Columns.Count==5);
            int match=-1;var rows=new string[6][];
            for(int i=0;i<6;i++){
                rows[i]=new string[5];
                for(int j=0;j<5;j++)rows[i][j]=book?(string)grid.Cells[i+1,j+1].Value2:
                    ((string)grid.Cell(i+1,j+1).Range.Text).TrimEnd((char)13,(char)7);
                if(rows[i][0]==key){Check(match<0);match=i;}
            }
            if(write){
                Check(!doc.ReadOnly&&app!="base"&&match>=0&&Json.Serialize(rows)==expected);
                Check(rows[match][1]=="r"+key.Substring(2)&&rows[match][2]!=proposed);
                Check((app=="report"&&key=="K01"&&proposed=="verified1")||
                      ((key=="K02"||key=="K04"||key=="K06")&&proposed=="ready"+key.Substring(2)));
                if(book)grid.Cells[match+1,3].Value2=proposed;
                else grid.Cell(match+1,3).Range.Text=proposed;
                doc.Save();Check(doc.Saved);
            }
            return rows;
        }finally{if(doc!=null)doc.Close(false);}
    }
    static void Release(dynamic app,bool book){
        if(app==null)return;
        try{if(!app.Visible&&(book?app.Workbooks.Count:app.Documents.Count)==0)app.Quit();}
        finally{Marshal.FinalReleaseComObject(app);}
    }
    [STAThread] static int Main(){
        Console.OutputEncoding=new UTF8Encoding(false);
        try{
            var folder=new DirectoryInfo(Root);
            Check(folder.Name.StartsWith("pulse-desk-")&&folder.Parent.FullName.TrimEnd((char)92)==Path.GetTempPath().TrimEnd((char)92));
            stage="busy";
            Check(Process.GetProcessesByName("EXCEL").Length==0&&Process.GetProcessesByName("WINWORD").Length==0);
            stage="excel";
            excel=Activator.CreateInstance(Type.GetTypeFromProgID("Excel.Application",true));
            Check(!excel.Visible&&excel.Workbooks.Count==0);excel.DisplayAlerts=false;excel.EnableEvents=false;excel.AutomationSecurity=3;
            stage="word";
            word=Activator.CreateInstance(Type.GetTypeFromProgID("Word.Application",true));
            Check(!word.Visible&&word.Documents.Count==0);word.DisplayAlerts=0;word.AutomationSecurity=3;
            stage="create";
            Create("base",new[]{1,2,3,4,5,6});Create("inbox",new[]{3,2,5,6,4,1});Create("report",new[]{2,6,4,1,5,3});
            stage="owned";
            var sheets=Process.GetProcessesByName("EXCEL");var texts=Process.GetProcessesByName("WINWORD");
            Check(sheets.Length==1&&texts.Length==1&&!word.Visible&&!excel.Visible);
            Emit(new{ready=true,excel=excel.Version,word=word.Version,created=new[]{sheets[0].Id,texts[0].Id}});
            stage="request";
            string line;int count=0;
            while((line=Console.ReadLine())!=null){
                Check(++count<=40&&line.Length<2500);
                if(line=="read"){Emit(new{@base=Visit("base"),inbox=Visit("inbox"),report=Visit("report")});continue;}
                var a=Json.Deserialize<Dictionary<string,string>>(line);
                Visit(a["app"],a["key"],a["proposed"],a["expected"]);
                Emit(new{reopened=Visit(a["app"])});
            }
            return 0;
        }catch(Exception e){Emit(new{stage,error=e.GetType().Name,code=e.HResult});return 1;}
        finally{try{Release(word,false);}finally{Release(excel,true);}GC.Collect();GC.WaitForPendingFinalizers();}
    }
}
