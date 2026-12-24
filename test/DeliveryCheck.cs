using System;
using System.IO;
using System.Windows.Forms;
using System.Text;
using System.Threading;
using System.Linq;
using System.Drawing;
using System.Web.Script.Serialization;

sealed partial class DeliveryForm {
    internal void TestPreview(string a,string b,string shot){
        SetSource(true,a);SetSource(false,b);compare.PerformClick();
        DeliveryCheck.Assert(plan!=null&&grid.Rows.Count==2&&!publish.Enabled);
        grid.Rows[0].Cells[0].Value=true;DeliveryCheck.Assert(publish.Enabled&&Selection().Length==1);
        using(var img=new Bitmap(Width,Height)){DrawToBitmap(img,new Rectangle(Point.Empty,Size));img.Save(shot,System.Drawing.Imaging.ImageFormat.Png);}
        VerifySelected(a);DeliveryCheck.Assert(publish.Enabled&&Selection().Length==1);
        Publish(a,Selection());DeliveryCheck.Assert(publish.Enabled&&Selection().Length==1&&note.Text.Contains("保留"));
        Expire();DeliveryCheck.Assert(!publish.Enabled&&Selection().Length==0&&plan==null);
        ResetAll();DeliveryCheck.Assert(!compare.Enabled&&grid.Rows.Count==0);
    }
}

class DeliveryCheck {
    internal static void Assert(bool ok){if(!ok)throw new InvalidOperationException("delivery check failed");}
    static string root=AppDomain.CurrentDomain.BaseDirectory;
    static string FileAt(string n){return Path.Combine(root,n);}
    static void Emit(object o){Console.WriteLine(new JavaScriptSerializer().Serialize(o));Console.Out.Flush();}
    static void Sheet(dynamic excel,string name,bool changed){
        dynamic doc=excel.Workbooks.Add(-4167);
        try{
            dynamic ws=doc.Worksheets[1];ws.Name="交接记录";
            int[] order=changed?new[]{3,4,2,1}:new[]{1,2,3,4};
            string[][] data=new string[5][];data[0]=new[]{"编号","实例","内容"};
            for(int i=0;i<4;i++){
                int n=order[i];data[i+1]=new[]{"K"+n,"批次"+n,changed&&n%2==0?"已核对 <"+n+"> & 通过":"待核对 "+n};
            }
            int[] cols=changed?new[]{2,0,1}:new[]{0,1,2};
            for(int i=0;i<5;i++)for(int j=0;j<3;j++)ws.Cells[i+1,j+1].Value2=data[i][cols[j]];
            switch(name){
                case "formula":ws.Cells[3,1].Formula="=1+2";break;
                case "merged":ws.Range["A2:B2"].Merge();break;
                case "hidden":ws.Rows[3].Hidden=true;break;
                case "duplicate":ws.Cells[2,2].Value2="K4";break;
                case "changed-id":ws.Cells[3,3].Value2="新实例";break;
                case "added":ws.Cells[3,2].Value2="K9";break;
                case "numeric":ws.Cells[3,1].Value2=102;break;
                case "empty":ws.Cells[3,1].ClearContents();break;
            }
            ws.Columns.AutoFit();ws.Range["A1:C1"].Font.Bold=true;
            doc.SaveAs(Filename:FileAt(name+".xlsx"),FileFormat:51,AddToMru:false);Assert(doc.Saved);
        }finally{doc.Close(false);}
    }
    static string[] bad={"formula","merged","hidden","duplicate","changed-id","added","numeric","empty"};
    static void Office(bool create){
        string prog=create?"Excel":"Word";
        Assert(System.Diagnostics.Process.GetProcessesByName("EXCEL").Length==0&&System.Diagnostics.Process.GetProcessesByName("WINWORD").Length==0);
        System.Diagnostics.Process session=null;
        dynamic app=Activator.CreateInstance(Type.GetTypeFromProgID(prog+".Application",true));
        try{
            Assert(!app.Visible&&(create?app.Workbooks.Count:app.Documents.Count)==0);app.AutomationSecurity=3;
            var owned=System.Diagnostics.Process.GetProcessesByName(create?"EXCEL":"WINWORD");Assert(owned.Length==1);session=owned[0];
            if(create){
                app.DisplayAlerts=false;app.EnableEvents=false;Sheet(app,"original",false);Sheet(app,"new",true);
                foreach(var name in bad)Sheet(app,name,true);
            }else{
                app.DisplayAlerts=0;dynamic doc=app.Documents.Open(FileName:FileAt("result.docx"),ConfirmConversions:false,ReadOnly:true,AddToRecentFiles:false,Visible:false,OpenAndRepair:false);
                try{
                    Assert(doc.Tables.Count==1&&doc.Tables[1].Rows.Count==2&&doc.Tables[1].Columns.Count==4);
                    string[] row={"K2","批次2","待核对 2","已核对 <2> & 通过"};
                    for(int i=0;i<4;i++)Assert(((string)doc.Tables[1].Cell(2,i+1).Range.Text).TrimEnd((char)13,(char)7)==row[i]);
                }finally{doc.Close(false);}
            }
            Emit(new{office=prog,version=app.Version,checkedRows=create?40:1});
        }finally{
            try{if(!app.Visible&&(create?app.Workbooks.Count:app.Documents.Count)==0)app.Quit();}
            finally{System.Runtime.InteropServices.Marshal.FinalReleaseComObject(app);GC.Collect();GC.WaitForPendingFinalizers();}
            if(session!=null){using(session)Console.WriteLine("owned:"+session.Id);}
        }
    }
    static bool Blocked(Action f){try{f();}catch(InvalidDataException){return true;}return false;}
    [STAThread] public static int Main(string[] args){
        Console.OutputEncoding=new UTF8Encoding(false);Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
        var area=new DirectoryInfo(root);Assert(area.Name.StartsWith("dsh-pulse-")&&area.Parent.FullName.TrimEnd((char)92)==Path.GetTempPath().TrimEnd((char)92));
        string a=FileAt("original.xlsx"),b=FileAt("new.xlsx"),doc=FileAt("result.docx");
        var desk=new Delivery(FileAt("receipts"));
        var action=args.Single();
        if(action.StartsWith("wait:")){
            try{using(var p=System.Diagnostics.Process.GetProcessById(int.Parse(action.Substring(5)))){
                if(p.ProcessName=="EXCEL"||p.ProcessName=="WINWORD")Assert(p.WaitForExit(12000));
            }}catch(ArgumentException){}
            return 0;
        }
        if(action=="create"||action=="word"){try{Office(action=="create");return 0;}catch(Exception e){Emit(new{error=e.GetType().Name,code=e.HResult});return 1;}}
        if(action=="preview"){
            Exception problem=null;using(var form=new DeliveryForm(desk)){
                form.Shown+=(s,e)=>{try{form.TestPreview(a,b,FileAt("preview.png"));}catch(Exception issue){problem=issue;}finally{form.Close();}};
                Application.Run(form);
            }
            if(problem!=null)throw problem;Emit(new{review=2,checkedCount=1,expiredCleared=true,reset=true,collisionKept=true,checkKept=true});return 0;
        }
        if(action=="reopen"){
            Assert(desk.Verify(doc)=="verified"&&desk.Verify(FileAt("after.docx"))=="pending"&&!File.Exists(FileAt("before.docx")));
            File.Copy(doc,FileAt("copy.docx"));Assert(desk.Verify(FileAt("copy.docx"))=="changed");
            File.Move(doc,FileAt("renamed.docx"));Assert(desk.Verify(FileAt("renamed.docx"))=="verified");File.Move(FileAt("renamed.docx"),doc);
            var other=new Delivery(FileAt("other-store"));Assert(other.Verify(doc)=="unknown");
            Emit(new{rename="verified",copy="changed",stored="verified",missing="unknown",after="pending",before="absent",reissued=0});return 0;
        }
        var plan=new SheetReview(a,b);Assert(plan.Rows==4&&plan.Changes.Count==2&&plan.Changes[0].After.Key=="K2"&&plan.Changes[1].After.Key=="K4");
        if(action=="before"||action=="after"){
            desk.Hook=stage=>{if(stage==action)Environment.Exit(stage=="before"?71:72);};
            desk.Save(plan,new[]{0},FileAt(action+".docx"),CancellationToken.None);return 2;
        }
        if(action!="exercise")return 3;
        foreach(string suffix in bad)Assert(Blocked(()=>new SheetReview(a,FileAt(suffix+".xlsx"))));
        Assert(Blocked(()=>new SheetReview(a,a)));
        var original=FileAt("preserved.xlsx");File.Move(b,original);File.Copy(original,b);
        Assert(Blocked(()=>desk.Save(plan,new[]{0},doc,CancellationToken.None)));Assert(!File.Exists(doc));
        File.Move(b,FileAt("swapped.xlsx"));File.Move(original,b);
        var cts=new CancellationTokenSource();desk.Hook=s=>{if(s=="before")cts.Cancel();};
        try{desk.Save(plan,new[]{0},doc,cts.Token);throw new Exception("ignored stop");}catch(OperationCanceledException){}
        Assert(!File.Exists(doc));desk.Hook=null;
        Assert(Blocked(()=>desk.Save(plan,new int[0],doc,CancellationToken.None)));
        desk.Save(plan,new[]{0},doc,CancellationToken.None);Assert(desk.Verify(doc)=="verified");
        Assert(Blocked(()=>desk.Save(plan,new[]{1},doc,CancellationToken.None)));Assert(desk.Verify(doc)=="verified");
        var edit=FileAt("edit.xlsx");File.Copy(b,edit);var changed=new SheetReview(a,edit);File.AppendAllText(edit,"x");
        Assert(Blocked(()=>desk.Save(changed,new[]{0},FileAt("stale.docx"),CancellationToken.None)));
        Emit(new {refused=bad,rows=plan.Rows,differences=plan.Changes.Count,delivered=1,swapped=true,altered=true,emptySelection=true,collision=true,cancel=true});return 0;
    }
}
