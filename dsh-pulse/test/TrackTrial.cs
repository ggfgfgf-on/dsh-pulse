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
    public void AttachCanvas(Surface owned){
        var usage=new System.Windows.Forms.Timer{Interval=4000};usage.Tick+=(q,r)=>{
            if(follow==null)return;using(var p=Process.GetCurrentProcess())Send(new{kind="fixture-memory",age=ClockMs()-follow.origin,
                privateBytes=p.PrivateMemorySize64,working=p.WorkingSet64,handles=p.HandleCount,gc=GC.CollectionCount(2),cpu=(p.TotalProcessorTime-cpuBase).TotalMilliseconds});
        };usage.Start();FormClosed+=(q,r)=>usage.Dispose();
        info.TextChanged+=(s,e)=>{
            if(info.Text.StartsWith("实时观察"))Send(new{kind="fixture-hint",text=info.Text,marks=follow!=null&&follow.marks!=null?follow.marks.Length:0});
        };
        Hide();sources.Items.Add(owned);sources.SelectedIndex=0;Bind();
        var limit=new System.Windows.Forms.Timer{Interval=85000};limit.Tick+=(s,e)=>Close();limit.Start();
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
        TrackTrial.Start(stamp);
    }
    public static void Audit(){
        using(var p=Process.GetCurrentProcess())Console.WriteLine(new JavaScriptSerializer().Serialize(new{kind="fixture-audit",uia=Surface.uiaCalls,
            panelCpu=(p.TotalProcessorTime-cpuBase).TotalMilliseconds,workingDelta=p.WorkingSet64-firstUsage}));
    }
}
class TrackTrial:Form {
    static Process child;static int duration;
    readonly int seed,kind,side,total;readonly bool shift;
    protected override bool ShowWithoutActivation{get{return true;}}
    int serial,inputs;bool changed;
    public sealed class ObjectState {public int initial,x,y,style;public bool visible,replaced;}
    readonly List<ObjectState> actors=new List<ObjectState>();
    TrackTrial(int n,int k,bool altered){
        seed=n;kind=k;shift=altered;side=shift?30:34;total=(kind==0||kind==2||kind==5)?3:kind==7?4:2;
        ShowInTaskbar=false;StartPosition=FormStartPosition.Manual;Location=new Point(4,4);AutoScaleMode=AutoScaleMode.None;
        FormBorderStyle=FormBorderStyle.FixedToolWindow;ClientSize=new Size(480+240*(seed%100),288+144*(seed%100));Text="Pulse Fixture";DoubleBuffered=true;
        MouseDown+=(s,e)=>inputs++;KeyDown+=(s,e)=>inputs++;MoveAt(0);
    }
    void MoveAt(double at){
        double t=Math.Max(0,Math.Min(1,(at-430-seed%17*4)/2740));
        int w=ClientSize.Width;double scale=w/480.0;
        actors.Clear();changed=kind==11&&at>=1420;
        for(int i=0;i<total;i++){
            double x=66+i*(342.0/(total-1)),y=78+(i%2)*118+26*Math.Sin(t*6.28+i);
            bool visible=true,replaced=false;int style=i;
            if(kind==1||kind==4||kind==13){
                double u=(kind==13||(kind==4&&seed%2==1))&&t>.5?1-t:t;
                x=i==0?68+344*u:412-344*u;y=142+(shift?11:0);if(kind!=1)style=0;
            }else if(kind==3){
                double u=t<.5?t:1-t;x=i==0?64+289*u:416-289*u;y=143+(i==0?-2:2);
            }else if(kind==7){
                x=52+i*122+25*Math.Sin(i+t*7);y=107+(i%2)*76+39*Math.Sin(t*6+i);
            }else{
                x+=34*Math.Sin(t*7+i*.6);
                if(kind==2&&i==1)visible=at<1580||at>=(shift?1830:1780);
                if(kind==9&&i==0)visible=at<1170||at>=2040;
                if((kind==5||kind==6)&&i==0&&at>=1760){replaced=true;if(kind==5)style=3;}
                if(kind==12&&i==1)visible=false;
            }
            actors.Add(new ObjectState{initial=i+1,x=(int)Math.Round(x*scale),y=(int)Math.Round(y*scale),visible=visible,style=style,replaced=replaced});
        }
        if(kind==8&&at>=1350&&at<1830){var a=actors[0];actors.Add(new ObjectState{initial=0,x=a.x+(int)(scale*(side+7)),y=a.y,visible=true,style=0,replaced=true});}
    }
    int SizeOf(){return (int)Math.Round(side*ClientSize.Width/480.0);}
    protected override void OnPaint(PaintEventArgs e){
        var g=e.Graphics;g.Clear(changed?Color.FromArgb(230,222,220):shift?Color.FromArgb(45,44,56):Color.FromArgb(27,37,52));
        // Grayscale synchronisation strip: it cannot pass the selected hue filter.
        for(int bit=0;bit<14;bit++){bool on=(serial&(1<<bit))!=0;g.FillRectangle(on?Brushes.White:Brushes.Black,7+bit*8,6,6,6);g.FillRectangle(on?Brushes.Black:Brushes.White,7+bit*8,15,6,6);}
        using(var red=new SolidBrush(shift?Color.FromArgb(241,54,59):Color.FromArgb(222,48,54))){
            int s=SizeOf();foreach(var a in actors){if(!a.visible)continue;
                int x=a.x-s/2,y=a.y-s/2;g.FillRectangle(red,x,y,s,s);
                // Everyday bar, stripe, dot and frame motifs have no unique encoded identity.
                if(a.style==0)g.FillRectangle(Brushes.WhiteSmoke,x+3*s/8,y+s/6,s/4,2*s/3);
                if(a.style==1)g.FillRectangle(Brushes.WhiteSmoke,x+s/6,y+3*s/8,2*s/3,s/4);
                if(a.style==2){g.FillEllipse(Brushes.WhiteSmoke,x+s/5,y+s/5,3*s/5,3*s/5);g.FillEllipse(red,x+3*s/8,y+3*s/8,s/4,s/4);}
                if(a.style==3){g.FillRectangle(Brushes.WhiteSmoke,x+s/6,y+s/6,2*s/3,2*s/3);g.FillRectangle(red,x+3*s/8,y+3*s/8,s/4,s/4);}
            }
        }
    }
    async void Run(){
        Refresh();Console.WriteLine(Handle.ToInt64());Console.Out.Flush();
        string line=await Task.Run(()=>Console.ReadLine());if(line==null)return;
        double origin=double.Parse(line,CultureInfo.InvariantCulture),next=0;var marks=new List<object>();
        marks.Add(new{serial,at=0.0,actors=actors.ToArray()});
        while(!IsDisposed){
            double at=StoryClip.Now()-origin;if(at<next){await Task.Delay(2);continue;}next=at+12;
            MoveAt(at);serial++;Refresh();marks.Add(new{serial,at=StoryClip.Now()-origin,actors=actors.ToArray()});
            if(at>duration+150)break;
        }
        Console.WriteLine(new JavaScriptSerializer{MaxJsonLength=4000000}.Serialize(new{kind="fixture-truth",seed,style=kind,shift,marks,
          side=SizeOf(),width=ClientSize.Width,height=ClientSize.Height,inputs,controls=Controls.Count}));Console.Out.Flush();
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
            using(var f=new TrackTrial(seed,int.Parse(p[1]),p[2]=="1")){f.Shown+=(s,e)=>f.BeginInvoke((Action)f.Run);Application.Run(f);}
            GC.KeepAlive(cutoff);return;
        }
        var si=new ProcessStartInfo(Application.ExecutablePath,"child "+args[0]){UseShellExecute=false,RedirectStandardInput=true,RedirectStandardOutput=true,CreateNoWindow=true};
        using(child=Process.Start(si)){try{
            var pipe=child.StandardOutput.ReadLineAsync();if(!pipe.Wait(3000))throw new Exception("missing child");
            if(pipe.Result==null)throw new Exception("fixture failed before first draw");var owned=Surface.ForChild(new IntPtr(long.Parse(pipe.Result)),child.Id);
            using(var panel=new Studio(true,true,true)){panel.Shown+=(s,e)=>panel.AttachCanvas(owned);Application.Run(panel);}
        }finally{if(!child.HasExited){child.Kill();child.WaitForExit(1500);}}}
    }
}
