// Dedicated, noninteractive Office instances. Only fixed self-created test documents.
using System;
using System.IO;
using System.Text;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;
using System.Collections.Generic;

class GapOffice {
    static readonly JavaScriptSerializer Json=new JavaScriptSerializer();
    static readonly string Root=Path.GetFullPath(AppDomain.CurrentDomain.BaseDirectory);
    static dynamic excel,word;
    static string stage="folder";
    static void Check(bool ok){if(!ok)throw new InvalidDataException();}
    static void Emit(object value){Console.WriteLine(Json.Serialize(value));Console.Out.Flush();}
    static int serial; static bool book; static string file; static string[][] created;
    static string[][] Rows(bool layoutB){
        int[] order=layoutB?new[]{4,1,3,2}:new[]{2,3,1,4};
        var rows=new string[5][];
        rows[0]=layoutB?new[]{"check","value","instance","key","guard"}:new[]{"key","instance","guard","check","value"};
        for(int i=1;i<=4;i++){
            int n=order[i-1];var row=new Dictionary<string,string>{
                {"key","K"+n},{"instance","R"+n},{"guard","retain"+n},{"check","line"+n},{"value","old"+n}};
            rows[i]=Array.ConvertAll(rows[0],k=>row[k]);
        }
        return rows;
    }
    static void Create(bool sheet,bool layoutB){
        book=sheet;Check(++serial<=16);created=Rows(layoutB);
        file=Path.Combine(Root,"sample"+serial+(book?".xlsx":".docx"));Check(!File.Exists(file));
        dynamic doc=null;
        try{
            dynamic grid;
            if(book){
                doc=excel.Workbooks.Add(-4167);doc.Worksheets[1].Name="Records";
                grid=doc.Worksheets[1].Range["A1","E5"];grid.NumberFormat="@";
            }else{doc=word.Documents.Add(Visible:false);grid=doc.Tables.Add(doc.Range(0,0),5,5);}
            for(int i=0;i<5;i++)for(int j=0;j<5;j++){
                if(book)grid.Cells[i+1,j+1].Value2=created[i][j];
                else grid.Cell(i+1,j+1).Range.Text=created[i][j];
            }
            if(book)doc.SaveAs(Filename:file,FileFormat:51,AddToMru:false);
            else doc.SaveAs2(FileName:file,FileFormat:12,AddToRecentFiles:false);
            Check(doc.Saved);
        }finally{if(doc!=null)doc.Close(false);}
    }
    static object Visit(bool write){
        Check(file!=null&&File.Exists(file)&&(File.GetAttributes(file)&FileAttributes.ReparsePoint)==0);
        dynamic doc=null;
        try{
            dynamic grid;
            if(book){
                doc=excel.Workbooks.Open(file,UpdateLinks:0,ReadOnly:!write,AddToMru:false);
                Check(doc.Worksheets.Count==1&&doc.Worksheets[1].Name=="Records");
                grid=doc.Worksheets[1].UsedRange;
                Check(grid.Row==1&&grid.Column==1&&grid.HasFormula is bool&&!(bool)grid.HasFormula);
            }else{
                doc=word.Documents.Open(FileName:file,ConfirmConversions:false,ReadOnly:!write,AddToRecentFiles:false,Visible:false);
                Check(doc.Tables.Count==1&&!doc.TrackRevisions);grid=doc.Tables[1];
            }
            Check(String.Equals((string)doc.FullName,file,StringComparison.OrdinalIgnoreCase));
            Check(grid.Rows.Count==5&&grid.Columns.Count==5);
            var rows=new string[5][];
            for(int i=0;i<5;i++){
                rows[i]=new string[5];
                for(int j=0;j<5;j++)rows[i][j]=book?(string)grid.Cells[i+1,j+1].Value2:
                    ((string)grid.Cell(i+1,j+1).Range.Text).TrimEnd((char)13,(char)7);
            }
            if(!write)return new{rows};
            Check(!doc.ReadOnly&&Json.Serialize(created)==Json.Serialize(rows));
            int key=Array.IndexOf(rows[0],"key"),id=Array.IndexOf(rows[0],"instance"),c=Array.IndexOf(rows[0],"value");
            int r=Array.FindIndex(rows,row=>row[key]=="K2");
            Check(r>0&&rows[r][id]=="R2"&&rows[r][c]=="old2");
            if(book)grid.Cells[r+1,c+1].Value2="saved2";
            else grid.Cell(r+1,c+1).Range.Text="saved2";
            doc.Save();Check(doc.Saved);
            return new{serial,key="K2",instance="R2",before="old2",observed="saved2",row=r+1,column=c+1};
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
            Check(folder.Name.StartsWith("pulse-gap-")&&folder.Parent.FullName.TrimEnd((char)92)==Path.GetTempPath().TrimEnd((char)92));
            stage="busy";
            Check(Process.GetProcessesByName("EXCEL").Length==0&&Process.GetProcessesByName("WINWORD").Length==0);
            stage="excel";
            excel=Activator.CreateInstance(Type.GetTypeFromProgID("Excel.Application",true));
            Check(!excel.Visible&&excel.Workbooks.Count==0);excel.DisplayAlerts=false;excel.EnableEvents=false;excel.AutomationSecurity=3;
            stage="word";
            word=Activator.CreateInstance(Type.GetTypeFromProgID("Word.Application",true));
            Check(!word.Visible&&word.Documents.Count==0);word.DisplayAlerts=0;word.AutomationSecurity=3;
            stage="create";
            stage="owned";
            var sheets=Process.GetProcessesByName("EXCEL");var texts=Process.GetProcessesByName("WINWORD");
            Check(sheets.Length==1&&texts.Length==1&&!word.Visible&&!excel.Visible);
            Emit(new{ready=true,excel=excel.Version,word=word.Version,created=new[]{sheets[0].Id,texts[0].Id}});
            stage="request";
            string line;int count=0;
            while((line=Console.ReadLine())!=null){
                Check(++count<=48);
                if(line=="read"){Emit(Visit(false));continue;}
                if(line=="save"){Emit(Visit(true));continue;}
                Check(line=="excelA"||line=="excelB"||line=="wordA"||line=="wordB");
                Create(line.StartsWith("excel"),line.EndsWith("B"));Emit(new{serial,created});
            }
            return 0;
        }catch(Exception e){Emit(new{stage,error=e.GetType().Name,code=e.HResult});return 1;}
        finally{try{Release(word,false);}finally{Release(excel,true);}GC.Collect();GC.WaitForPendingFinalizers();}
    }
}
