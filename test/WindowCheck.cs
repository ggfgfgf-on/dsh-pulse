using System;
using System.Drawing;
using System.Diagnostics;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using System.Threading;
using System.Linq;
using System.Collections.Generic;

// Test-only: only the child we just launched. Never enumerate other windows.
sealed partial class Surface {
    public static Surface ForChild(IntPtr h,int child){
        int pid; GetWindowThreadProcessId(h,out pid);
        if(pid!=child || Title(h)!="Pulse Fixture") throw new Exception("not our fixture");
        return new Surface(h,child,"Pulse Fixture");
    }
}

class WindowCheck {
    static double P(List<double> ts, double q){ var a=ts.ToArray();Array.Sort(a);return Math.Round(a[(int)Math.Ceiling(q*a.Length)-1],2); }
    static void Child(){
        using (var f=new Form{Text="Pulse Fixture",ShowInTaskbar=false,Size=new Size(600,360),StartPosition=FormStartPosition.Manual,Location=new Point(30,30)}) {
            var edit=new TextBox{AccessibleName="FixtureField",Location=new Point(30,40),Width=245};
            var btn=new Button{Text="Test",Location=new Point(30,100),Width=130};
            var secret=new TextBox{AccessibleName="PrivateField",Location=new Point(30,175),UseSystemPasswordChar=true};
            var list=new ListBox{AccessibleName="Pages",Location=new Point(340,30),Size=new Size(190,205)};
            for(int j=0;j<80;j++)list.Items.Add("Page "+j); f.Controls.Add(list);
            f.Controls.Add(edit);f.Controls.Add(btn);f.Controls.Add(secret);
            btn.Click+=(s,e)=>btn.Text="Changed";
            var timer=new System.Windows.Forms.Timer{Interval=15000};timer.Tick+=(s,e)=>f.Close();timer.Start();
            f.Shown+=(s,e)=>{Console.WriteLine(f.Handle.ToInt64());Console.Out.Flush();};
            Application.Run(f);timer.Dispose();
        }
    }
    [STAThread] public static void Main(string[] args){
        Console.OutputEncoding=new System.Text.UTF8Encoding(false);
        Surface.SetProcessDPIAware(); Application.EnableVisualStyles();
        if(args.Length==1 && args[0]=="--child"){Child();return;}
        var start=new ProcessStartInfo(Application.ExecutablePath,"--child"){UseShellExecute=false,RedirectStandardOutput=true,CreateNoWindow=true};
        using(var proc=Process.Start(start)){
            try {
                var line=proc.StandardOutput.ReadLineAsync();if(!line.Wait(4500))throw new Exception("fixture startup timeout");
                var w=Surface.ForChild(new IntPtr(long.Parse(line.Result)),proc.Id); Thread.Sleep(160);
                var capture=new List<double>(); var dispatch=new List<double>();var loop=new List<double>();
                var rows=w.Read(); var edit=rows.Single(x=>x.Op=="fill" && x.Label=="FixtureField");
                var btn=rows.Single(x=>x.Op=="press" && x.Label=="Test");
                if(rows.Any(x=>x.Label=="PrivateField"))throw new Exception("password exposed");
                bool cancelled=false;try{w.Commit(edit,"wrong",()=>false);}catch{cancelled=true;}
                if(!cancelled)throw new Exception("stale input");
                for(int i=0;i<24;i++){
                    var sw=Stopwatch.StartNew();int[] before;
                    using(var frame=w.Grab())before=Pixels.Fingerprint(frame);
                    capture.Add(sw.Elapsed.TotalMilliseconds);var at=sw.Elapsed.TotalMilliseconds;
                    var row=w.Read().Single(x=>x.Op=="fill");
                    w.Commit(row,i%2==0?"ALPHA-123456789":"BETA-abcdefghij",()=>true);
                    dispatch.Add(sw.Elapsed.TotalMilliseconds-at);
                    bool updated=false;
                    for(int tries=0;tries<10 && !updated;tries++){
                        using(var frame=w.Grab())updated=Pixels.Delta(before,Pixels.Fingerprint(frame))>0;
                        if(!updated)Thread.Sleep(10);
                    }
                    if(!updated)throw new Exception("no visual change");
                    loop.Add(sw.Elapsed.TotalMilliseconds);
                }
                var scroll=w.Read().First(x=>x.Op=="scroll");
                var clock=Stopwatch.StartNew();
                // Reading the scroll position may take more than one poll. Cancel
                // by confirmed moves rather than by calls to the liveness check.
                var burst=w.ScrollSeries(scroll,true,completed=>completed<4);
                if(!burst.Contains(" 4 步") || clock.ElapsedMilliseconds>2500)throw new Exception("burst did not stop: "+burst);
                if(!w.ScrollSeries(scroll,true,completed=>false).Contains(" 0 步"))throw new Exception("cancelled scroll moved");
                var pattern=(System.Windows.Automation.ScrollPattern)scroll.Node.GetCurrentPattern(System.Windows.Automation.ScrollPattern.Pattern);
                var scrollStart=pattern.Current.VerticalScrollPercent;bool interrupted=false;
                try{w.ScrollSeries(scroll,true,completed=>pattern.Current.VerticalScrollPercent==scrollStart);}
                catch(OperationCanceledException){interrupted=true;}
                if(!interrupted || pattern.Current.VerticalScrollPercent<=scrollStart)throw new Exception("failed to stop at first movement");
                var movements=new List<Surface.ScrollReceipt>();
                foreach(int position in new[]{65,15,80,35,35}){
                    var report=w.ScrollTo(scroll,position,()=>true);movements.Add(report);
                    if(Math.Abs(report.final-position)>1.5 || report.steps>12 || report.status!="已到达")throw new Exception("scroll servo: "+report);
                }
                if(movements.Last().steps!=0)throw new Exception("repeated setpoint moved");
                bool stopServo=false;
                try{w.ScrollTo(scroll,55,()=>false);}catch(OperationCanceledException){stopServo=true;}
                if(!stopServo)throw new Exception("cancel failed");
                if(w.ScrollTo(scroll,35,()=>true).steps!=0)throw new Exception("cancel drift");
                w.Commit(btn,"",()=>true); Thread.Sleep(120);
                if(!w.Read().Any(x=>x.Label=="Changed"))throw new Exception("button did not change");
                bool stale=false;try{w.Commit(btn,"",()=>true);}catch{stale=true;}
                if(!stale)throw new Exception("old button was invoked again");
                Console.WriteLine(new JavaScriptSerializer().Serialize(new{samples=loop.Count,cancelled=cancelled, staleBlocked=stale,
                    servo=movements,stopServo=stopServo,passwordFiltered=true,burst=burst,grabP50=P(capture,.5),grabP95=P(capture,.95),uiaP50=P(dispatch,.5),uiaP95=P(dispatch,.95),
                    loopP50=P(loop,.5),loopP95=P(loop,.95)}));
            }finally{if(!proc.HasExited){proc.Kill();proc.WaitForExit(2000);}}
        }
    }
}
