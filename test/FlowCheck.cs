using System;
using System.IO;
using System.Text;
using System.Linq;
using System.Diagnostics;
using System.Drawing;
using System.Threading;
using System.Windows.Forms;
using System.Web.Script.Serialization;

// Only connects to the tiny counter it started itself. No external-window mode.
class FlowCheck {
    static double Now(){return Stopwatch.GetTimestamp()*1000.0/Stopwatch.Frequency;}
    static void Counter(){
        using(var f=new Form{Text="Pulse Fixture",ClientSize=new Size(590,350),ShowInTaskbar=false})
        using(var expiry=new System.Windows.Forms.Timer{Interval=50000}){
            var b=new Button{Text="Count",Bounds=new Rectangle(165,109,225,65)};
            var status=new Label{Text="0",Bounds=new Rectangle(200,200,150,60)};
            f.Controls.Add(b);f.Controls.Add(status);int clicks=0;
            b.Click+=(s,e)=>{double t=Now();status.Text=(++clicks).ToString();status.Refresh();Console.WriteLine(t.ToString("R",System.Globalization.CultureInfo.InvariantCulture)+" "+clicks);};
            expiry.Tick+=(s,e)=>f.Close();expiry.Start();
            f.Shown+=(s,e)=>{ Console.WriteLine(f.Handle.ToInt64()); };Application.Run(f);
        }
    }
    static string Read(Process p){var x=p.StandardOutput.ReadLineAsync();if(!x.Wait(2400) || x.Result==null)throw new Exception("Counter did not respond");return x.Result;}
    static void Loop(){
        var args=new ProcessStartInfo(Application.ExecutablePath,"counter"){UseShellExecute=false,RedirectStandardOutput=true,CreateNoWindow=true};
        using(var p=Process.Start(args)){try{
            var w=Surface.ForChild(new IntPtr(long.Parse(Read(p))),p.Id);Thread.Sleep(120);
            var row=w.Read().Single(c=>c.Op=="press" && c.Label=="Count");var warm=new WarmRead();
            int[] baseline=null;double start=0;int seq=0;var json=new JavaScriptSerializer();
            Console.WriteLine("ready");string op;
            while((op=Console.ReadLine())!=null){
                if(op=="begin"){
                    if(baseline!=null)throw new Exception("unfinished observation");
                    using(var b=w.Grab())baseline=Pixels.Fingerprint(b);seq++;warm.Cancel();start=Now();Console.WriteLine("armed");
                } else if(op=="warm" && baseline!=null){warm.TryWarm(w,seq);}
                else if(op=="press" && baseline!=null){
                    double line=Now();
                    bool reused=warm.Verify(w,seq,row,baseline,()=>true).GetAwaiter().GetResult();
                    double preview=Now();
                    // This benchmark alone stands in for the person pressing Confirm on its own synthetic counter.
                    using(var b=w.Grab())if(Pixels.Delta(baseline,Pixels.Fingerprint(b))>.09)throw new Exception("stale");
                    double submit=0;
                    w.Commit(row,"",()=>{submit=Now();return true;});
                    var ack=Read(p).Split(' ');if(int.Parse(ack[1])!=seq)throw new Exception("counter error");
                    double clicked=double.Parse(ack[0],System.Globalization.CultureInfo.InvariantCulture);
                    Console.WriteLine(json.Serialize(new{used=reused,position=seq,complete=Math.Round(line-start,3),
                        wait=Math.Round(preview-line,3),preview=Math.Round(preview-start,3),submit=Math.Round(submit-start,3),click=Math.Round(clicked-start,3)}));
                    baseline=null;
                }else throw new Exception("bad replay command");
            }
        }finally{if(!p.HasExited){p.Kill();p.WaitForExit(2000);}}}
    }
    [STAThread] public static void Main(string[] args){
        Console.OutputEncoding=new UTF8Encoding(false);Surface.SetProcessDPIAware(); Application.EnableVisualStyles();
        if(args.Length==1&&args[0]=="counter")Counter();else Loop();
    }
}
