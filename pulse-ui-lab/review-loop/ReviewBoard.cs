using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

sealed partial class Surface {
    public static Surface LocalBoard(ReviewBoard board){
        return new Surface(board.Handle,Process.GetCurrentProcess().Id,board.Text);
    }
}

// Simultaneous copies share a monotonic clock, never an actuator or a pending response.
sealed class Lane {
    public int x0,speed,delay,ramp,token,calls;
    public string condition,action,report,requestKey,replyKey;
    public double sent=-1,ready=-1;
    public Lane Copy(){return (Lane)MemberwiseClone();}
    public bool Refusal {get{return condition=="refused" || condition=="silent";}}
    public double Start {get{return sent<0 || Refusal?-1:sent+delay;}}
    public void Submit(double at){
        if(++calls>1 || action=="coast")throw new Exception("unexpected call");
        sent=at;
    }
    public void Pump(double at){
        if(sent<0 || ready>=0 || condition=="missing" || condition=="silent" || condition=="lateMissing")return;
        if(at<(Refusal?sent+17:Start+8))return;
        report=Refusal?"refused":"applied";ready=at;replyKey=requestKey;
    }
    // This fixture uses a finite acceleration interval, not the exponential
    // response in the old training environment.
    public double At(double t){
        double distance=t;
        if(Start>=0 && t>Start){
            double dt=t-Start;double u=Math.Min(dt/ramp,1);
            double changed=ramp*(u*u*u-.5*u*u*u*u)+Math.Max(0,dt-ramp);
            distance-=(action=="reverse"?2:1)*changed;
        }
        return x0+speed*distance/1000;
    }
}

sealed partial class ReviewBoard:Form {
    const int Stride=84;
    readonly Button[] buttons=new Button[4];
    readonly JavaScriptSerializer encoder=new JavaScriptSerializer{MaxJsonLength=8000000};
    readonly Stopwatch clock=new Stopwatch();
    Lane[] lanes;Surface surface;int mark,layout,stale;double frameTime;
    readonly List<double> grabMs=new List<double>();
    bool firing;
    protected override bool ShowWithoutActivation {get{return true;}}
    public ReviewBoard(){
        Text="Pulse review lanes";ShowInTaskbar=false;DoubleBuffered=true;
        FormBorderStyle=FormBorderStyle.None;AutoScaleMode=AutoScaleMode.None;
        ClientSize=new Size(352,380);StartPosition=FormStartPosition.Manual;Location=new Point(10,10);
        for(int i=0;i<4;i++){
            int j=i;var b=buttons[j]=new Button{Text="Lane "+(j+1),TabStop=false};
            b.SetBounds(6+86*i,341,82,32);b.Click+=(s,e)=>{if(firing)lanes[j].Submit(clock.Elapsed.TotalMilliseconds);};Controls.Add(b);
        }
    }
    protected override void OnPaint(PaintEventArgs e){
        var g=e.Graphics;g.Clear(Color.FromArgb(20,32,52));if(lanes==null)return;
        for(int j=0;j<4;j++){
            Lane lane=lanes[j];int top=j*Stride,y=top+(layout==1?42:49);
            int x=(int)Math.Round(lane.At(frameTime));
            for(int i=0;i<16;i++)g.FillRectangle(((lane.token>>i)&1)==1?Brushes.Orange:Brushes.Gray,8+i*9,top+5,6,7);
            g.FillRectangle(Brushes.White,170,top+5,6,7);
            for(int i=0;i<15;i++)g.FillRectangle(((mark>>i)&1)==1?Brushes.White:Brushes.DimGray,184+i*10,top+5,6,7);
            g.FillRectangle(Brushes.DarkSlateGray,6,top+74,340,2);
            using(var ink=new SolidBrush(Color.FromArgb(25+layout*14,208,173+layout*20)))g.FillRectangle(ink,x-13,y-13,26,26);
            g.FillRectangle(Brushes.MidnightBlue,x-9,y-9,18,18);
            g.FillEllipse(Brushes.Gold,x-6,y-6,12,12);g.FillRectangle(Brushes.MidnightBlue,x-1,y-6,3,7);
        }
    }
    string Grab(double t){
        var watch=Stopwatch.StartNew();frameTime=t;mark++;Refresh();
        for(int attempt=0;attempt<12;attempt++){
            using(var pic=surface.Grab())using(var buf=new MemoryStream()){
                if(pic.Width!=352 || pic.Height!=380)throw new Exception("viewport changed");
                int seq=0;for(int i=0;i<15;i++)if(pic.GetPixel(186+10*i,8).R>200)seq|=1<<i;
                if(pic.GetPixel(172,8).R<200 || seq!=mark){stale++;Refresh();continue;}
                pic.Save(buf,ImageFormat.Png);grabMs.Add(watch.Elapsed.TotalMilliseconds);
                return Convert.ToBase64String(buf.ToArray());
            }
        }
        throw new Exception("stale paint");
    }
    void Dispatch(int index){
        firing=true;try{buttons[index].PerformClick();}finally{firing=false;}
        if(lanes[index].calls!=1)throw new Exception("callback missing");
    }
    void Advance(double target){
        for(;;){
            double t=clock.Elapsed.TotalMilliseconds;
            for(int j=0;j<4;j++){
                var lane=lanes[j];
                if(t>=100 && lane.action=="wait100" && lane.calls==0)Dispatch(j);
                lane.Pump(t);
            }
            if(t>=target)return;
            if(target-t>2)Thread.Sleep(1);else Thread.SpinWait(160);
        }
    }
    object Measure(string name,int i,int seed){
        layout=name=="second"?2:1;
        string condition=new[]{"ok","missing","refused","silent","late","lateMissing"}[i%6];
        var rng=new Random(seed);var prototype=new Lane{condition=condition,x0=rng.Next(122,231),
            speed=(rng.Next(88,206))*(rng.Next(2)==1?1:-1),token=rng.Next(1,65536),
            delay=condition.StartsWith("late")?rng.Next(129,185):rng.Next(12,46),
            ramp=layout==1?rng.Next(42,80):rng.Next(58,96)};
        var order=new[]{"coast","brake","wait100","reverse"}.OrderBy(k=>rng.Next()).ToArray();
        lanes=order.Select((a,n)=>{
            var c=prototype.Copy();c.action=a;c.requestKey=name+":"+i+":"+c.token+":"+n;return c;
        }).ToArray();
        var prefix=new List<object>();
        int[] offsets=layout==1?new[]{-200,-175,-150,-125,-100,-75,-50,-25,0}:new[]{-200,-166,-129,-110,-83,-62,-42,-20,0};
        foreach(int t in offsets){string png=Grab(t);prefix.Add(new{t=t+200,mark,png});}
        var frames=new List<object>();clock.Restart();
        for(int j=0;j<4;j++)if(order[j]=="brake" || order[j]=="reverse")Dispatch(j);
        // Keep the first extra capture after +200. Reserve measured paint and transport time.
        int[] schedule=layout==1?new[]{170,201,222,270,400}:new[]{166,200,224,272,400};
        foreach(int goal in schedule){
            Advance(goal);double at=clock.Elapsed.TotalMilliseconds;string png=Grab(at);double ready=clock.Elapsed.TotalMilliseconds;
            frames.Add(new{goal,at,ready,mark,png,positions=lanes.Select(l=>l.At(at)).ToArray()});
        }
        Advance(413);clock.Stop();
        var signals=lanes.Select(l=>new{l.sent,l.calls,l.action,l.ready,l.report,l.requestKey,l.replyKey,effect=l.Start}).ToArray();
        return new{seed,layout,prefix,frames,signals,oracle=new{prototype.condition,prototype.token,prototype.x0,prototype.speed,prototype.delay,prototype.ramp},
            seedX=(int)Math.Round(prototype.At(-200)),seedY=layout==1?42:49};
    }
    void Run(string split,int seed,int count){
        surface=Surface.LocalBoard(this);var work=Stopwatch.StartNew();
        for(int i=0;i<count;i++){
            Console.WriteLine(encoder.Serialize(Measure(split,i,seed+i*61)));Application.DoEvents();
        }
        using(var p=Process.GetCurrentProcess())Console.WriteLine(encoder.Serialize(new{count,stale,elapsed=work.Elapsed.TotalMilliseconds,
            cpu=p.TotalProcessorTime.TotalMilliseconds,peak=p.PeakWorkingSet64,costs=grabMs}));
    }
    [STAThread] static void Main(string[] args){
        CultureInfo.DefaultThreadCurrentCulture=CultureInfo.InvariantCulture;
        Surface.SetProcessDPIAware();Application.EnableVisualStyles();
        using(var f=new ReviewBoard()){
            f.Shown+=(s,e)=>f.BeginInvoke((Action)delegate{
                try{f.Run(args[0],int.Parse(args[1]),int.Parse(args[2]));}
                catch(Exception ex){Console.Error.WriteLine(ex);Environment.ExitCode=1;}
                finally{f.Close();}
            });Application.Run(f);
        }
    }
}
