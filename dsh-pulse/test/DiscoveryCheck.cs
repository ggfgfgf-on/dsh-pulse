using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using System.Web.Script.Serialization;

// Test build only. Bind a freshly launched child before exposing any observations.
sealed partial class Studio {
    protected override bool ShowWithoutActivation { get {return true;} }
    public void AttachTimed(Surface owned,Process child,int span){
        Hide();sources.Items.Add(owned);sources.SelectedIndex=0;Bind();
        child.StandardInput.WriteLine("start");child.StandardInput.Flush();
        var first=child.StandardOutput.ReadLineAsync();
        if(!first.Wait(3000))throw new Exception("No QPC origin");
        double origin=double.Parse(first.Result,CultureInfo.InvariantCulture);
        var marker=child.StandardOutput.ReadLineAsync();if(!marker.Wait(2500))throw new Exception("No reference cell");
        Send(new{kind="origin",origin,reference=int.Parse(marker.Result)});
        var stopTimer=new System.Windows.Forms.Timer{Interval=span+45};
        stopTimer.Tick+=(s,e)=>{stopTimer.Stop();stopTimer.Dispose();Close();};stopTimer.Start();
    }
}

class DiscoveryCheck : Form {
    protected override bool ShowWithoutActivation { get {return true;} }
    static double Now(){return Stopwatch.GetTimestamp()*1000.0/Stopwatch.Frequency;}
    readonly List<double[]> cues=new List<double[]>();
    readonly List<double[]> marks=new List<double[]>();
    readonly int seed,span,style,firstCell,replacement,barRow,deco;readonly bool shift;
    readonly List<int> targets=new List<int>();int target;
    readonly double initial,decorPeriod;double time;
    double phase;bool lit;
    DiscoveryCheck(int seed,bool shift,int span){
        this.seed=seed;this.shift=shift;this.span=span;
        ClientSize=new Size(512,288);Text="Pulse Fixture";ShowInTaskbar=false;DoubleBuffered=true;
        StartPosition=FormStartPosition.Manual;Location=new Point(4,4);FormBorderStyle=FormBorderStyle.FixedToolWindow;
        var rng=new Random(seed);style=seed%4;
        barRow=style==1?3:0;
        int[] outer=barRow==0?new[]{4,7,8,11,12,13,14,15}:new[]{0,1,2,3,4,7,8,11};
        firstCell=outer[rng.Next(outer.Length)];target=firstCell;
        replacement=outer[(Array.IndexOf(outer,firstCell)+4)%outer.Length];
        deco=outer[(Array.IndexOf(outer,firstCell)+2)%outer.Length];
        initial=rng.Next(shift?162:175,shift?223:239);decorPeriod=rng.Next(174,222);
        double period=initial,at=rng.Next(375,429);
        while(at<span-96){
            double width=rng.Next(shift?36:46,shift?62:73);
            cues.Add(new[]{at,at+width});
            targets.Add(style==2 && at>=1250?replacement:firstCell);
            if(style==2 && at>1200)period=shift?164:182;
            if(style==3)period=rng.Next(134,267);
            at+=period;
        }
    }
    protected override void OnPaint(PaintEventArgs e){
        e.Graphics.Clear(Color.FromArgb(25,32,43));
        var brush=shift?Brushes.MediumTurquoise:Brushes.Peru;
        int y=barRow*72+12;
        double p=style==3?(time/decorPeriod+.41)%1:phase;
        int width=(int)(496*p);
            e.Graphics.FillRectangle(style==3?Brushes.SteelBlue:brush,style==1?504-width:8,y,width,48);
        e.Graphics.FillRectangle(lit?Brushes.MediumSeaGreen:Brushes.DarkSlateGray,(target%4)*128+5,(target/4)*72+3,118,66);
        if(shift && style!=3 && ((int)time/127)%4==1)
            e.Graphics.FillRectangle(Brushes.LightSlateGray,(deco%4)*128+12,(deco/4)*72+10,88,45);
    }
    void Present(){
        var json=new JavaScriptSerializer();Refresh();Console.WriteLine(Handle.ToInt64());Console.Out.Flush();
        var begin=Console.In.ReadLineAsync();if(!begin.Wait(8000)||begin.Result!="start"){Close();return;}
        double zero=Now(),next=0;int i=0;double last=cues[0][0]-initial;
        Console.WriteLine(zero.ToString("R",CultureInfo.InvariantCulture));Console.WriteLine(firstCell+1);Console.Out.Flush();
        while(Now()-zero<span+100){
            Application.DoEvents();if(IsDisposed)return;
            double t=Now()-zero;if(t<next){Thread.Sleep(1);continue;}next=t+7;
            while(i<cues.Count && t>=cues[i][0]){last=cues[i][0];i++;}
            double following=i<cues.Count?cues[i][0]:last+190;
            time=t;phase=(t-last)/(following-last);phase-=Math.Floor(phase);
            if(i>0)target=targets[i-1];
            bool old=lit;lit=i>0 && t<cues[i-1][1];Refresh();
            if(old!=lit)marks.Add(new[]{lit?1.0:0.0,Now()-zero,(double)i});
        }
        Console.WriteLine(json.Serialize(new{kind="truth",seed,shift,style,cues,marks,targets}));Console.Out.Flush();Close();
    }
    [STAThread] static void Main(string[] args){
        CultureInfo.DefaultThreadCurrentCulture=CultureInfo.InvariantCulture;
        Console.OutputEncoding=new UTF8Encoding(false);Console.InputEncoding=new UTF8Encoding(false);
        Surface.SetProcessDPIAware();Application.EnableVisualStyles();
        if(args.Length==4 && args[0]=="child"){
            using(var app=new DiscoveryCheck(int.Parse(args[1]),args[2]=="1",int.Parse(args[3]))){
                app.Shown+=(s,e)=>app.BeginInvoke((Action)app.Present);Application.Run(app);
            }return;
        }
        var start=new ProcessStartInfo(Application.ExecutablePath,"child "+string.Join(" ",args)){
            UseShellExecute=false,RedirectStandardOutput=true,RedirectStandardInput=true,CreateNoWindow=true};
        using(var child=Process.Start(start)){try{
            var line=child.StandardOutput.ReadLineAsync();if(!line.Wait(4500))throw new Exception("No benchmark child");
            var owned=Surface.ForChild(new IntPtr(long.Parse(line.Result)),child.Id);
            using(var gui=new Studio(false,true,true)){
                gui.Shown+=(s,e)=>gui.AttachTimed(owned,child,int.Parse(args[2]));Application.Run(gui);
            }
            var truth=child.StandardOutput.ReadLineAsync();if(!truth.Wait(3000)||truth.Result==null)throw new Exception("No presentation record");
            Console.WriteLine(truth.Result);
        }finally{if(!child.HasExited && !child.WaitForExit(1000)){child.Kill();child.WaitForExit(1500);}}}
    }
}
