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

// The test binary can attach only to a freshly created non-activating child.
sealed partial class Studio {
    protected override bool ShowWithoutActivation {get{return true;}}
    public void AttachFollow(Surface target){
        info.TextChanged+=(s,e)=>{
            if(info.Text.StartsWith("实时观察")||info.Text.Contains("跟随和分镜")||info.Text.Contains("已过期"))
                Send(new{kind="fixture-status",text=info.Text,shown=follow!=null&&follow.candidate!=null});
        };
        Hide();sources.Items.Add(target);sources.SelectedIndex=0;Bind();
        var timeout=new System.Windows.Forms.Timer{Interval=14000};timeout.Tick+=(s,e)=>Close();timeout.Start();
    }
    partial void FollowBegin(double stamp){FollowCheck.Start(stamp);}
}
class FollowCheck:Form {
    class Badge:Button {
        internal Bitmap icon;internal bool cover;
        internal Badge(Bitmap b){icon=b;Name="row-item";Text="item";TabStop=false;DoubleBuffered=true;
            AccessibleName="item";SetStyle(ControlStyles.UserPaint,true);}
        protected override void OnPaint(PaintEventArgs e){
            if(cover)e.Graphics.Clear(Color.FromArgb(72,82,98));else e.Graphics.DrawImage(icon,0,0,Width,Height);
        }
    }
    readonly int seed,style;readonly bool shift;static Process child;
    readonly List<object> ticks=new List<object>();readonly Bitmap original,another;
    Badge first,second;int inputs;const int W=480,H=288;
    protected override bool ShowWithoutActivation {get{return true;}}
    int BW {get{return seed>=236300&&seed<240000?new[]{72,48,60}[seed%3]:72;}}
    int BH {get{return seed>=236300&&seed<240000?new[]{64,44,54}[seed%3]:64;}}
    static string header="dsh.records:v1:1:2";
    static Bitmap Tile(int seed){
        var rng=new Random(seed);var image=new Bitmap(72,64);
        using(var g=Graphics.FromImage(image)){
            g.Clear(Color.DarkSlateGray);
            for(int y=2;y<61;y+=8)for(int x=2;x<68;x+=8){
                var tones=new[]{Brushes.Coral,Brushes.CornflowerBlue,Brushes.MediumTurquoise,Brushes.Khaki,Brushes.MidnightBlue};
                g.FillRectangle(tones[rng.Next(tones.Length)],x,y,7,7);
            }
            g.FillEllipse(Brushes.White,9,8,19,19);g.FillEllipse(Brushes.MidnightBlue,14,12,8,8);
            g.FillRectangle(Brushes.Gold,40,35,19,12);
        }return image;
    }
    Badge AddBadge(Bitmap icon,string key,int x,int y){
        var b=new Badge(icon){AccessibleDescription=key,Bounds=new Rectangle(x,y,BW,BH)};
        b.QueryAccessibilityHelp+=(s,e)=>e.HelpString=b.AccessibleDescription;
        b.Click+=(s,e)=>inputs++;Controls.Add(b);return b;
    }
    FollowCheck(int n,int k,bool alter){
        seed=n;style=k;shift=alter;ShowInTaskbar=false;StartPosition=FormStartPosition.Manual;Location=new Point(6,6);
        AutoScaleMode=AutoScaleMode.None;FormBorderStyle=FormBorderStyle.FixedToolWindow;ClientSize=new Size(W,H);
        Text="Pulse Fixture";DoubleBuffered=true;BackColor=Color.FromArgb(24,32,46);
        AccessibleDescription=header;QueryAccessibilityHelp+=(s,e)=>e.HelpString=header;
        original=Tile(seed);another=Tile(seed+99);
        first=AddBadge(original,"dsh.record:fixture-a",62,96);second=AddBadge(another,"dsh.record:fixture-b",362,96);
    }
    async void Display(){
        Refresh();Console.WriteLine(Handle.ToInt64());Console.Out.Flush();
        var input=Task.Run(()=>Console.ReadLine());var stream=new JavaScriptSerializer();
        double initial=StoryClip.Now(),stamp=0,transition=0,revealed=0,next=0;bool changed=false,clear=false;
        while(StoryClip.Now()-initial<13500){
            if(IsDisposed)return;
            if(stamp==0&&input.IsCompleted){if(input.Result==null)break;stamp=double.Parse(input.Result,CultureInfo.InvariantCulture);}
            if(stamp==0){await Task.Delay(12);continue;}
            double elapsed=StoryClip.Now()-stamp;if(elapsed<next){await Task.Delay(6);continue;}next=elapsed+20;
            double p=Math.Max(0,Math.Min(1,(elapsed-510)/2940)),q=(1-Math.Cos(p*Math.PI))/2;
            bool trigger=elapsed>=1450+seed%11*13,visible=elapsed>=2040+seed%11*13;
            if(trigger&&!changed){
                changed=true;
                if(style==2)first.cover=true;
                if(style==3)Controls.SetChildIndex(first,1);
                if(style==4)second.icon=original;
                if(style==5){var old=first;first=AddBadge(original,"dsh.record:fixture-a",old.Left,old.Top);first.CreateControl();old.Dispose();}
                if(style==6)first.AccessibleDescription="dsh.record:fixture-c";
                if(style==7)first.Visible=false;
            }
            if(visible&&!clear){clear=true;first.cover=false;}
            int dx=style==5||style==6?0:(int)Math.Round(q*(shift?153:113));
            int dy=style==5||style==6?0:(int)Math.Round((shift?21:16)*Math.Sin(p*Math.PI*2));
            int extra=style==1?(int)Math.Round((shift?18:11)*Math.Sin(p*Math.PI)):0;
            first.Bounds=new Rectangle(62+dx,96+dy,BW+extra,BH+extra);
            if(style==3&&trigger)second.Top=184;
            first.Invalidate();second.Invalidate();Refresh();double at=StoryClip.Now()-stamp;
            if(trigger&&transition==0)transition=at;if(visible&&revealed==0)revealed=at;
            ticks.Add(new{at,first.Left,first.Top,first.Width,first.Height,hidden=first.cover||!first.Visible});
            if(elapsed>4110){
                Console.WriteLine(stream.Serialize(new{kind="fixture-truth",seed,style,shift,transition,revealed,inputs,ticks}));Console.Out.Flush();
                await Task.Delay(350);break;
            }
        }Close();
    }
    public static void Start(double origin){
        child.StandardInput.WriteLine(origin.ToString("R",CultureInfo.InvariantCulture));child.StandardInput.Flush();
        Task.Run(()=>{string result=child.StandardOutput.ReadLine();if(result!=null)Console.WriteLine(result);});
    }
    [STAThread] static void Main(string[] args){
        Console.InputEncoding=new UTF8Encoding(false);Console.OutputEncoding=new UTF8Encoding(false);
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);
        Surface.SetProcessDPIAware();Application.EnableVisualStyles();
        if(args.Length==2&&args[0]=="child"){
            var cutoff=new System.Threading.Timer(o=>Environment.Exit(3),null,12000,Timeout.Infinite);
            var p=args[1].Split(':');using(var form=new FollowCheck(int.Parse(p[0]),int.Parse(p[1]),p[2]=="1")){
                form.Shown+=(s,e)=>form.BeginInvoke((Action)form.Display);Application.Run(form); GC.KeepAlive(cutoff);
            }return;
        }
        var config=new ProcessStartInfo(Application.ExecutablePath,"child "+args[0]){UseShellExecute=false,RedirectStandardInput=true,RedirectStandardOutput=true,CreateNoWindow=true};
        using(child=Process.Start(config)){try{
            var line=child.StandardOutput.ReadLineAsync();if(!line.Wait(3000))throw new Exception("No window");
            var win=Surface.ForChild(new IntPtr(long.Parse(line.Result)),child.Id);
            using(var panel=new Studio(true,true,true)){panel.Shown+=(s,e)=>panel.AttachFollow(win);Application.Run(panel);}
        }finally{if(!child.HasExited){child.Kill();child.WaitForExit(1500);}}}
    }
}
