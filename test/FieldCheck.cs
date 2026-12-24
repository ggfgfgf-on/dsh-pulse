using System;
using System.Drawing;
using System.Diagnostics;
using System.Linq;
using System.Windows.Forms;
using System.Threading;
using System.Windows.Automation;
using System.Web.Script.Serialization;

// Own disposable form, no input handles or user documents.
class FieldCheck {
    static void Require(bool ok){if(!ok)throw new Exception("field check failed");}
    static void Refuses(Action action){
        try{action();}catch(InvalidOperationException){return;}catch(ArgumentException){return;}catch(OperationCanceledException){return;}
        throw new Exception("unexpected acceptance");
    }
    static void Child(){
        using(var form=new Form{Text="Pulse Fixture",ShowInTaskbar=false,ClientSize=new Size(570,230)}){
            for(int i=0;i<3;i++){
                form.Controls.Add(new TextBox{AccessibleName="field"+i,Text="old"+i,Location=new Point(20+170*i,20),Width=128});
                form.Controls.Add(new Button{Text="act"+i,Location=new Point(20+170*i,80),Width=128});
            }
            form.Controls.Add(new TextBox{AccessibleName="secret",UseSystemPasswordChar=true,Location=new Point(20,125)});
            var timer=new System.Windows.Forms.Timer{Interval=16000};timer.Tick+=(s,e)=>form.Close();timer.Start();
            form.Shown+=(s,e)=>{Console.WriteLine(form.Handle.ToInt64());Console.Out.Flush();};
            Application.Run(form);timer.Dispose();
        }
    }
    static string Read(Surface.Target target){return ((ValuePattern)target.Node.GetCurrentPattern(ValuePattern.Pattern)).Current.Value;}
    static void Transfer(ProcessStartInfo start,Surface source,Surface.Target[] rows,Surface.Target a,Surface.Target b){
        using(var proc=Process.Start(start)){
            try{
                var line=proc.StandardOutput.ReadLineAsync();Require(line.Wait(4500));
                var destination=Surface.ForChild(new IntPtr(long.Parse(line.Result)),proc.Id);Thread.Sleep(160);
                var dest=destination.Read().ToArray();
                var x=dest.Single(r=>r.Label=="field0");var y=dest.Single(r=>r.Label=="field1");
                string ids=a.Id+","+b.Id,targets=x.Id+","+y.Id;
                var pinned=new Surface.FieldSource(source,rows,ids);
                var batch=new Surface.FieldList(destination,dest,targets,pinned,()=>true);
                Require(batch.Count==2 && Read(x)=="old0" && Read(y)=="old1");
                Refuses(()=>new Surface.FieldList(destination,dest,targets,pinned,()=>true));
                batch.ApplyOne(0,()=>true);Require(Read(x)=="one" && Read(y)=="old1");
                source.Commit(b,"changed",()=>true);Refuses(()=>batch.ApplyOne(1,()=>true));Require(Read(y)=="old1");
                var next=new Surface.FieldSource(source,rows,ids);
                var diff=new Surface.FieldList(destination,dest,targets,next,()=>true);
                Require(diff.Count==1 && diff.Current.Id==y.Id);
                diff.ApplyOne(0,()=>true);Require(Read(x)=="one" && Read(y)=="changed");
                var equal=new Surface.FieldSource(source,rows,ids);
                Require(new Surface.FieldList(destination,dest,targets,equal,()=>true).Count==0);
                var stale=new Surface.FieldSource(source,rows,ids);
                source.Commit(b,"changed-again",()=>true);
                Refuses(()=>new Surface.FieldList(destination,dest,targets,stale,()=>true));
                var same=new Surface.FieldSource(source,rows,ids);
                Refuses(()=>new Surface.FieldList(source,rows,ids,same,()=>true));
                var skipped=new Surface.FieldSource(source,rows,ids);
                var skips=new Surface.FieldList(destination,dest,targets,skipped,()=>true);
                Require(skips.Count==1);destination.Commit(x,"intervening",()=>true);
                Refuses(()=>skips.ApplyOne(0,()=>true));Require(Read(y)=="changed");
                Refuses(()=>new Surface.FieldSource(source,rows,a.Id+","+a.Id));
                var cancelled=new Surface.FieldSource(source,rows,ids);
                Refuses(()=>new Surface.FieldList(destination,dest,targets,cancelled,()=>false));
                Refuses(()=>new Surface.FieldList(destination,dest,targets,cancelled,()=>true));
            }finally{if(!proc.HasExited){proc.Kill();proc.WaitForExit(3000);}}
        }
    }
    [STAThread] static void Main(string[] args){
        Surface.SetProcessDPIAware();Application.EnableVisualStyles();
        if(args.Length==1 && args[0]=="--child"){Child();return;}
        var start=new ProcessStartInfo(Application.ExecutablePath,"--child"){UseShellExecute=false,RedirectStandardOutput=true,CreateNoWindow=true};
        using(var proc=Process.Start(start)){
            try{
                var line=proc.StandardOutput.ReadLineAsync();Require(line.Wait(4500));
                var w=Surface.ForChild(new IntPtr(long.Parse(line.Result)),proc.Id);Thread.Sleep(180);
                var rows=w.Read();Require(!rows.Any(r=>r.Label=="secret"));
                var first=rows.Single(r=>r.Label=="field0");var second=rows.Single(r=>r.Label=="field1");
                var spec=first.Id+"=one;"+second.Id+"=two";
                Require(rows[w.Locate("定位右边第二个按钮",rows)].Label=="act1");
                Require(rows[w.Locate("定位左边第一个输入框",rows)].Label=="field0");
                Refuses(()=>w.Locate("定位右边第四个按钮",rows));
                Refuses(()=>w.Locate("点击右边第二个按钮",rows));
                Require(Studio.Interrupt("先停一下。") && Studio.Interrupt("取消填写") && !Studio.Interrupt("不要停止"));
                Refuses(()=>new Surface.FieldList(w,rows,first.Id+"=A;"+first.Id+"=B"));
                Refuses(()=>new Surface.FieldList(w,rows,spec+";"+rows.First(r=>r.Op=="press").Id+"=C"));
                var revoked=new Surface.FieldList(w,rows,spec);
                Refuses(()=>revoked.ApplyOne(0,()=>false));Refuses(()=>revoked.ApplyOne(0,()=>true));
                Require(Read(first)=="old0" && Read(second)=="old1");
                var plan=new Surface.FieldList(w,rows,spec);
                plan.ApplyOne(0,()=>true);Require(Read(first)=="one" && Read(second)=="old1");
                Refuses(()=>plan.ApplyOne(0,()=>true));
                w.Commit(first,"manual",()=>true);Refuses(()=>plan.ApplyOne(1,()=>true));
                Require(Read(second)=="old1");
                var fresh=new Surface.FieldList(w,w.Read(),spec);
                fresh.ApplyOne(0,()=>true);fresh.ApplyOne(1,()=>true);
                Refuses(()=>fresh.ApplyOne(1,()=>true));
                Require(Read(first)=="one" && Read(second)=="two" && Read(rows.Single(r=>r.Label=="field2"))=="old2");
                Transfer(start,w,rows.ToArray(),first,second);
                Console.WriteLine(new JavaScriptSerializer().Serialize(new{fields=fresh.Index,crossWindow=true,skippedDriftBlocked=true,cancelledPinSpent=true,staleBlocked=true,duplicateBlocked=true,sideField=true,localSelection=true,interruptText=true}));
            }finally{if(!proc.HasExited){proc.Kill();proc.WaitForExit(3000);}}
        }
    }
}
