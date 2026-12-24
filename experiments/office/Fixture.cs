// Exercise only the two documents this process creates in its own temporary directory.
using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;

class Fixture {
    static readonly JavaScriptSerializer Json=new JavaScriptSerializer();
    static readonly string Root=Path.GetFullPath(AppDomain.CurrentDomain.BaseDirectory);
    static dynamic excel,word;
    static void Check(bool ok){if(!ok)throw new InvalidDataException();}
    static void Emit(object data){Console.WriteLine(Json.Serialize(data));Console.Out.Flush();}
    static string Filename(bool sheet){return Path.Combine(Root,sheet?"book.xlsx":"note.docx");}
    static string Initial(int i,int j){return "cell"+i+"x"+j;}
    static void Create(bool sheet){
        string name=Filename(sheet);Check(!File.Exists(name));
        dynamic doc=null;
        try{
            dynamic table;
            if(sheet){
                doc=excel.Workbooks.Add(-4167);doc.Worksheets[1].Name="Records";
                table=doc.Worksheets[1].Range["A1","F6"];
            }else{
                doc=word.Documents.Add(Visible:false);table=doc.Tables.Add(doc.Range(0,0),6,6);
            }
            for(int i=1;i<=6;i++)for(int j=1;j<=6;j++){
                if(sheet)table.Cells[i,j].Value2=Initial(i,j);
                else table.Cell(i,j).Range.Text=Initial(i,j);
            }
            if(sheet)doc.SaveAs(Filename:name,FileFormat:51,AddToMru:false);
            else doc.SaveAs2(FileName:name,FileFormat:12,AddToRecentFiles:false);
            Check(doc.Saved);
        }finally{if(doc!=null)doc.Close(false);}
    }
    static string[][] Visit(bool sheet,int step){
        string file=Filename(sheet);bool write=step>=0;
        Check(File.Exists(file)&&(File.GetAttributes(file)&FileAttributes.ReparsePoint)==0);
        dynamic doc=null;
        try{
            dynamic table;
            if(sheet){
                doc=excel.Workbooks.Open(file,UpdateLinks:0,ReadOnly:!write,AddToMru:false);
                Check(doc.Worksheets.Count==1&&doc.Worksheets[1].Name=="Records");
                table=doc.Worksheets[1].UsedRange;
                Check(table.Row==1&&table.Column==1&&table.HasFormula is bool&&!(bool)table.HasFormula);
            }else{
                doc=word.Documents.Open(FileName:file,ConfirmConversions:false,ReadOnly:!write,AddToRecentFiles:false,Visible:false);
                Check(doc.Tables.Count==1&&!doc.TrackRevisions);table=doc.Tables[1];
            }
            Check(String.Equals((string)doc.FullName,file,StringComparison.OrdinalIgnoreCase));
            Check(table.Rows.Count==6&&table.Columns.Count==6);
            var rows=new string[6][];
            for(int i=1;i<=6;i++){
                rows[i-1]=new string[6];
                for(int j=1;j<=6;j++){
                    string value=sheet?(string)table.Cells[i,j].Value2:((string)table.Cell(i,j).Range.Text).TrimEnd((char)13,(char)7);
                    rows[i-1][j-1]=value;
                    if(write){
                        int prior=(j-3)*2+(sheet?0:1);
                        string expected=i==3&&j>=3&&prior<step?"verified"+prior:Initial(i,j);
                        Check(value==expected);
                    }
                }
            }
            if(write){
                Check(!doc.ReadOnly&&step<8&&sheet==(step%2==0));
                int col=3+step/2;string value="verified"+step;
                if(sheet)table.Cells[3,col].Value2=value;
                else table.Cell(3,col).Range.Text=value;
                doc.Save();Check(doc.Saved);
            }
            return rows;
        }finally{if(doc!=null)doc.Close(false);}
    }
    static void Release(dynamic app,bool sheet){
        if(app==null)return;
        try{if(!app.Visible&&(sheet?app.Workbooks.Count:app.Documents.Count)==0)app.Quit();}
        finally{Marshal.FinalReleaseComObject(app);}
    }
    [STAThread] static int Main(){
        Console.OutputEncoding=new UTF8Encoding(false);
        try{
            var dir=new DirectoryInfo(Root);
            Check(dir.Name.StartsWith("pulse-flow-")&&dir.Parent.FullName.TrimEnd((char)92)==Path.GetTempPath().TrimEnd((char)92));
            Check(Process.GetProcessesByName("EXCEL").Length==0&&Process.GetProcessesByName("WINWORD").Length==0);
            excel=Activator.CreateInstance(Type.GetTypeFromProgID("Excel.Application",true));
            Check(!excel.Visible&&excel.Workbooks.Count==0);excel.DisplayAlerts=false;excel.EnableEvents=false;excel.AutomationSecurity=3;
            word=Activator.CreateInstance(Type.GetTypeFromProgID("Word.Application",true));
            Check(!word.Visible&&word.Documents.Count==0);word.DisplayAlerts=0;word.AutomationSecurity=3;
            Create(true);Create(false);Emit(new{ready=true,excel=excel.Version,word=word.Version});
            string line;int count=0;
            while((line=Console.ReadLine())!=null){
                Check(++count<=100);
                if(line=="read"){Emit(new{book=Visit(true,-1),note=Visit(false,-1)});continue;}
                int step;Check(Int32.TryParse(line,out step)&&step>=0&&step<8);
                Visit(step%2==0,step);Emit(new{reopened=Visit(step%2==0,-1)});
            }
            return 0;
        }catch(Exception e){Emit(new{error=e.GetType().Name,code=e.HResult});return 1;}
        finally{try{Release(word,false);}finally{Release(excel,true);}GC.Collect();GC.WaitForPendingFinalizers();}
    }
}
