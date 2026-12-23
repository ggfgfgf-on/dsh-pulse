using System;
using System.Diagnostics;
using System.Drawing;
using System.Windows.Forms;
using System.Threading;
using System.Threading.Tasks;
using System.Linq;
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;

// Test build only: the preview target and sound renderer are owned by the lab.
[ComImport,Guid("F294ACFC-3146-4483-A7BF-ADDCA7C260E2"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface Render {void Get(uint n,out IntPtr buf);void Release(uint n,uint flags);}

sealed class LogBoard:Form {
    public static volatile int hz=0;
    int lane=-1,reference=0;
    readonly Font heading=new Font("Microsoft YaHei UI",32,FontStyle.Bold,GraphicsUnit.Pixel);
    readonly Font body=new Font("Microsoft YaHei UI",21,FontStyle.Regular,GraphicsUnit.Pixel);
    readonly Font micro=new Font("Consolas",13,FontStyle.Regular,GraphicsUnit.Pixel);
    readonly Brush panel=new SolidBrush(Color.FromArgb(35,56,79)),accent=new SolidBrush(Color.FromArgb(76,225,186));
    protected override bool ShowWithoutActivation {get{return true;}}
    public LogBoard(){
        Text="Pulse Fixture";ClientSize=new Size(1440,800);FormBorderStyle=FormBorderStyle.None;ShowInTaskbar=false;
        StartPosition=FormStartPosition.Manual;Location=new Point(4,4);DoubleBuffered=true;
        Shown+=(s,e)=>{
            using(var me=Process.GetCurrentProcess())DetailCheck.Out(new{kind="actor",handle=Handle.ToInt64().ToString(),birth=me.StartTime.ToUniversalTime().Ticks.ToString()});
            Task.Run((Action)ReadCommands);
        };
    }
    protected override void OnPaint(PaintEventArgs e){
        var g=e.Graphics;g.Clear(Color.FromArgb(17,32,50));
        g.DrawString("窗口事件记录   /   02",heading,Brushes.White,70,45);
        g.DrawString("批次更新  ·  请核对出现过的编号",body,Brushes.LightSteelBlue,70,102);
        for(int i=0;i<2;i++){
            int y=194+i*262;
            g.FillRectangle(panel,70,y,1300,208);
            g.DrawString(i==0?"北区  /  A":"南区  /  B",heading,Brushes.White,118,y+40);
            g.DrawString(lane==i?"收到新状态":"等待更新",body,lane==i?accent:Brushes.LightSteelBlue,119,y+109);
            if(lane==i){
                g.FillRectangle(accent,758,y+24,546,156);
                g.DrawString("EVENT  /  "+(i==0?"A":"B"),body,Brushes.Black,797,y+42);
                g.TextRenderingHint=System.Drawing.Text.TextRenderingHint.SingleBitPerPixelGridFit;
                g.DrawString("REF : "+reference.ToString("00000000"),micro,Brushes.Black,804,y+93);
                for(int k=0;k<27;k++)g.FillRectangle((reference&(1<<k))==0?Brushes.White:Brushes.Black,808+k*4,y+124,2,4);
            }
        }
        g.DrawString("PULSE     /    本地显示测试",body,Brushes.LightSteelBlue,71,718);
    }
    static void Due(double at){
        using(var wake=new AutoResetEvent(false)){
            var alarm=new PreviewAlarm(()=>wake.Set());
            try{double left=at-StoryClip.Now();if(left>0){if(!alarm.Arm(left))throw new Exception();wake.WaitOne(2100);}}
            finally{alarm.Shutdown();}
        }
    }
    void ReadCommands(){
        try{string line;while((line=Console.ReadLine())!=null){
            var args=line.Split(' ');double origin=double.Parse(args[0],CultureInfo.InvariantCulture);
            var mode=args[1];int seed=int.Parse(args[2]);var random=new Random(seed);
            bool visual=mode!="decoy";
            bool sound=mode=="early" || mode=="aligned" || mode=="audioOnly" || mode=="late" || mode=="decoy" || mode=="silentGrant";
            var entries=new List<object>();var schedule=new SortedDictionary<int,Action>();
            foreach(int slot in new[]{0,1}){
                int index=slot,token=10000000+random.Next(89999999),at=415+random.Next(116)+slot*825;
                int begin=at+(mode=="late"?315:mode=="early"?-100:-16),duration=slot==0?96:144;double shown=0;
                if(visual){
                    schedule.Add(at,()=>{lane=index;reference=token;Refresh();shown=StoryClip.Now()-origin;});
                    schedule.Add(at+duration,()=>{lane=-1;Refresh();entries.Add(new{index,token,shown,end=StoryClip.Now()-origin});});
                }
                if(sound){
                    schedule.Add(begin,()=>{hz=index==0?1000:1500;});
                    schedule.Add(begin+75,()=>{hz=0;});
                }
            }
            foreach(var e in schedule){Due(origin+e.Key);Invoke(e.Value);}
            DetailCheck.Out(new{kind="truth",entries,seed});
        }}finally{hz=0;if(IsHandleCreated)BeginInvoke((Action)Close);}
    }
    public static void RenderTone(){
        Device dev;((Devices)new DeviceEnumerator()).Default(0,1,out dev);Guid id=typeof(Client).GUID;object service;
        dev.Activate(ref id,23,IntPtr.Zero,out service);var client=(Client)service;var wave=Wave.Pcm();
        client.Initialize(0,0x88000000u,400000,0,ref wave,IntPtr.Zero);
        id=typeof(Render).GUID;client.Service(ref id,out service);var player=(Render)service;
        uint total;client.Size(out total);var data=new short[total*2];double phase=0;
        client.Start();var clock=Stopwatch.StartNew();
        while(clock.ElapsedMilliseconds<124000){
            uint padding;client.Padding(out padding);uint n=total-padding;
            if(n>0){IntPtr address;player.Get(n,out address);int frequency=hz;
                for(int i=0;i<n;i++){phase+=2*Math.PI*frequency/48000.0;data[i*2]=data[i*2+1]=(short)(frequency>0?100*Math.Sin(phase):0);}
                Marshal.Copy(data,0,address,(int)n*2);player.Release(n,0);}
            Thread.Sleep(4);
        }
        client.Stop();
    }
}

sealed partial class Studio {
    public void BindTest(Surface owned){sources.Items.Add(owned);sources.SelectedIndex=0;Bind();}
    partial void TracePreview(int[] grid,double acquired){DetailCheck.Timer("preview",acquired);}
}
sealed partial class StoryClip {
    partial void StorySample(Shot shot){DetailCheck.Timer("story",origin+shot.at);}
}
class DetailCheck {
    public static void Out(object item){Console.WriteLine(new JavaScriptSerializer().Serialize(item));}
    public static void Timer(string kind,double at){using(var p=Process.GetCurrentProcess())Out(new{kind,at,cpu=p.TotalProcessorTime.TotalMilliseconds,peak=p.PeakWorkingSet64});}
    [STAThread] public static void Main(string[] args){
        Console.OutputEncoding=new UTF8Encoding(false);Console.InputEncoding=new UTF8Encoding(false);
        Surface.SetProcessDPIAware();Application.EnableVisualStyles();
        var timeout=new System.Windows.Forms.Timer{Interval=126000};timeout.Tick+=(s,e)=>Application.Exit();timeout.Start();
        if(args[0]=="scene"){
            var player=new Thread(LogBoard.RenderTone){IsBackground=true};player.SetApartmentState(ApartmentState.MTA);player.Start();
            using(var form=new LogBoard())Application.Run(form);return;
        }
        string[] parts=args[0].Split('|');int pid=int.Parse(parts[0]);
        using(var target=Process.GetProcessById(pid)){
            if(target.MainModule.FileName!=Application.ExecutablePath || target.StartTime.ToUniversalTime().Ticks.ToString()!=parts[1])throw new Exception("fixture process mismatch");
            var owned=Surface.ForChild(new IntPtr(long.Parse(parts[2])),pid);
            using(var gui=new Studio(true,true,true)){gui.Shown+=(s,e)=>gui.BindTest(owned);Application.Run(gui);}
        }
    }
}
