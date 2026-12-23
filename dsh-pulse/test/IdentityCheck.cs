using System;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Web.Script.Serialization;

// This test binary can bind only the window of its own disposable child.
sealed partial class Studio {
    protected override bool ShowWithoutActivation {get{return true;}}
    public void AttachIdentity(Surface window){
        Hide();sources.Items.Add(window);sources.SelectedIndex=0;Bind();
        var limit=new System.Windows.Forms.Timer{Interval=16000};limit.Tick+=(s,e)=>Close();limit.Start();
    }
}
sealed partial class StoryClip {
    bool notified;
    partial void StorySample(Shot shot){
        if(notified)return;notified=true;
        IdentityCheck.Start(origin);
    }
}
class IdentityCheck:Form {
    static Process target;
    static readonly CultureInfo Inv=CultureInfo.InvariantCulture;
    public static void Start(double start){
        target.StandardInput.WriteLine(start.ToString("R",Inv));target.StandardInput.Flush();
        Task.Run(()=>{string answer=target.StandardOutput.ReadLine();if(answer!=null)Console.WriteLine(answer);});
    }
    protected override bool ShowWithoutActivation{get{return true;}}
    readonly int seed,kind,slot,other,period,phaseOffset;readonly bool shift;
    readonly Bitmap badge,alternative;double phase;bool on,changed,restored;
    const int W=512,H=288;
    Bitmap IconPattern(int variant){
        var tile=new Bitmap(48,36);var r=new Random(seed*31+3);
        for(int y=0;y<6;y++)for(int x=0;x<8;x++){
            int center=r.Next(2)==0?83:172;
            int polarity=r.Next(2)==0?1:-1;
            for(int j=0;j<6;j++)for(int i=0;i<6;i++){
                int stripe=(((i+j)&1)==0?1:-1)*polarity;
                if(variant==1 && (x+2*y)%3==0)stripe=-stripe;
                int value=center+stripe*(shift?46:60);
                tile.SetPixel(6*x+i,6*y+j,Color.FromArgb(value,value,value));
            }
        }return tile;
    }
    IdentityCheck(int seed,int kind,bool shift){
        this.seed=seed;this.kind=kind;this.shift=shift;
        var rng=new Random(seed);slot=4+rng.Next(12);other=4+(slot-4+5)%12;
        period=rng.Next(shift?166:181,shift?221:231);phaseOffset=rng.Next(period);
        ClientSize=new Size(W,H);Text="Pulse Fixture";ShowInTaskbar=false;DoubleBuffered=true;
        StartPosition=FormStartPosition.Manual;Location=new Point(6,6);FormBorderStyle=FormBorderStyle.FixedToolWindow;
        badge=IconPattern(0);alternative=IconPattern(1);
    }
    void RenderTile(Graphics g,int cell,Bitmap icon,bool flicker){
        int x=(cell%4)*128,y=(cell/4)*72;
        g.FillRectangle(flicker?Brushes.Turquoise:Brushes.DarkSlateGray,x+5,y+3,118,66);
        g.DrawImageUnscaled(icon,x+40,y+18);
    }
    protected override void OnPaint(PaintEventArgs e){
        var g=e.Graphics;g.Clear(Color.FromArgb(25,32,43));
        int width=(int)(phase*496);g.FillRectangle(shift?Brushes.MediumTurquoise:Brushes.Peru,shift?504-width:8,12,width,48);
        if(!changed||kind!=4||restored)RenderTile(g,changed&&kind==1?other:slot,changed&&kind==5?alternative:badge,on);
        if(changed&&(kind==2||kind==3))RenderTile(g,other,kind==2?alternative:badge,false);
    }
    void Display(){
        Refresh();Console.WriteLine(Handle.ToInt64());Console.Out.Flush();
        var origin=Task.Run(()=>Console.ReadLine());double t0=StoryClip.Now(),start=0,next=0,trigger=0,again=0;
        while(StoryClip.Now()-t0<16000){
            Application.DoEvents();if(IsDisposed)return;
            if(start==0 && origin.IsCompleted){if(origin.Result==null)break;start=double.Parse(origin.Result,Inv);}
            double t=StoryClip.Now();if(t<next){Thread.Sleep(1);continue;}next=t+7;
            phase=((t-t0+phaseOffset)%period)/period;on=phase<.33;
            if(start>0 && t>=start+1340)changed=true;
            if(start>0 && t>=start+1600)restored=true;
            Refresh();
            if(changed&&trigger==0)trigger=StoryClip.Now()-start;
            if(restored&&again==0){
                again=StoryClip.Now()-start;
                Console.WriteLine(new JavaScriptSerializer().Serialize(new{kind="fixture-truth",seed,style=kind,shift,
                    first=slot+1,last=other+1,trigger,again,period}));Console.Out.Flush();
            }
            if(start>0 && t-start>2400){var quit=Task.Run(()=>Console.ReadLine());while(!quit.IsCompleted&&StoryClip.Now()-t0<15000){Application.DoEvents();Thread.Sleep(8);}break;}
        }
        Close();
    }
    [STAThread] static void Main(string[] args){
        Console.InputEncoding=new UTF8Encoding(false);Console.OutputEncoding=new UTF8Encoding(false);
        Surface.SetProcessDPIAware();Application.EnableVisualStyles();
        if(args.Length==2 && args[0]=="child"){
            var parts=args[1].Split(':');using(var live=new IdentityCheck(int.Parse(parts[0]),int.Parse(parts[1]),parts[2]=="1")){
                live.Shown+=(s,e)=>live.BeginInvoke((Action)live.Display);Application.Run(live);
            }return;
        }
        var info=new ProcessStartInfo(Application.ExecutablePath,"child "+args[0]){UseShellExecute=false,RedirectStandardInput=true,RedirectStandardOutput=true,CreateNoWindow=true};
        using(target=Process.Start(info)){try{
            var line=target.StandardOutput.ReadLineAsync();if(!line.Wait(3000))throw new Exception("fixture did not start");
            var win=Surface.ForChild(new IntPtr(long.Parse(line.Result)),target.Id);
            using(var panel=new Studio(true,true,true)){panel.Shown+=(s,e)=>panel.AttachIdentity(win);Application.Run(panel);}
        }finally{if(!target.HasExited){target.Kill();target.WaitForExit(1500);}}}
    }
}
