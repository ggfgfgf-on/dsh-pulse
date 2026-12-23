using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.Threading;
using System.Threading.Tasks;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Forms;

// No target controls, no UIA record tags. This fixture is never in the shipping binary.
sealed partial class Surface {
    internal static int uiaCalls;
    partial void CountFollowUia(){Interlocked.Increment(ref uiaCalls);}
}
sealed partial class Studio {
    protected override bool ShowWithoutActivation {get{return true;}}
    static TimeSpan cpuBase;
    static long firstUsage;
    public void AttachCanvas(Surface owned,int mode){
        var usage=new System.Windows.Forms.Timer{Interval=4000};usage.Tick+=(q,r)=>{
            if(follow==null)return;using(var p=Process.GetCurrentProcess())Send(new{kind="fixture-memory",age=ClockMs()-follow.origin,
                privateBytes=p.PrivateMemorySize64,working=p.WorkingSet64,handles=p.HandleCount,gc=GC.CollectionCount(2),cpu=(p.TotalProcessorTime-cpuBase).TotalMilliseconds});
        };usage.Start();FormClosed+=(q,r)=>usage.Dispose();
        info.TextChanged+=(s,e)=>{
            if(info.Text.StartsWith("实时观察"))Send(new{kind="fixture-hint",text=info.Text,marks=follow!=null&&follow.marks!=null?follow.marks.Length:0});
        };
        Hide();sources.Items.Add(owned);sources.SelectedIndex=0;Bind();
        var limit=new System.Windows.Forms.Timer{Interval=85000};limit.Tick+=(s,e)=>Close();limit.Start();
        // Stopping a watch must not kill the independent paint log before its final receipt.
        if(mode<20)return;
        var shutdown=new System.Windows.Forms.Timer{Interval=40};
        shutdown.Tick+=(s,e)=>{if(!previewAllowed){shutdown.Stop();Close();}};
        shutdown.Start();FormClosed+=(s,e)=>shutdown.Dispose();
        var pick=new System.Windows.Forms.Timer{Interval=280};
        pick.Tick+=(s,e)=>{
            if(last==null||!previewAllowed||!learnEnabled||localSelection!=null)return;
            var b=PreviewArea();if(b.Width<=0||b.Height<=0)return;
            Func<double,double,Point> pt=(x,y)=>new Point((int)Math.Round(b.Left+x*b.Width),(int)Math.Round(b.Top+y*b.Height));
            pick.Stop();pickStart=pt(.1375,.395833333);CompletePick(pt(.2625,.604166667));
        };pick.Start();FormClosed+=(s,e)=>pick.Dispose();
    }
    partial void InspectPacePicture(Bitmap picture,double acquired){
        int serial=0;
        for(int bit=0;bit<14;bit++){bool a=picture.GetPixel(10+bit*8,9).R>130,b=picture.GetPixel(10+bit*8,18).R>130;if(a==b){serial=-1;break;}if(a)serial|=1<<bit;}
        Send(new{kind="fixture-paint",acquired,serial});
    }
    Bitmap fixtureCanvas;
    partial void InspectTrackReceipt(double acquired,string status){
        Send(new{kind="fixture-receipt",acquired,status,at=ClockMs()});
        if(status!="accepted")return;
        if(fixtureCanvas==null){fixtureCanvas=new Bitmap(image.Width,image.Height);FormClosed+=(s,e)=>fixtureCanvas.Dispose();}
        // Exercise the actual overlay painter on a private bitmap. No desktop pixels are read.
        using(var g=Graphics.FromImage(fixtureCanvas)){g.Clear(Color.Black);PaintFollow(g);g.Flush();}
    }
    partial void InspectTrackPaint(double acquired,int count){
        Send(new{kind="fixture-render",acquired,count,at=ClockMs()});
    }
    partial void FollowBegin(double stamp){
        using(var p=Process.GetCurrentProcess()){cpuBase=p.TotalProcessorTime;firstUsage=p.WorkingSet64;}
        SceneTrial.Start(stamp);
    }
    public static void Audit(){
        using(var p=Process.GetCurrentProcess())Console.WriteLine(new JavaScriptSerializer().Serialize(new{kind="fixture-audit",uia=Surface.uiaCalls,
            panelCpu=(p.TotalProcessorTime-cpuBase).TotalMilliseconds,workingDelta=p.WorkingSet64-firstUsage}));
    }
}
class SceneTrial:Form {
    static Process child;static int duration;
    readonly int seed,kind;readonly bool shift;
    protected override bool ShowWithoutActivation{get{return true;}}
    int serial,inputs;bool changed;
    public sealed class Badge {public double x,y,angle,ratio;public int pose,slot;public bool original,partial;}
    readonly List<Badge> actors=new List<Badge>();
    SceneTrial(int n,int k,bool altered){
        seed=n;kind=k;shift=altered;int size=k>=20?640:480+240*(seed%10);
        ShowInTaskbar=false;StartPosition=FormStartPosition.Manual;Location=new Point(4,4);AutoScaleMode=AutoScaleMode.None;
        FormBorderStyle=FormBorderStyle.FixedToolWindow;ClientSize=new Size(size,size*3/5);Text="Pulse Fixture";DoubleBuffered=true;
        MouseDown+=(s,e)=>inputs++;KeyDown+=(s,e)=>inputs++;MoveAt(0);
    }
    void MoveAt(double at){
        actors.Clear();changed=kind==8&&at>=1880;
        if(kind>=20){
            if(kind!=26)actors.Add(new Badge{slot=1,x=128,y=192,ratio=1,pose=kind-20,original=true});
            return;
        }
        double t=Math.Max(0,Math.Min(1,(at-350-(seed%17)*5)/2920.0));bool phase=at>=1180&&at<2630;
        double sign=shift?-1:1;double a=118+20*Math.Sin(t*7),b=506+26*Math.Cos(t*5),ay=133,by=240;
        int pose=0;double angle=0,ratio=1;bool visible=true;
        if(kind==0){a=115+402*t;b=525-402*t;ay=120+16*Math.Sin(t*5);by=232+10*Math.Cos(t*6);}
        if(kind==13){if(phase){a=349;ay=124;pose=1;}else{a=114;ay=130;}}
        if(kind==1){pose=phase?1:0;angle=phase?sign*15:0;ratio=phase?(shift?.88:1.16):1;ay=120+110*t;by=245-128*t;}
        if(kind==2){a=160;ay=166;phase=at>=1250&&at<(shift?1690:1660);}
        if(kind==4){a=209;ay=142;}
        if(kind==5||kind==11){visible=at<870||at>=(kind==11?3680:shift?2870:2480);if(at>=2480){a=327;ay=211;angle=15;}}
        if(kind==7){a=115;b=320;ay=116;by=116;pose=phase?1:0;}
        if(kind==12){a=310;b=310;ay=by=184;ratio=.74;}
        if(visible)actors.Add(new Badge{slot=1,x=a,y=ay,angle=angle,ratio=ratio,pose=pose,original=kind!=6||at<1520,partial=kind==2&&phase});
        if(kind==4){
            if(!phase)actors.Add(new Badge{slot=2,x=403,y=143,ratio=1,pose=4,original=true});
            actors.Add(new Badge{slot=3,x=b,y=272,ratio=1,pose=2,original=true});
        }else actors.Add(new Badge{slot=2,x=b,y=by,ratio=kind==12?1.34:1,pose=kind==12?3:2,original=true});
        if(kind==3&&phase)actors.Add(new Badge{slot=0,x=331,y=181,ratio=shift?.88:1,angle=shift?-15:0,pose=0,original=false});
        if(kind==7){
            actors.Add(new Badge{slot=3,x=488,y=248+16*Math.Sin(t*5),ratio=1,pose=3,original=true});
            actors.Add(new Badge{slot=4,x=232,y=265,ratio=1,pose=5,original=true});
        }
    }
    void DrawBadge(Graphics g,Badge a){
        var mark=g.Save();g.TranslateTransform((float)a.x,(float)a.y);g.RotateTransform((float)a.angle);g.ScaleTransform((float)a.ratio,(float)a.ratio);
        if(a.pose==2||a.pose==3||a.pose==5){
            if(a.pose==2){
                g.FillPolygon(Brushes.SeaGreen,new[]{new Point(-34,23),new Point(-29,-18),new Point(0,-34),new Point(32,-22),new Point(30,22),new Point(0,34)});
                g.FillEllipse(Brushes.PaleGreen,-23,-26,42,50);g.FillEllipse(Brushes.DarkGreen,-16,-17,28,31);
                using(var pen=new Pen(Color.WhiteSmoke,5)){g.DrawLine(pen,-18,20,18,-20);g.DrawLine(pen,0,0,-6,-14);}
            }else if(a.pose==3){
                using(var pen=new Pen(Color.Coral,7))g.DrawRectangle(pen,-35,-35,70,70);
                using(var pen=new Pen(Color.FloralWhite,3))g.DrawRectangle(pen,-29,-29,58,58);
                g.FillRectangle(Brushes.Gold,-12,-37,24,9);g.FillRectangle(Brushes.AliceBlue,-37,-8,9,16);
            }else{
                g.FillPolygon(Brushes.MediumPurple,new[]{new Point(-30,-10),new Point(0,-37),new Point(34,-8),new Point(0,36)});
                g.FillPolygon(Brushes.WhiteSmoke,new[]{new Point(-21,-9),new Point(0,-27),new Point(20,-9),new Point(0,11)});
                g.FillRectangle(Brushes.Indigo,-6,-12,12,33);
            }
            g.Restore(mark);return;
        }
        using(var blue=new SolidBrush(a.pose==4?Color.FromArgb(27,145,170):Color.FromArgb(24,148,172)))
        using(var yellow=new SolidBrush(a.pose==4?Color.FromArgb(254,190,53):Color.FromArgb(255,192,48)))
        using(var line=new Pen(Color.FromArgb(226,245,241),3)){
            g.FillEllipse(blue,-36,-36,72,72);g.DrawEllipse(line,-35,-35,70,70);g.FillEllipse(Brushes.MidnightBlue,-28,-28,56,56);
            if(a.pose!=1){
                g.FillPolygon(yellow,new[]{new Point(-21,7),new Point(-1,-25),new Point(5,-7),new Point(24,-4),new Point(3,23),new Point(-4,6)});
                g.FillPolygon(Brushes.MidnightBlue,new[]{new Point(-6,0),new Point(0,-10),new Point(6,0),new Point(0,10)});
                g.FillEllipse(Brushes.WhiteSmoke,-23,-17,8,8);g.FillEllipse(Brushes.WhiteSmoke,13,10,8,8);
            }else{
                g.FillEllipse(Brushes.WhiteSmoke,-22,-23,43,43);g.FillEllipse(Brushes.MidnightBlue,-10,-24,34,32);
                g.FillPolygon(yellow,new[]{new Point(7,-20),new Point(12,-11),new Point(21,-8),new Point(12,-4),new Point(7,5),new Point(3,-4),new Point(-6,-8),new Point(3,-11)});
                g.FillRectangle(yellow,-20,20,24,4);
            }
        }g.Restore(mark);
    }
    protected override void OnPaint(PaintEventArgs e){
        var g=e.Graphics;g.Clear(changed?Color.FromArgb(229,226,220):shift?Color.FromArgb(39,45,60):Color.FromArgb(20,32,46));
        for(int bit=0;bit<14;bit++){bool on=(serial&(1<<bit))!=0;g.FillRectangle(on?Brushes.White:Brushes.Black,7+bit*8,6,6,6);g.FillRectangle(on?Brushes.Black:Brushes.White,7+bit*8,15,6,6);}
        g.SmoothingMode=System.Drawing.Drawing2D.SmoothingMode.AntiAlias;float s=ClientSize.Width/640f;g.ScaleTransform(s,s);
        using(var line=new Pen(Color.FromArgb(65,76,90),3)){for(int i=0;i<6;i++){int x=32+i*98;g.DrawEllipse(line,x,320,30,30);g.DrawLine(line,x+35,336,x+73,336);}}
        foreach(var a in actors)DrawBadge(g,a);
        foreach(var a in actors)if(a.partial){
            using(var mask=new SolidBrush(Color.FromArgb(86,91,102)))if(seed>=41400&&seed%10==1)g.FillRectangle(mask,(int)a.x-44,(int)a.y-44,42,88);
            else if(seed>=41400&&seed%10==2)g.FillRectangle(mask,(int)a.x-44,(int)a.y+2,88,42);
            else g.FillRectangle(mask,(int)a.x+(shift?2:4),(int)a.y-44,44,88);
        }
    }
    async void Run(){
        Refresh();Console.WriteLine(Handle.ToInt64());Console.Out.Flush();
        string line=await Task.Run(()=>Console.ReadLine());if(line==null){Close();return;}
        double origin=double.Parse(line,CultureInfo.InvariantCulture),next=0;var marks=new List<object>();
        marks.Add(new{serial,at=0.0,actors=actors.ToArray()});
        while(!IsDisposed){
            double at=StoryClip.Now()-origin;if(at<next){await Task.Delay(2);continue;}next=at+12;
            MoveAt(at);serial++;Refresh();marks.Add(new{serial,at=StoryClip.Now()-origin,actors=actors.ToArray()});
            if(at>duration+150)break;
        }
        Console.WriteLine(new JavaScriptSerializer{MaxJsonLength=4000000}.Serialize(new{kind="fixture-truth",seed,style=kind,shift,marks,
          side=80,width=ClientSize.Width,height=ClientSize.Height,inputs,controls=Controls.Count}));Console.Out.Flush();
        await Task.Delay(850);Close();
    }
    public static void Start(double stamp){
        child.StandardInput.WriteLine(stamp.ToString("R",CultureInfo.InvariantCulture));child.StandardInput.Flush();
        Task.Run(()=>{var answer=child.StandardOutput.ReadLine();if(answer!=null){
            Studio.Audit();
            Console.WriteLine(answer);
        }});
    }
    [STAThread] static void Main(string[] args){
        try{RunMain(args);}catch(Exception error){Console.Error.WriteLine(error.GetType().Name+" at "+(error.TargetSite==null?"start":error.TargetSite.Name)+" "+error.Message);Environment.ExitCode=2;}
    }
    static void RunMain(string[] args){
        Console.InputEncoding=new UTF8Encoding(false);Console.OutputEncoding=new UTF8Encoding(false);
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);Surface.SetProcessDPIAware();Application.EnableVisualStyles();
        bool target=args.Length==2&&args[0]=="child";var p=args[target?1:0].Split(':');
        int seed=int.Parse(p[0]);duration=1000*int.Parse(p[3]);
        if(target){
            var cutoff=new System.Threading.Timer(o=>Environment.Exit(3),null,85000,Timeout.Infinite);
            using(var f=new SceneTrial(seed,int.Parse(p[1]),p[2]=="1")){f.Shown+=(s,e)=>f.BeginInvoke((Action)f.Run);Application.Run(f);}
            GC.KeepAlive(cutoff);return;
        }
        var si=new ProcessStartInfo(Application.ExecutablePath,"child "+args[0]){UseShellExecute=false,RedirectStandardInput=true,RedirectStandardOutput=true,CreateNoWindow=true};
        using(child=Process.Start(si)){try{
            var pipe=child.StandardOutput.ReadLineAsync();if(!pipe.Wait(3000))throw new Exception("missing child");
            if(pipe.Result==null)throw new Exception("fixture failed before first draw");var owned=Surface.ForChild(new IntPtr(long.Parse(pipe.Result)),child.Id);
            using(var panel=new Studio(true,true,true)){panel.Shown+=(s,e)=>panel.AttachCanvas(owned,int.Parse(p[1]));Application.Run(panel);}
        }finally{if(!child.HasExited){child.Kill();child.WaitForExit(1500);}}}
    }
}
