using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

// Fixture has no window discovery or input injection. No labels in the image.
sealed class MotionScene : Form {
    int x=70,y=112,side=44;int twin=-1;bool visible=true,altered;
    Bitmap symbol;
    protected override bool ShowWithoutActivation {get{return true;}}
    public MotionScene(){
        Text="Pulse Fixture";ClientSize=new Size(480,270);FormBorderStyle=FormBorderStyle.None;
        ShowInTaskbar=false;StartPosition=FormStartPosition.Manual;Location=new Point(5,5);DoubleBuffered=true;
        Shown+=(s,e)=>{
            using(var p=Process.GetCurrentProcess())StateBoard.Out(new{kind="actor",handle=Handle.ToInt64().ToString(),birth=p.StartTime.ToUniversalTime().Ticks.ToString()});
            Task.Run((Action)Listen);
        };
    }
    static Bitmap Mark(int seed){
        var image=new Bitmap(44,44);
        using(var g=Graphics.FromImage(image)){
            g.Clear(Color.FromArgb(17,32,50));g.SmoothingMode=SmoothingMode.AntiAlias;
            using(var brush=new SolidBrush(Color.FromArgb(54+seed%80,208,168+seed%60)))g.FillEllipse(brush,2,2,39,39);
            g.FillEllipse(Brushes.MidnightBlue,7,7,29,29);
            var points=new[]{new Point(25,8),new Point(12,24),new Point(20,24),new Point(17,35),new Point(32,18),new Point(24,18)};
            g.FillPolygon(Brushes.Gold,points);g.FillEllipse(Brushes.White,9,8,6,6);
        }
        return image;
    }
    protected override void OnPaint(PaintEventArgs e){
        var g=e.Graphics;g.Clear(Color.FromArgb(17,32,50));
        using(var pen=new Pen(Color.FromArgb(38,59,83),2)){
            for(int j=24;j<475;j+=32)g.DrawLine(pen,j,218,j,227);
            g.DrawLine(pen,18,222,460,222);g.DrawLine(pen,18,54,460,54);
        }
        if(symbol==null)return;
        if(visible){
            if(altered){g.FillRectangle(Brushes.Tomato,x-side/2,y-side/2,side,side);g.FillRectangle(Brushes.Navy,x-9,y-9,18,18);}
            else g.DrawImage(symbol,x-side/2,y-side/2,side,side);
        }
        if(twin>=0)g.DrawImage(symbol,twin-22,y-22,44,44);
    }
    void Listen(){
        try{string line;while((line=Console.ReadLine())!=null){
            string[] cmd=line.Split(' ');
            if(cmd[0]=="seed"){
                int id=int.Parse(cmd[1]);
                Invoke((Action)delegate{if(symbol!=null)symbol.Dispose();symbol=Mark(id);
                    x=70;y=112;twin=-1;side=44;visible=true;altered=false;Refresh();});
                StateBoard.Out(new{kind="prepared"});continue;
            }
            double origin=double.Parse(cmd[0],CultureInfo.InvariantCulture);string scenario=cmd[1];int seed=int.Parse(cmd[2]);
            var rnd=new Random(seed);int begin=905+rnd.Next(235),period=25+rnd.Next(13),phase=5+rnd.Next(16);
            double speed=106+rnd.Next(45),slope=24+rnd.Next(17);
            var facts=new List<object>();
            var ticks=new SortedSet<int>();
            for(int frame=period+phase;frame<1980;frame+=period)ticks.Add(frame);
            ticks.Add(begin);ticks.Add(begin+264);
            using(var wake=new AutoResetEvent(false)){
                var alarm=new PreviewAlarm(()=>wake.Set());
                try{foreach(int ms in ticks){
                    double wait=origin+ms-StoryClip.Now();if(wait>0){if(!alarm.Arm(wait))throw new Exception();wake.WaitOne(1000);}
                    Invoke((Action)delegate{
                        bool risk=ms>=begin;double elapsed=ms*.001,after=Math.Max(0,ms-begin)*.001;
                        double dt=elapsed,dx=0,dy=0;
                        switch(scenario){
                            case "diagonal":dy=slope*elapsed;break;
                            case "pause":dt-=Math.Min(after,.36);break;
                            case "reverse":dt-=2*after;break;
                            case "accelerate":dx=elapsed*(elapsed-1)*42;break;
                            case "corner":dt-=after;dy=after*(65+seed%13);break;
                            case "occlusion":visible=!risk || ms>=begin+264;break;
                            case "twin":twin=(risk && ms<begin+264)?405:-1;break;
                            case "drift":break;
                            default:throw new ArgumentException();
                        }
                        x=70+(int)Math.Round(dt*speed+dx);y=112+(int)Math.Round(dy);
                        Refresh();facts.Add(new{at=StoryClip.Now()-origin,x,y,risk,visible,twin});
                    });
                }}finally{alarm.Shutdown();}
            }
            StateBoard.Out(new{kind="truth",scenario,seed,facts});
        }}finally{if(IsHandleCreated)BeginInvoke((Action)Close);}
    }
}

sealed partial class Studio {
    public void AttachTest(Surface owned){sources.Items.Add(owned);sources.SelectedIndex=0;Bind();}
    partial void TracePreview(int[] grid,double acquired){}
}
class StateBoard {
    public static void Out(object msg){Console.WriteLine(new JavaScriptSerializer().Serialize(msg));}
    [STAThread] public static void Main(string[] args){
        Console.InputEncoding=new UTF8Encoding(false);Console.OutputEncoding=new UTF8Encoding(false);
        Surface.SetProcessDPIAware();Application.EnableVisualStyles();
        var timeout=new System.Windows.Forms.Timer{Interval=320000};timeout.Tick+=(s,e)=>Application.Exit();timeout.Start();
        if(args[0]=="scene"){using(var f=new MotionScene())Application.Run(f);return;}
        var parts=args[0].Split('|');int pid=int.Parse(parts[0]);
        using(var a=Process.GetProcessById(pid)){
            if(a.MainModule.FileName!=Application.ExecutablePath || a.StartTime.ToUniversalTime().Ticks.ToString()!=parts[1])throw new Exception("fixture");
            var target=Surface.ForChild(new IntPtr(long.Parse(parts[2])),pid);
            using(var f=new Studio(true,true,true)){f.Shown+=(s,e)=>f.AttachTest(target);Application.Run(f);}
        }
    }
}
