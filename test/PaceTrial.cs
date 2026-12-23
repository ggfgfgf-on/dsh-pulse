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
        for(int bit=0;bit<14;bit++)if(picture.GetPixel(10+bit*8,9).R>130)serial|=1<<bit;
        Send(new{kind="fixture-paint",acquired,serial});
    }
    partial void FollowBegin(double stamp){
        using(var p=Process.GetCurrentProcess()){cpuBase=p.TotalProcessorTime;firstUsage=p.WorkingSet64;}
        PaceTrial.Start(stamp);
    }
    public static void Audit(){
        using(var p=Process.GetCurrentProcess())Console.WriteLine(new JavaScriptSerializer().Serialize(new{kind="fixture-audit",uia=Surface.uiaCalls,
            panelCpu=(p.TotalProcessorTime-cpuBase).TotalMilliseconds,workingDelta=p.WorkingSet64-firstUsage}));
    }
}
class PaceTrial:Form {
    static Process child;static int duration;
    readonly int seed,kind,side;readonly bool shift;
    protected override bool ShowWithoutActivation{get{return true;}}
    int serial;
    int x=85,y=108,bx=364,by=186,inputs,delay,phase;bool hidden,changed,moving;
    PaceTrial(int n,int k,bool altered){
        seed=n;kind=k;shift=altered;side=(shift?37:44)+n%3;
        ShowInTaskbar=false;StartPosition=FormStartPosition.Manual;Location=new Point(4,4);AutoScaleMode=AutoScaleMode.None;
        FormBorderStyle=FormBorderStyle.FixedToolWindow;ClientSize=new Size(480,288);Text="Pulse Fixture";DoubleBuffered=true;
        MouseDown+=(s,e)=>inputs++;KeyDown+=(s,e)=>inputs++;MoveAt(0);
    }
    void MoveAt(double at){
        double local=at%6000,offset=seed%31+(shift?85:0);
        double v=0;moving=false;hidden=false;changed=false;phase=0;delay=0;
        int scene=duration>12000?((int)(at/6000))%4:kind;
        if(scene==0||scene>3){
            double t=local-1780-offset;
            if(t>=0){phase=1;v=Math.Min(1,(t+36)/1470);moving=t<1434;}
            if(scene==4&&local>=1900&&local<3040)delay=24;
            if(scene==5&&local>=1600)changed=true;
            if(scene==8&&local>=1130&&local<1510)delay=184;
        }else if(scene==1){
            int[] starts={740,2210,3740,5100};
            for(int j=0;j<starts.Length;j++){
                double t=local-starts[j]-offset;if(t<0)break;
                phase=j+1;moving=t<362;
                double step=Math.Min(1,(t+34)/396);v=(j%2==0?step:1-step)*.36;
            }
        }else if(scene==2){
            double t=local-1160-offset;hidden=local>2180+offset&&local<2730+offset;
            if(t>=0){phase=1;v=Math.Min(1,(t+55)/2440);moving=t<2385;}
        }else{
            moving=true;phase=1;v=.5-.5*Math.Cos(Math.PI*2*local/5600);
        }
        if(duration>12000){
            int piece=(int)(at/6000);
            v=piece%4==1?1-v:piece%4==2?1-v:v;
        }
        x=82+(shift?14:0)+(int)Math.Round(v*(shift?238:257));y=96+(shift?24:0);
        bx=364-(shift?20:0)-(int)Math.Round(v*133);by=200+(shift?9:0);
    }
    protected override void OnPaint(PaintEventArgs e){
        if(delay>0)Thread.Sleep(delay);var g=e.Graphics;g.Clear(changed?Color.FromArgb(210,221,229):Color.FromArgb(27,37,52));
        for(int bit=0;bit<14;bit++)g.FillRectangle((serial&(1<<bit))!=0?Brushes.White:Brushes.Black,7+bit*8,6,6,6);
        using(var red=new SolidBrush(Color.FromArgb(222,48,54)))using(var blue=new SolidBrush(Color.FromArgb(38,115,233))){
            if(kind!=6&&!hidden)g.FillEllipse(red,x-side/2,y-side/2,side,side);
            g.FillRectangle(blue,bx-side/2,by-side/2,side,side);
        }
    }
    async void Run(){
        Refresh();Console.WriteLine(Handle.ToInt64());Console.Out.Flush();
        string line=await Task.Run(()=>Console.ReadLine());if(line==null)return;
        double origin=double.Parse(line,CultureInfo.InvariantCulture),next=0;var marks=new List<object>();
        while(!IsDisposed){
            double at=StoryClip.Now()-origin;if(at<next){await Task.Delay(2);continue;}next=at+9;
            MoveAt(at);serial++;Refresh();marks.Add(new{serial,at=StoryClip.Now()-origin,x,y,bx,by,phase,moving,hidden,changed,delay});
            // A slow but responsive producer still pumps pending window capture messages.
            if(kind==4&&delay>0)await Task.Delay(3);
            if(at>duration+160)break;
        }
        Console.WriteLine(new JavaScriptSerializer{MaxJsonLength=4000000}.Serialize(new{kind="fixture-truth",seed,style=kind,shift,marks,side,inputs,controls=Controls.Count}));Console.Out.Flush();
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
        Console.InputEncoding=new UTF8Encoding(false);Console.OutputEncoding=new UTF8Encoding(false);
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);Surface.SetProcessDPIAware();Application.EnableVisualStyles();
        bool target=args.Length==2&&args[0]=="child";var p=args[target?1:0].Split(':');
        int seed=int.Parse(p[0]);duration=1000*int.Parse(p[3]);
        if(target){
            var cutoff=new System.Threading.Timer(o=>Environment.Exit(3),null,85000,Timeout.Infinite);
            using(var f=new PaceTrial(seed,int.Parse(p[1]),p[2]=="1")){f.Shown+=(s,e)=>f.BeginInvoke((Action)f.Run);Application.Run(f);}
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
