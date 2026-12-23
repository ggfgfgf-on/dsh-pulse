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
        info.TextChanged+=(s,e)=>{
            if(info.Text.StartsWith("实时观察"))Send(new{kind="fixture-hint",text=info.Text,marks=follow!=null&&follow.marks!=null?follow.marks.Length:0});
        };
        Hide();sources.Items.Add(owned);sources.SelectedIndex=0;Bind();
        var limit=new System.Windows.Forms.Timer{Interval=22000};limit.Tick+=(s,e)=>Close();limit.Start();
    }
    partial void FollowBegin(double stamp){
        using(var p=Process.GetCurrentProcess()){cpuBase=p.TotalProcessorTime;firstUsage=p.WorkingSet64;}
        RateTrial.Start(stamp);
    }
    public static void Audit(){
        using(var p=Process.GetCurrentProcess())Console.WriteLine(new JavaScriptSerializer().Serialize(new{kind="fixture-audit",uia=Surface.uiaCalls,
            panelCpu=(p.TotalProcessorTime-cpuBase).TotalMilliseconds,workingDelta=p.WorkingSet64-firstUsage}));
    }
}
class RateTrial:Form {
    static Process child;static int duration=4000;
    readonly int seed,kind,rad;readonly bool shift;
    int x,y,x2,y2,inputs,pass;bool stall,hidden,duplicate,changed,other;
    readonly Font font=new Font("Microsoft YaHei",29,FontStyle.Bold,GraphicsUnit.Pixel);
    protected override bool ShowWithoutActivation {get{return true;}}
    RateTrial(int n,int k,bool altered){
        seed=n;kind=k;shift=altered;rad=(shift?20:25)+n%4;
        ShowInTaskbar=false;StartPosition=FormStartPosition.Manual;Location=new Point(4,4);AutoScaleMode=AutoScaleMode.None;
        FormBorderStyle=FormBorderStyle.FixedToolWindow;ClientSize=new Size(480,288);Text="Pulse Fixture";DoubleBuffered=true;
        MouseDown+=(a,b)=>inputs++;KeyDown+=(a,b)=>inputs++;MoveAt(0);
    }
    void MoveAt(double at){
        double t=Math.Min(1,Math.Max(0,(at-370)/3180));
        int off=shift?9:0;int travel=(int)Math.Round((282-2*off)*t);
        x=99+off+travel;y=117+off;x2=381-off-travel;y2=(kind==11?y:166-off);
        hidden=(kind==1||kind==16)&&at>=1230+seed%13&&at<1810+off;
        duplicate=kind==2&&at>=1360&&at<2050;
        changed=kind==3&&at>=1490||pass==2&&kind==13;
        other=pass==2&&kind==14;
        if(kind==4||kind==5||kind==6||kind==7||kind==16){x=82+off+(int)(45*t);x2=390-off-(int)(41*t);y=y2=116+off;}
        if(kind>=12&&kind<=14){x=(pass==2?286:99)+off+(int)(30*t);y=144+off;}
    }
    void Circle(Graphics g,int a,int b,bool dark){
        using(var brush=new SolidBrush(Color.FromArgb(232,44,60)))g.FillEllipse(brush,a-rad,b-rad,2*rad,2*rad);
        if(dark)g.FillRectangle(Brushes.Black,a-9,b-9,18,18);
        else g.FillRectangle(Brushes.White,a-9,b-9,18,18);
    }
    protected override void OnPaint(PaintEventArgs e){
        if(kind==18&&stall)System.Threading.Thread.Sleep(165);
        var g=e.Graphics;g.Clear(changed?Color.FromArgb(231,231,231):Color.FromArgb(30,35,45));
        g.DrawLine(Pens.SlateGray,15,36,466,36);g.DrawLine(Pens.SlateGray,15,252,466,252);
        if(kind==8||kind==9){
            g.DrawString("保存",font,Brushes.White,x-34,92);
            if(kind==9)g.DrawString("保存",font,Brushes.White,326,183);
            return;
        }
        if(!hidden)Circle(g,x,y,other);
        if(duplicate)Circle(g,386,227,false);
        if(kind==4||kind==5||kind==6||kind==11||kind==16)Circle(g,x2,y2,true);
        if(kind==4||kind==0||kind==1||kind==3||kind==10){
            int a=kind==4?229:x2,b=kind==4?y:y2;
            using(var brush=new SolidBrush(Color.FromArgb(32,115,239)))g.FillRectangle(brush,a-rad,b-rad,2*rad,2*rad);
        }
        if(kind==0||kind==2||kind==3)using(var brush=new SolidBrush(Color.FromArgb(47,192,95)))g.FillEllipse(brush,224,199,40,40);
    }
    async void Run(){
        Refresh();Console.WriteLine(Handle.ToInt64());Console.Out.Flush();
        for(pass=1;pass<=(kind>=12&&kind<=14?2:1);pass++){
            string line=await Task.Run(()=>Console.ReadLine());if(line==null)return;
            double origin=double.Parse(line,CultureInfo.InvariantCulture),next=0;var marks=new List<object>();
            while(!IsDisposed){
                double at=StoryClip.Now()-origin;if(at<next){await Task.Delay(2);continue;}next=at+9;stall=kind==18&&at>1020&&at<1300;
                MoveAt(at);Refresh();marks.Add(new{at=StoryClip.Now()-origin,x,y,x2,y2,hidden,duplicate,changed,swapped=kind==10&&at>1450});
                if(at>duration+120)break;
            }
            Console.WriteLine(new JavaScriptSerializer{MaxJsonLength=4000000}.Serialize(new{kind="fixture-truth",seed,style=kind,shift,pass,marks,rad,inputs,controls=Controls.Count}));Console.Out.Flush();
        }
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
            var cutoff=new System.Threading.Timer(o=>Environment.Exit(3),null,22500,Timeout.Infinite);
            using(var f=new RateTrial(seed,int.Parse(p[1]),p[2]=="1")){f.Shown+=(s,e)=>f.BeginInvoke((Action)f.Run);Application.Run(f);}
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
