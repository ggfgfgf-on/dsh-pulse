using System;
using System.Collections.Generic;
using System.Drawing;
using System.Diagnostics;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

// Compiled only by --story-check. The actor has no permission or code path
// to enumerate windows. Ground truth goes to the lab, never to the selector.
sealed class FlashBoard:Form {
    static readonly Color[] palette={Color.FromArgb(38,60,82),Color.FromArgb(51,211,176),
        Color.FromArgb(255,183,65),Color.FromArgb(242,100,118),Color.FromArgb(116,159,255),Color.FromArgb(173,180,184)};
    readonly int[] values=new int[7];
    readonly Font heading=new Font("Microsoft YaHei UI",18,FontStyle.Bold,GraphicsUnit.Pixel);
    readonly Font body=new Font("Microsoft YaHei UI",14,FontStyle.Regular,GraphicsUnit.Pixel);
    protected override bool ShowWithoutActivation {get{return true;}}
    public FlashBoard(){
        Text="Pulse Fixture";ClientSize=new Size(480,270);FormBorderStyle=FormBorderStyle.None;
        StartPosition=FormStartPosition.Manual;Location=new Point(8,8);ShowInTaskbar=false;DoubleBuffered=true;
        Shown+=(s,e)=>{var p=Process.GetCurrentProcess();
            StoryCheck.Out(new{kind="actor",birth=p.StartTime.ToUniversalTime().Ticks.ToString(),handle=Handle.ToInt64().ToString()});
            Task.Run((Action)ReadCommands);};
    }
    protected override void OnPaint(PaintEventArgs e){
        var g=e.Graphics;g.Clear(Color.FromArgb(15,30,46));
        g.DrawString("遥测面板    /    短时信号",heading,Brushes.White,18,15);
        for(int i=0;i<7;i++){
            var p=StoryCheck.Location(i);
            if(i<6){
                using(var b=new SolidBrush(Color.FromArgb(25,45,65)))g.FillRectangle(b,p.X-32,p.Y-32,140,64);
                g.DrawString("A"+(i+1),heading,Brushes.White,p.X+25,p.Y-20);
                g.DrawString(values[i]==0?"待机":"信号 "+values[i],body,Brushes.LightSteelBlue,p.X+25,p.Y+4);
            }else g.DrawString("背景状态",body,Brushes.LightSteelBlue,p.X+26,p.Y-9);
            using(var b=new SolidBrush(palette[values[i]]))g.FillRectangle(b,p.X-16,p.Y-14,32,28);
        }
    }
    void ReadCommands(){
        try{string line;while((line=Console.ReadLine())!=null){
            var args=line.Split(' ');int seed=int.Parse(args[0]);
            double origin=double.Parse(args[1],CultureInfo.InvariantCulture);
            var r=new Random(seed);var events=new SortedDictionary<int,List<Action>>();
            var actual=new List<object>();
            Action<int,Action> schedule=(t,a)=>{if(!events.ContainsKey(t))events[t]=new List<Action>();events[t].Add(a);};
            foreach(int at in new[]{380+r.Next(245),1220+r.Next(245)}){
                int[] spans={16,32,48,64,96,128,48};
                for(int j=5;j>0;j--){int swap=r.Next(j+1),tmp=spans[j];spans[j]=spans[swap];spans[swap]=tmp;}
                for(int i=0;i<7;i++){
                    int slot=i,duration=spans[i],code=i==6?5:1+r.Next(4),t=at+r.Next(-25,26);
                    double began=0;
                    schedule(t,()=>{values[slot]=code;Refresh();began=StoryClip.Now();});
                    schedule(t+duration,()=>{values[slot]=0;Refresh();actual.Add(new{slot,code,duration,began,ended=StoryClip.Now()});});
                }
            }
            using(var wake=new AutoResetEvent(false)){
                var alarm=new PreviewAlarm(()=>wake.Set());
                try{foreach(var pair in events){
                    var left=origin+pair.Key-StoryClip.Now();
                    if(left>0){if(!alarm.Arm(left))throw new Exception("alarm");wake.WaitOne(900);}
                    Invoke((Action)(()=>{foreach(var update in pair.Value)update();}));
                }}finally{alarm.Shutdown();}
            }
            StoryCheck.Out(new{kind="truth",seed,actual});
        }}finally{if(IsHandleCreated)BeginInvoke((Action)Close);}
    }
}

sealed partial class Studio {
    public void AttachTest(Surface owned){sources.Items.Add(owned);sources.SelectedIndex=0;Bind();}
    public void CheckSwitch(){
        var probe=new System.Windows.Forms.Timer{Interval=70};int steps=0;
        probe.Tick+=(s,e)=>{
            if(story==null || board==null || ++steps<6)return;
            probe.Stop();probe.Dispose();
            using(var shot=new Bitmap(Width,Height)){
                DrawToBitmap(shot,new Rectangle(0,0,Width,Height));
                var retained=board;var old=id;sources.SelectedIndex=-1;
                var cleared=retained.cells.All(c=>c.image==null) && retained.sheet.All(v=>v==0);
                StoryCheck.Out(new{kind="fixture-switch",cleared,detached=win==null && board==null && id>old,screen=Pixels.Jpeg(shot)});
            }
        };probe.Start();
    }
    partial void TracePreview(int[] grid,double acquired){StoryCheck.Trace("ordinary",grid,acquired,StoryClip.Now());}
}
sealed partial class StoryClip {
    partial void StorySample(Shot s){StoryCheck.Trace("history",s.grid,origin+s.at,origin+s.ready);}
}
class StoryCheck {
    public static Point Location(int i){return i==6?new Point(42,243):new Point(42+160*(i%3),88+82*(i/3));}
    public static void Out(object value){Console.WriteLine(new JavaScriptSerializer().Serialize(value));}
    public static void Trace(string kind,int[] pixels,double acquired,double completed){
        var colors=new int[7];for(int i=0;i<7;i++){var p=Location(i);colors[i]=pixels[(p.Y*36/270)*64+(p.X*64/480)]&0xffffff;}
        using(var p=Process.GetCurrentProcess())Out(new{kind,acquired,completed,colors,cpu=p.TotalProcessorTime.TotalMilliseconds,peak=p.PeakWorkingSet64});
    }
    [STAThread] public static void Main(string[] args){
        Console.InputEncoding=new UTF8Encoding(false);Console.OutputEncoding=new UTF8Encoding(false);
        Surface.SetProcessDPIAware();Application.EnableVisualStyles();
        var timeout=new System.Windows.Forms.Timer{Interval=135000};timeout.Tick+=(s,e)=>Application.Exit();timeout.Start();
        if(args[0]=="scene"){using(var actor=new FlashBoard())Application.Run(actor);return;}
        string[] parts=args[0].Split('|');int pid=int.Parse(parts[0]);
        using(var actor=Process.GetProcessById(pid)){
            if(actor.MainModule.FileName!=Application.ExecutablePath || actor.StartTime.ToUniversalTime().Ticks.ToString()!=parts[1])throw new Exception("fixture process mismatch");
            var target=Surface.ForChild(new IntPtr(long.Parse(parts[2])),pid);
            using(var form=new Studio(true,true,true)){form.Shown+=(s,e)=>form.AttachTest(target);if(parts.Length==4)form.CheckSwitch();Application.Run(form);}
        }
    }
}
