// Restricted to isolated, generated copies. No active-window or desktop input API.
using System;
using System.IO;
using System.Text;
using System.Diagnostics;
using System.Threading;
using System.Runtime.InteropServices;
using System.Collections.Generic;
using System.Web.Script.Serialization;

class OfficeWorker {
    static readonly JavaScriptSerializer Json=new JavaScriptSerializer();
    static readonly string Root=Path.GetFullPath(AppDomain.CurrentDomain.BaseDirectory);
    static dynamic excel,word;
    static void Require(bool yes,string why){if(!yes)throw new InvalidDataException(why);}
    static void Emit(object data){Console.WriteLine(Json.Serialize(data));Console.Out.Flush();}
    static string Text(dynamic cell,bool sheet){return sheet?Convert.ToString(cell.Value2):((string)cell.Range.Text).TrimEnd((char)13,(char)7);}
    static string[][] Inspect(dynamic grid,bool sheet){
        int n=grid.Rows.Count,k=grid.Columns.Count;
        Require(n==6&&k==6,"shape");var result=new string[n][];
        if(sheet){object formulas=grid.HasFormula;Require(formulas is bool&&!(bool)formulas,"formula");}
        for(int i=0;i<n;i++){result[i]=new string[k];for(int j=0;j<k;j++){
            dynamic cell=sheet?grid.Cells[i+1,j+1]:grid.Cell(i+1,j+1);
            string value=Text(cell,sheet);Require(value.Length>0&&value.Length<=80,"content");result[i][j]=value;
        }}return result;
    }
    static string[][] Visit(bool sheet,string file,Order order,bool modify){
        dynamic doc=null;try{
            dynamic grid;
            if(sheet){
                doc=excel.Workbooks.Open(file,UpdateLinks:0,ReadOnly:!modify,IgnoreReadOnlyRecommended:true,AddToMru:false);
                Require(doc.Worksheets.Count==1&&doc.Worksheets[1].Name=="Records","worksheet");grid=doc.Worksheets[1].UsedRange;
                Require(grid.Row==1&&grid.Column==1,"origin");
            }else{
                doc=word.Documents.Open(FileName:file,ConfirmConversions:false,ReadOnly:!modify,AddToRecentFiles:false,Visible:false);
                Require(doc.Tables.Count==1&&!doc.TrackRevisions,"table");grid=doc.Tables[1];
            }
            Require(String.Equals((string)doc.FullName,file,StringComparison.OrdinalIgnoreCase),"source");
            var data=Inspect(grid,sheet);if(!modify)return data;
            Require(!doc.ReadOnly&&Json.Serialize(data)==Json.Serialize(order.before),"changed");
            Require(order.row>=2&&order.row<=6&&order.col>=1&&order.col<=6,"range");
            Require(!String.IsNullOrEmpty(order.value)&&System.Text.RegularExpressions.Regex.IsMatch(order.value,@"^[A-Za-z0-9_-]{1,40}$"),"literal");
            if(sheet)grid.Cells[order.row,order.col].Value2=order.value;
            else grid.Cell(order.row,order.col).Range.Text=order.value;
            doc.Save();Require(doc.Saved,"not_saved");return Inspect(grid,sheet);
        }finally{if(doc!=null)doc.Close(false);}
    }
    static FileStream locked;
    static dynamic active;
    static bool activeSheet;
    static string current;
    static int visits;
    static void OpenView(bool sheet,string file){
        Require(active==null&&locked==null,"already_open");
        activeSheet=sheet;current=file;visits=0;
        // Hold the same file against write and replacement until the closing check.
        locked=new FileStream(file,FileMode.Open,FileAccess.Read,FileShare.Read);
        if(sheet)active=excel.Workbooks.Open(file,UpdateLinks:0,ReadOnly:true,IgnoreReadOnlyRecommended:true,AddToMru:false);
        else active=word.Documents.Open(FileName:file,ConfirmConversions:false,ReadOnly:true,AddToRecentFiles:false,Visible:false);
        CheckView();
    }
    static void CheckView(){
        Require(locked!=null&&active!=null&&locked.CanRead&&active.ReadOnly,"not_readonly");
        Require(String.Equals((string)active.FullName,current,StringComparison.OrdinalIgnoreCase),"source");
        Require((bool)active.Saved,"local_edit");
        if(activeSheet)Require(active.Worksheets.Count==1&&active.Worksheets[1].Name=="Records","worksheet");
        else Require(active.Tables.Count==1&&!active.TrackRevisions,"table");
    }
    // The lab tables contain only six by six non-empty literal strings. Reject other formats.
    static string[][] Bulk(dynamic grid,bool sheet){
        Require(grid.Rows.Count==6&&grid.Columns.Count==6,"shape");var result=new string[6][];
        if(sheet){
            object flag=grid.HasFormula;Require(flag is bool&&!(bool)flag,"formula");
            object[,] values=(object[,])grid.Value2;
            Require(values.GetLength(0)==6&&values.GetLength(1)==6,"shape");
            for(int i=0;i<6;i++){result[i]=new string[6];for(int j=0;j<6;j++){
                string value=values[i+1,j+1] as string;Require(!String.IsNullOrEmpty(value)&&value.Length<=80,"literal");result[i][j]=value;
            }}
        }else{
            string text=grid.Range.Text;string[] words=text.Split(new string[]{"\r\a"},StringSplitOptions.None);
            Require(words.Length==43&&words[42]=="","word_shape");
            for(int i=0;i<6;i++){result[i]=new string[6];Require(words[i*7+6]=="","row_end");
                for(int j=0;j<6;j++){string value=words[i*7+j];
                    Require(value.Length>0&&value.Length<=80&&value.IndexOfAny(new char[]{(char)13,(char)7})<0,"literal");result[i][j]=value;
                }
            }
        }return result;
    }
    static string[][] ReadView(bool bulk){
        CheckView();Require(++visits<=2,"too_many_reads");
        if(!activeSheet)return bulk?Bulk(active.Tables[1],false):Inspect(active.Tables[1],false);
        dynamic grid=active.Worksheets[1].UsedRange;Require(grid.Row==1&&grid.Column==1,"origin");return bulk?Bulk(grid,true):Inspect(grid,true);
    }
    static void EndView(){
        try{if(active!=null)active.Close(false);}
        finally{active=null;if(locked!=null)locked.Dispose();locked=null;current=null;}
    }
    class Order { public string app{get;set;} public string action{get;set;} public int row{get;set;} public int col{get;set;} public string value{get;set;} public string[][] before{get;set;} }
    static object Run(string raw){
        var order=Json.Deserialize<Order>(raw);bool sheet=order.app=="excel";Require(sheet||order.app=="word","app");
        string file=Path.Combine(Root,sheet?"candidate.xlsx":"candidate.docx");
        Require(File.Exists(file)&&(File.GetAttributes(file)&FileAttributes.ReparsePoint)==0,"copy");
        var watch=Stopwatch.StartNew();
        if(order.action=="begin"){OpenView(sheet,file);return new {ok=true,totalMs=watch.Elapsed.TotalMilliseconds};}
        if(active!=null){
            Require(sheet==activeSheet&&file==current,"wrong_source");
            if(order.action=="observe"||order.action=="bulk"){var cells=ReadView(order.action=="bulk");return new {ok=true,cells=cells,totalMs=watch.Elapsed.TotalMilliseconds};}
            Require(order.action=="end","wrong_request");CheckView();int n=visits;EndView();
            return new {ok=true,visits=n,totalMs=watch.Elapsed.TotalMilliseconds};
        }
        if(order.action=="read"){var grid=Visit(sheet,file,order,false);return new {ok=true,cells=grid,totalMs=watch.Elapsed.TotalMilliseconds};}
        Require(order.action=="set","mode");
        var saved=Visit(sheet,file,order,true);double saveMs=watch.Elapsed.TotalMilliseconds;
        var reopened=Visit(sheet,file,order,false);Require(Json.Serialize(saved)==Json.Serialize(reopened),"reopen");
        return new {ok=true,savedMs=saveMs,totalMs=watch.Elapsed.TotalMilliseconds,cells=reopened};
    }
    static void Close(dynamic app,bool sheet){
        if(app==null)return;
        try{if(!app.Visible&&(sheet?app.Workbooks.Count:app.Documents.Count)==0)app.Quit();}
        finally{Marshal.FinalReleaseComObject(app);}
    }
    [STAThread] static int Main(){
        Console.InputEncoding=Encoding.UTF8;Console.OutputEncoding=new UTF8Encoding(false);
        try{
            var dir=new DirectoryInfo(Root);Require(dir.Name.StartsWith("pulse51-app-")&&dir.Parent.FullName.TrimEnd((char)92)==Path.GetTempPath().TrimEnd((char)92),"temp");
            Require(Process.GetProcessesByName("EXCEL").Length==0&&Process.GetProcessesByName("WINWORD").Length==0,"office_in_use");
            excel=Activator.CreateInstance(Type.GetTypeFromProgID("Excel.Application",true));
            Require(!excel.Visible&&excel.Workbooks.Count==0,"excel_not_isolated");excel.DisplayAlerts=false;excel.EnableEvents=false;excel.AutomationSecurity=3;
            word=Activator.CreateInstance(Type.GetTypeFromProgID("Word.Application",true));
            Require(!word.Visible&&word.Documents.Count==0,"word_not_isolated");word.DisplayAlerts=0;word.AutomationSecurity=3;
            Emit(new {ready=true,excelVersion=excel.Version,wordVersion=word.Version});string line;int count=0;
            while((line=Console.ReadLine())!=null&&line!="stop"){
                Require(++count<=1600&&line.Length<10000,"budget");
                try{Emit(Run(line));}catch(Exception e){EndView();Emit(new{ok=false,error=e.GetType().Name,code=e.HResult,reason=e is InvalidDataException?e.Message:"app_error"});}
                GC.Collect();GC.WaitForPendingFinalizers();
            }return 0;
        }catch(Exception e){Emit(new{ready=false,error=e.GetType().Name,code=e.HResult,reason=e is InvalidDataException?e.Message:"app_error"});return 1;}
        finally{EndView();try{Close(word,false);}finally{Close(excel,true);}GC.Collect();GC.WaitForPendingFinalizers();}
    }
}
