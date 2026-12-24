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
        Send(new{kind="origin",origin});
        var stopTimer=new System.Windows.Forms.Timer{Interval=span+45};
        stopTimer.Tick+=(s,e)=>{stopTimer.Stop();stopTimer.Dispose();Close();};stopTimer.Start();
    }
}

class AdvisorCheck : Form {
    protected override bool ShowWithoutActivation { get {return true;} }
    static double Now(){return Stopwatch.GetTimestamp()*1000.0/Stopwatch.Frequency;}
    readonly List<double[]> cues=new List<double[]>();
    readonly List<double[]> marks=new List<double[]>();
    readonly int seed,span;readonly bool shift;
    double phase;bool lit;
    AdvisorCheck(int seed,bool shift,int span){
        this.seed=seed;this.shift=shift;this.span=span;
        ClientSize=new Size(512,288);Text="Pulse Fixture";ShowInTaskbar=false;DoubleBuffered=true;
        StartPosition=FormStartPosition.Manual;Location=new Point(4,4);FormBorderStyle=FormBorderStyle.FixedToolWindow;
        var rng=new Random(seed);int mode=seed%4;
        double period=rng.Next(165,218);double at=rng.Next(351,422);
        while(at<span-96){
            double width=rng.Next(shift?34:46,shift?66:76);
            cues.Add(new[]{at,at+width});
            if(mode==1 && at>900)period=shift?129:143;
            if(mode==2)period=Math.Max(122,period-7);
            if(mode==3)period=rng.Next(shift?119:132,shift?260:244);
            at+=period;
        }
    }
    protected override void OnPaint(PaintEventArgs e){
        e.Graphics.Clear(Color.FromArgb(25,32,43));
        e.Graphics.FillRectangle(Brushes.SteelBlue,8,12,(int)(496*phase),48);
        e.Graphics.FillRectangle(lit?Brushes.MediumSeaGreen:Brushes.DarkSlateGray,130,144,252,70);
    }
    void Present(){
        var json=new JavaScriptSerializer();Refresh();Console.WriteLine(Handle.ToInt64());Console.Out.Flush();
        var begin=Console.In.ReadLineAsync();if(!begin.Wait(8000)||begin.Result!="start"){Close();return;}
        double zero=Now(),next=0;int i=0;double last=cues[0][0]-390;
        Console.WriteLine(zero.ToString("R",CultureInfo.InvariantCulture));Console.Out.Flush();
        while(Now()-zero<span+100){
            Application.DoEvents();if(IsDisposed)return;
            double t=Now()-zero;if(t<next){Thread.Sleep(1);continue;}next=t+7;
            while(i<cues.Count && t>=cues[i][0]){last=cues[i][0];i++;}
            double following=i<cues.Count?cues[i][0]:last+190;
            phase=(t-last)/(following-last);phase-=Math.Floor(phase);
            bool old=lit;lit=i>0 && t<cues[i-1][1];Refresh();
            if(old!=lit)marks.Add(new[]{lit?1.0:0.0,Now()-zero,(double)i});
        }
        Console.WriteLine(json.Serialize(new{kind="truth",seed,shift,cues,marks}));Console.Out.Flush();Close();
    }
    [STAThread] static void Main(string[] args){
        CultureInfo.DefaultThreadCurrentCulture=CultureInfo.InvariantCulture;
        Console.OutputEncoding=new UTF8Encoding(false);Console.InputEncoding=new UTF8Encoding(false);
        Surface.SetProcessDPIAware();Application.EnableVisualStyles();
        if(args.Length==4 && args[0]=="child"){
            using(var app=new AdvisorCheck(int.Parse(args[1]),args[2]=="1",int.Parse(args[3]))){
                app.Shown+=(s,e)=>app.BeginInvoke((Action)app.Present);Application.Run(app);
            }return;
        }
        var start=new ProcessStartInfo(Application.ExecutablePath,"child "+string.Join(" ",args)){
            UseShellExecute=false,RedirectStandardOutput=true,RedirectStandardInput=true,CreateNoWindow=true};
        using(var child=Process.Start(start)){try{
            var line=child.StandardOutput.ReadLineAsync();if(!line.Wait(4500))throw new Exception("No benchmark child");
            var owned=Surface.ForChild(new IntPtr(long.Parse(line.Result)),child.Id);
            using(var gui=new Studio(false,true,true,true)){
                gui.Shown+=(s,e)=>gui.AttachTimed(owned,child,int.Parse(args[2]));Application.Run(gui);
            }
            var truth=child.StandardOutput.ReadLineAsync();if(!truth.Wait(3000)||truth.Result==null)throw new Exception("No presentation record");
            Console.WriteLine(truth.Result);
        }finally{if(!child.HasExited && !child.WaitForExit(1000)){child.Kill();child.WaitForExit(1500);}}}
    }
}
