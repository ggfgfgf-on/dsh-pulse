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
    public void AttachCanvas(Surface owned){
        info.TextChanged+=(s,e)=>{
            if(info.Text.StartsWith("实时观察")||info.Text.Contains("选区")||info.Text.Contains("DSH 聊天框"))
                Send(new{kind="fixture-hint",text=info.Text,box=follow!=null&&follow.candidate!=null,provisional=follow!=null&&follow.provisional});
        };
        Hide();sources.Items.Add(owned);sources.SelectedIndex=0;Bind();
        var limit=new System.Windows.Forms.Timer{Interval=RasterTrial.duration+9000};limit.Tick+=(s,e)=>Close();limit.Start();
        if(RasterTrial.pick){
            var selector=new System.Windows.Forms.Timer{Interval=70};
            selector.Tick+=(s,e)=>{
                if(last==null)return;selector.Stop();selector.Dispose();var a=PreviewArea();
                pickStart=new Point((int)Math.Round(a.Left+a.Width*64/480),(int)Math.Round(a.Top+a.Height*104/288));
                CompletePick(new Point((int)Math.Round(a.Left+a.Width*(64+RasterTrial.bw)/480),(int)Math.Round(a.Top+a.Height*(104+RasterTrial.bh)/288)));
                Submit("/pulse follow visual");
                if(localSelection==null||!info.Text.Contains("DSH 聊天框"))throw new Exception("local command changed selection");
            };selector.Start();
        }
    }
    partial void FollowBegin(double stamp){RasterTrial.Start(stamp);}
}
class RasterTrial:Form {
    internal static int duration,bw,bh;internal static bool pick;
    static Process child;readonly int seed,kind;readonly bool shift;
    readonly List<object> marks=new List<object>();readonly Bitmap target,distractor;
    int x=64,y=104,w,h,inputs,phase;bool hidden,duplicate,changed;
    protected override bool ShowWithoutActivation{get{return true;}}
    static Bitmap IconFor(int seed){
        var rng=new Random(seed);var icon=new Bitmap(bw,bh);
        using(var g=Graphics.FromImage(icon)){
            g.Clear(Color.FromArgb(19,65,80));
            var colors=new[]{Brushes.DarkCyan,Brushes.CornflowerBlue,Brushes.Coral,Brushes.LightSeaGreen,Brushes.LightGoldenrodYellow};
            for(int j=2;j<bh-5;j+=7)for(int i=2;i<bw-5;i+=7)g.FillRectangle(colors[rng.Next(5)],i,j,6,6);
            g.FillEllipse(Brushes.White,6,6,14,14);g.FillEllipse(Brushes.DarkSlateBlue,9,9,8,8);
            g.FillRectangle(Brushes.Gold,bw-22,bh-19,14,9);
        }return icon;
    }
    RasterTrial(int n,int s,bool altered){
        seed=n;kind=s;shift=altered;w=bw;h=bh;
        ShowInTaskbar=false;StartPosition=FormStartPosition.Manual;Location=new Point(6,6);AutoScaleMode=AutoScaleMode.None;
        FormBorderStyle=FormBorderStyle.FixedToolWindow;ClientSize=new Size(480,288);Text="Pulse Fixture";DoubleBuffered=true;
        target=IconFor(n);distractor=IconFor(n+33);MouseDown+=(a,b)=>inputs++;KeyDown+=(a,b)=>inputs++;
    }
    protected override void OnPaint(PaintEventArgs e){
        var g=e.Graphics;g.Clear(Color.FromArgb(22,33,51));
        g.DrawLine(Pens.SlateGray,12,38,466,38);g.DrawLine(Pens.SlateGray,12,244,466,244);
        if(!hidden)g.DrawImage(changed?distractor:target,x,y,w,h);
        if(duplicate)g.DrawImage(target,376,164,w,h);
        g.FillRectangle(Brushes.SteelBlue,12,252,phase,7);
    }
    async void Run(){
        Refresh();Console.WriteLine(Handle.ToInt64());Console.Out.Flush();
        string line=await Task.Run(()=>Console.ReadLine());if(line==null)return;
        if(kind==8){changed=true;Refresh();}
        double origin=double.Parse(line,CultureInfo.InvariantCulture);double next=0;
        while(!IsDisposed){
            double at=StoryClip.Now()-origin;if(at<next){await Task.Delay(6);continue;}next=at+24;
            double t=duration>9000?at%5000:at;double start=1230+seed%7*18;
            double end=start+(shift?610:465);bool on=t>=start,again=t>=end;
            double p=Math.Min(1,Math.Max(0,(t-410)/4100)),v=(1-Math.Cos(2*Math.PI*p))*.5;
            x=64+(int)Math.Round(v*(shift?176:126));y=104+(int)Math.Round(Math.Sin(2*Math.PI*p)*(shift?23:14));
            int inc=kind==1?(int)Math.Round(v*(shift?18:12)):0;w=bw+inc;h=bh+inc;
            hidden=(kind==2||kind==3||kind==5||kind==6)&&on&&!again||kind==3&&t>=3050&&t<3530;
            changed=kind==8||kind==5&&again;duplicate=kind==4&&on;
            if(kind==6&&again){x=354;y=105;}
            phase=(int)(at/12)%415;Refresh();double presented=StoryClip.Now()-origin;
            marks.Add(new{at=presented,x,y,w,h,hidden,duplicate,changed,swapped=kind==7&&on,far=kind==6&&again});
            if(at>duration+100)break;
        }
        Console.WriteLine(new JavaScriptSerializer{MaxJsonLength=4000000}.Serialize(new{kind="fixture-truth",seed,style=kind,shift,marks,inputs,controls=Controls.Count}));Console.Out.Flush();
        await Task.Delay(450);Close();
    }
    public static void Start(double stamp){
        child.StandardInput.WriteLine(stamp.ToString("R",CultureInfo.InvariantCulture));child.StandardInput.Flush();
        Task.Run(()=>{var answer=child.StandardOutput.ReadLine();if(answer!=null){
            Console.WriteLine(new JavaScriptSerializer().Serialize(new{kind="fixture-audit",uia=Surface.uiaCalls}));
            Console.WriteLine(answer);
        }});
    }
    [STAThread] static void Main(string[] args){
        Console.InputEncoding=new UTF8Encoding(false);Console.OutputEncoding=new UTF8Encoding(false);
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);Surface.SetProcessDPIAware();Application.EnableVisualStyles();
        bool target=args.Length==2&&args[0]=="child";var p=args[target?1:0].Split(':');
        int seed=int.Parse(p[0]);duration=1000*int.Parse(p[3]);pick=p[4]=="1";
        bw=new[]{72,52,62}[seed%3];bh=new[]{64,46,54}[seed%3];
        if(target){
            var cutoff=new System.Threading.Timer(o=>Environment.Exit(3),null,duration+7500,Timeout.Infinite);
            using(var f=new RasterTrial(seed,int.Parse(p[1]),p[2]=="1")){f.Shown+=(s,e)=>f.BeginInvoke((Action)f.Run);Application.Run(f);}
            GC.KeepAlive(cutoff);return;
        }
        var si=new ProcessStartInfo(Application.ExecutablePath,"child "+args[0]){UseShellExecute=false,RedirectStandardInput=true,RedirectStandardOutput=true,CreateNoWindow=true};
        using(child=Process.Start(si)){try{
            var pipe=child.StandardOutput.ReadLineAsync();if(!pipe.Wait(3000))throw new Exception("missing child");
            var owned=Surface.ForChild(new IntPtr(long.Parse(pipe.Result)),child.Id);
            using(var panel=new Studio(true,true,true)){panel.Shown+=(s,e)=>panel.AttachCanvas(owned);Application.Run(panel);}
        }finally{if(!child.HasExited){child.Kill();child.WaitForExit(1500);}}}
    }
}
