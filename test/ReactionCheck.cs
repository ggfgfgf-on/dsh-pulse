using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Linq;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

// Separate program for measurement only. No target, address or process arguments.
class ReactionCheck {
    static readonly JavaScriptSerializer Json=new JavaScriptSerializer();
    static double Ms(){return Stopwatch.GetTimestamp()*1000.0/Stopwatch.Frequency;}
    static double P(IEnumerable<double> values, double p){var x=values.OrderBy(v=>v).ToArray();return x.Length==0 ? -1 : Math.Round(x[(int)Math.Ceiling(p*x.Length)-1],2);}
    sealed class Trial {
        public int order, period, wait; public bool negative;
        public double start=-1, end=-1;public int received;
    }
    static readonly Color Red=Color.FromArgb(181,51,61), Green=Color.FromArgb(76,195,94);
    static void Child(){
        using(var f=new Form{Text="Pulse Fixture",ClientSize=new Size(590,350),ShowInTaskbar=false,StartPosition=FormStartPosition.Manual,Location=new Point(35,35),BackColor=Red})
        using(var timeout=new System.Windows.Forms.Timer{Interval=55000})
        using(var trigger=new System.Windows.Forms.Timer()){
            var button=new Button{Text="Pulse test",Bounds=new Rectangle(220,146,150,58),UseVisualStyleBackColor=true};
            f.Controls.Add(button); Trial t=null; var rng=new Random(39802);
            button.Click+=(s,e)=>{if(t!=null){ t.received++; if(t.end<0)t.end=Ms(); }};
            trigger.Tick+=(s,e)=>{
                trigger.Stop();if(t==null)return;
                // Timestamp the app state change, not presentation at the physical monitor.
                t.start=Ms(); f.BackColor=t.negative? Color.FromArgb(235,142,40) : Green; f.Refresh();
            };
            timeout.Tick+=(s,e)=>f.Close();timeout.Start();
            f.Shown+=(s,e)=>{
                Console.WriteLine(f.Handle.ToInt64());
                var reader=new Thread(delegate(){try{string msg;while((msg=Console.ReadLine())!=null){
                    string op=msg; f.Invoke((Action)delegate{
                        if(op=="start" || op=="decoy"){
                            t=new Trial{negative=op=="decoy",wait=rng.Next(115,308)};f.BackColor=Red;f.Refresh();trigger.Interval=t.wait;trigger.Start();
                            Console.WriteLine("armed");
                        } else if(op=="end"){
                            trigger.Stop();Console.WriteLine(Json.Serialize(t));t=null;f.BackColor=Red;f.Refresh();
                        }
                    });
                }}catch(Exception){}finally{try{f.BeginInvoke((Action)f.Close);}catch{}}});
                reader.IsBackground=true;reader.Start();
            };
            Application.Run(f);
        }
    }
    static string Reply(Process child){var task=child.StandardOutput.ReadLineAsync(); if(!task.Wait(3500)||task.Result==null)throw new Exception("Fixture did not reply");return task.Result;}
    static bool GreenFrame(Bitmap b){
        int votes=0; for(int y=1;y<6;y++)for(int x=1;x<9;x++){
            var c=b.GetPixel(x*b.Width/9,y*b.Height/6);
            if(c.G>155 && c.G-c.R>65 && c.G-c.B>65)votes++;
        }
        return votes>=30;
    }
    static void Test(){
        var psi=new ProcessStartInfo(Application.ExecutablePath,"--react-child"){UseShellExecute=false,RedirectStandardOutput=true,RedirectStandardInput=true,CreateNoWindow=true};
        using(var child=Process.Start(psi)){try{
            var w=Surface.ForChild(new IntPtr(long.Parse(Reply(child))),child.Id);
            var button=w.Read().Single(row=>row.Op=="press" && row.Label=="Pulse test");
            var times=new List<Trial>(); var capture=new List<double>(); var invoke=new List<double>();
            var samples=new Dictionary<int,int>{{125,0},{20,0}};int seq=0;
            for(int pair=0;pair<30;pair++){
                foreach(var period in pair%2==0?new[]{125,20}:new[]{20,125}){
                    child.StandardInput.WriteLine(pair%5==2?"decoy":"start");if(Reply(child)!="armed")throw new Exception("not armed");
                    double limit=Ms()+620; bool sent=false;
                    // Sensor consumes raster pixels only. Child timing and results are read after the decision.
                    while(Ms()<limit){
                        double before=Ms(); bool go; using(var b=w.Grab()){go=GreenFrame(b);} samples[period]++;capture.Add(Ms()-before);
                        if(go){
                            double at=Ms(); w.Commit(button,"",()=>Ms()<limit+150); invoke.Add(Ms()-at);sent=true;break;
                        }
                        int pause=(int)Math.Ceiling(before+period-Ms());if(pause>0)Thread.Sleep(pause);
                    }
                    if(sent)Thread.Sleep(28);child.StandardInput.WriteLine("end");
                    var t=Json.Deserialize<Trial>(Reply(child)); t.period=period;t.order=seq++;times.Add(t);
                }
            }
            var reports=times.GroupBy(row=>row.period).Select(group=>{
                var positives=group.Where(t=>!t.negative).ToList();
                var ok=positives.Where(t=>t.start>0 && t.end>=t.start && t.received==1).Select(t=>t.end-t.start).ToList();
                return new {periodMs=group.Key,captures=samples[group.Key],signals=positives.Count,correct=ok.Count,
                    earlyOrDuplicate=group.Count(t=>t.received>1 || (t.received>0 && t.end<t.start)),
                    missed=positives.Count(x=>x.received==0),decoys=group.Count(t=>t.negative),falseAlarms=group.Count(t=>t.negative && t.received>0),
                    mean=ok.Count>0?Math.Round(ok.Average(),2):-1,p50=P(ok,.5),p95=P(ok,.95)};
            }).ToArray();
            Console.WriteLine(Json.Serialize(new{method="child colour change to child UIA Click, milliseconds; detector prearmed, no remote model",reports=reports,
                captureP50=P(capture,.5),invokeReturnP50=P(invoke,.5),trials=times.Select(t=>new{t.order,t.period,t.negative,t.received,t.wait,
                elapsed=t.end<0 || t.start<0 ? (double?)null:Math.Round(t.end-t.start,3)}).ToArray()}));
        }finally{ if(!child.HasExited){child.StandardInput.Close();if(!child.WaitForExit(1200))child.Kill();child.WaitForExit(2000);} }}
    }
    [STAThread] public static void Main(string[] args){
        Console.OutputEncoding=new System.Text.UTF8Encoding(false); Surface.SetProcessDPIAware();Application.EnableVisualStyles();
        if(args.Length==1 && args[0]=="--react-child"){Child();return;} Test();
    }
}
