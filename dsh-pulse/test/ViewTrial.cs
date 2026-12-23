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
        ViewTrial.Start(stamp);
    }
    public static void Audit(){
        using(var p=Process.GetCurrentProcess())Console.WriteLine(new JavaScriptSerializer().Serialize(new{kind="fixture-audit",uia=Surface.uiaCalls,
            panelCpu=(p.TotalProcessorTime-cpuBase).TotalMilliseconds,workingDelta=p.WorkingSet64-firstUsage}));
    }
}
class ViewTrial:Form {
    static Process child;static int duration;
    readonly int seed,kind;readonly bool shift;
    protected override bool ShowWithoutActivation{get{return true;}}
    int serial,inputs;bool changed;
    public sealed class Badge {public double x,y,angle,ratio,bend;public int pose;public bool original;}
    readonly List<Badge> actors=new List<Badge>();
    ViewTrial(int n,int k,bool altered){
        seed=n;kind=k;shift=altered;int size=k>=20?640:480+240*(seed%10);
        ShowInTaskbar=false;StartPosition=FormStartPosition.Manual;Location=new Point(4,4);AutoScaleMode=AutoScaleMode.None;
        FormBorderStyle=FormBorderStyle.FixedToolWindow;ClientSize=new Size(size,size*3/5);Text="Pulse Fixture";DoubleBuffered=true;
        MouseDown+=(s,e)=>inputs++;KeyDown+=(s,e)=>inputs++;MoveAt(0);
    }
    void MoveAt(double at){
        actors.Clear();changed=kind==10&&at>1820;
        double t=Math.Max(0,Math.Min(1,(at-600-(seed%17)*5)/3400.0));
        double u=shift?-1:1,x=128+t*358,y=192+u*(40+seed%11)*Math.Sin(t*5.8),angle=0,ratio=1,bend=0;
        int pose=0;bool visible=true,original=true;
        if(kind>=20){if(kind!=22)actors.Add(new Badge{x=128,y=192,ratio=1,pose=kind-20,original=true});return;}
        if(kind==0)bend=3*Math.Sin(t*12);
        if(kind==1){angle=u*29*Math.Sin(t*7.6);ratio=1+(shift?.24:.28)*Math.Sin(t*8.6);}
        if(kind==2&&at>=1630){pose=1;angle=shift?-17:15;ratio=shift?.9:1.16;}
        if(kind==3||kind==7){
            double back=kind==7?4210:shift?3160:2870;visible=at<1250||at>=back;
            if(at>=back){x=465+28*Math.Sin((at-back)*.0018);y=235;angle=shift?-26:15;ratio=shift?.86:1.16;}
        }
        if((kind==5||kind==6)&&at>=1740){original=false;pose=kind==5?2:0;}
        if(visible)actors.Add(new Badge{x=x,y=y,ratio=ratio,angle=angle,bend=bend,pose=pose,original=original});
        if(kind==4&&at>=1400&&at<3200)actors.Add(new Badge{x=484,y=91,ratio=shift?.88:1,angle=shift?-15:0,pose=shift?1:0,original=false});
    }
    void DrawBadge(Graphics g,Badge a){
        var mark=g.Save();g.TranslateTransform((float)a.x,(float)a.y);g.RotateTransform((float)a.angle);g.ScaleTransform((float)a.ratio,(float)a.ratio);
        using(var blue=new SolidBrush(a.pose==2?Color.FromArgb(214,73,154):Color.FromArgb(24,148,172)))
        using(var yellow=new SolidBrush(a.pose==2?Color.FromArgb(115,240,216):Color.FromArgb(255,192,48)))
        using(var line=new Pen(Color.FromArgb(226,245,241),3)){
            g.FillEllipse(blue,-36,-36,72,72);g.DrawEllipse(line,-35,-35,70,70);g.FillEllipse(Brushes.MidnightBlue,-28,-28,56,56);
            if(a.pose!=1){
                g.FillPolygon(yellow,new[]{new Point(-21,7),new Point(-1,-25),new Point(5,-7),new Point(24,-4),new Point(3,23),new Point(-4,6)});
                g.FillPolygon(Brushes.MidnightBlue,new[]{new Point(-6,0),new Point(0,-10),new Point(6,0),new Point(0,10)});
                g.FillEllipse(Brushes.WhiteSmoke,-23,-17,8,8);g.FillEllipse(Brushes.WhiteSmoke,13+(int)a.bend,10,8,8);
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
            using(var f=new ViewTrial(seed,int.Parse(p[1]),p[2]=="1")){f.Shown+=(s,e)=>f.BeginInvoke((Action)f.Run);Application.Run(f);}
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
