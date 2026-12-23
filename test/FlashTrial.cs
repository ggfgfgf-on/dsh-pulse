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
    static long startCpu;
    static int opened;
    partial void BeforeFlashOpen(){
        if(FlashTrial.interrupt){Send(new{kind="fixture-preparing"});Thread.Sleep(320);}
    }
    partial void FlashOpened(){Interlocked.Increment(ref opened);Send(new{kind="fixture-opened"});}
    partial void FlashDrained(){
        Send(new{kind="fixture-drained",opened,holding=holdPreview,reading=samplingLabels,users=Surface.uiaCalls});
        if(FlashTrial.interrupt){
            var finish=new System.Windows.Forms.Timer{Interval=100};
            finish.Tick+=(s,e)=>{finish.Stop();finish.Dispose();Close();};finish.Start();
        }
    }
    public void AttachFlash(Surface owned){
        info.TextChanged+=(s,e)=>{if(info.Text.StartsWith("短闪观察"))Send(new{kind="fixture-hint",text=info.Text});};
        Hide();sources.Items.Add(owned);sources.SelectedIndex=0;Bind();
        var stop=new System.Windows.Forms.Timer{Interval=FlashTrial.budget};stop.Tick+=(s,e)=>Close();stop.Start();
    }
    partial void FlashFailure(Exception e){Send(new{kind="fixture-error",type=e.GetType().Name,code=e.HResult,text=e.Message,where=e.StackTrace});}
    partial void InspectFlash(byte[] pixels,int width,int height,double at,string state){
        int serial=0;for(int k=0;k<14;k++)if(pixels[(9*width+10+k*8)*4+2]>145)serial|=1<<k;
        Send(new{kind="fixture-sample",at,serial,state,width,height});
    }
    partial void FlashStarted(double origin){
        using(var p=Process.GetCurrentProcess())startCpu=p.TotalProcessorTime.Ticks;
        FlashTrial.Start(origin);
    }
    public static void Audit(){
        using(var p=Process.GetCurrentProcess())Console.WriteLine(new JavaScriptSerializer().Serialize(new{kind="fixture-audit",uia=Surface.uiaCalls,
            cpu=(p.TotalProcessorTime.Ticks-startCpu)/10000.0,working=p.WorkingSet64,allocated=p.PrivateMemorySize64,handles=p.HandleCount,gc=GC.CollectionCount(2)}));
    }
}
class FlashTrial:Form {
    static Process child;internal static int budget;static int seconds,rounds;
    internal static bool interrupt;
    internal static bool sameFrame;
    readonly int seed,variant;int serial,x,y,side,inputs,display;
    [System.Runtime.InteropServices.DllImport("gdi32.dll")]static extern bool GdiFlush();
    protected override bool ShowWithoutActivation{get{return true;}}
    FlashTrial(int n,int k){
        seed=n;variant=k;ShowInTaskbar=false;StartPosition=FormStartPosition.Manual;Location=new Point(16,16);AutoScaleMode=AutoScaleMode.None;
        FormBorderStyle=FormBorderStyle.None;ClientSize=new Size(480,288);Text="Pulse Fixture";DoubleBuffered=true;
        MouseDown+=(s,e)=>inputs++;KeyDown+=(s,e)=>inputs++;display=k==4?1:0;side=42;x=95;y=120;
    }
    protected override void OnPaint(PaintEventArgs e){
        var g=e.Graphics;g.Clear(Color.FromArgb(27,37,52));
        for(int k=0;k<14;k++)g.FillRectangle((serial&(1<<k))!=0?Brushes.White:Brushes.Black,7+k*8,6,6,6);
        using(var red=new SolidBrush(Color.FromArgb(222,48,54)))using(var blue=new SolidBrush(Color.FromArgb(38,115,233))){
            if(display==1||display==2)g.FillEllipse(red,x,y,side,side);
            if(display==2)g.FillEllipse(red,variant==11?242:372,176,side,side);
            if(display==3)g.FillRectangle(red,x,y,side,side);
            if(display==5)g.FillEllipse(blue,x,y,side,side);
            g.FillRectangle(blue,380,75,34,34);
        }
    }
    double ShowMark(int mode,int px,int py,int size){
        return (double)Invoke(new Func<double>(()=>{
            display=mode;x=px;y=py;side=size;serial++;Refresh();GdiFlush();return StoryClip.Now();
        }));
    }
    void Present(int pass,double origin){
        var random=new Random(seed+pass*191);var truth=new List<object>();var schedule=new List<int>();
        int[] durations={8,16,33,50,100};int repetitions=seconds>12?24:5;
        for(int i=0;i<repetitions;i++)schedule.AddRange(durations);
        for(int j=schedule.Count-1;j>0;j--){int i=random.Next(j+1),a=schedule[i];schedule[i]=schedule[j];schedule[j]=a;}
        using(var signal=new AutoResetEvent(false)){
            var alarm=new PreviewAlarm(()=>signal.Set());
            try{
                Action<double> until=deadline=>{double left=deadline-StoryClip.Now();if(left>0){if(!alarm.Arm(left)||!signal.WaitOne((int)Math.Ceiling(left)+250))throw new TimeoutException();}};
                int initial=serial;double period=seconds>12?486:330;
                if(variant==4){until(origin+500);ShowMark(0,80,120,40);}
                if(variant==5){until(origin+1250);Invoke(new Action(()=>Text="Pulse Fixture changed"));}
                if(variant!=2&&variant!=5){
                    for(int i=0;i<schedule.Count;i++){
                        int px=random.Next(45,265),py=random.Next(48,208),size=random.Next(33,54);
                        double due=origin+540+i*period+random.Next(5,70);int span=schedule[i];
                        until(due);int kind=variant==3?new[]{2,3,5}[i%3]:1;
                        if(variant==8){px=374;py=75;}
                        if(variant==9){px=322;py=88;size=38;}
                        if(variant==10)kind=2;
                        if(variant==11){px=120;py=42;kind=2;}
                        double on=ShowMark(kind,px,py,size);int shown=serial;until(on+span);double off=ShowMark(0,px,py,size);
                        truth.Add(new{serial=shown,kind,span,start=on-origin,end=off-origin});
                        if((variant==0||variant==7)&&i%3==1){
                            until(off+49);double other=ShowMark(i%2==1?3:5,px,py,size);int marker=serial;until(other+25);double back=ShowMark(0,px,py,size);
                            truth.Add(new{serial=marker,kind=i%2==1?3:5,span=25,start=other-origin,end=back-origin});
                        }
                        if(variant==1)break;
                    }
                }
                until(origin+seconds*1000+100);
                Console.WriteLine(new JavaScriptSerializer{MaxJsonLength=4000000}.Serialize(new{kind="fixture-truth",seed,variant,initial,pass,truth,inputs,controls=0}));Console.Out.Flush();
            }finally{alarm.Shutdown();}
        }
    }
    async void Run(){
        if(Controls.Count!=0)throw new Exception("child controls");Refresh();Console.WriteLine(Handle.ToInt64());Console.Out.Flush();
        for(int i=0;i<rounds;i++){
            string line=await Task.Run(()=>Console.ReadLine());if(line==null)return;
            double origin=double.Parse(line,CultureInfo.InvariantCulture);int pass=i;await Task.Run(()=>Present(pass,origin));
        }
        await Task.Delay(380);Close();
    }
    public static void Start(double stamp){
        child.StandardInput.WriteLine(stamp.ToString("R",CultureInfo.InvariantCulture));child.StandardInput.Flush();
        Task.Run(()=>{var line=child.StandardOutput.ReadLine();if(line!=null){Studio.Audit();Console.WriteLine(line);}});
    }
    [STAThread] static void Main(string[] args){
        Console.InputEncoding=new UTF8Encoding(false);Console.OutputEncoding=new UTF8Encoding(false);
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);Surface.SetProcessDPIAware();Application.EnableVisualStyles();
        bool target=args.Length==2&&args[0]=="child";var p=args[target?1:0].Split(':');
        sameFrame=p[1]=="7";interrupt=p[1]=="6";int seed=int.Parse(p[0]);seconds=int.Parse(p[2]);rounds=int.Parse(p[3]);budget=(seconds+5)*1000*rounds+14000;
        if(target){
            var cutoff=new System.Threading.Timer(o=>Environment.Exit(3),null,budget,Timeout.Infinite);
            using(var f=new FlashTrial(seed,int.Parse(p[1]))){f.Shown+=(s,e)=>f.BeginInvoke((Action)f.Run);Application.Run(f);}
            GC.KeepAlive(cutoff);return;
        }
        var si=new ProcessStartInfo(Application.ExecutablePath,"child "+args[0]){UseShellExecute=false,RedirectStandardInput=true,RedirectStandardOutput=true,CreateNoWindow=true};
        using(child=Process.Start(si)){try{
            var pipe=child.StandardOutput.ReadLineAsync();if(!pipe.Wait(3000))throw new Exception("missing child");
            var owned=Surface.ForChild(new IntPtr(long.Parse(pipe.Result)),child.Id);
            using(var panel=new Studio(true,true,true)){panel.Shown+=(s,e)=>panel.AttachFlash(owned);Application.Run(panel);}
        }finally{if(!child.HasExited){child.Kill();child.WaitForExit(1500);}}}
    }
}

#if WAKE_CAPTURE
sealed partial class FlashCamera {
    partial void CheckPixels(Windows.Graphics.DirectX.Direct3D11.IDirect3DSurface surface,Rectangle roi,byte[] bytes,double deadline,CancellationToken token){
        if(!FlashTrial.sameFrame)return;
        var watch=Stopwatch.StartNew();
        using(var b=Copy(surface,token)){
            var full=new byte[Width*Height*4];var buffer=new Windows.Storage.Streams.Buffer((uint)full.Length);
            b.CopyToBuffer(buffer);using(var reader=Windows.Storage.Streams.DataReader.FromBuffer(buffer))reader.ReadBytes(full);
            double convert=watch.Elapsed.TotalMilliseconds;
            int mismatches=0;
            for(int y=0;y<roi.Height;y++)for(int x=0;x<roi.Width*4;x++){
                if(bytes[4*y*roi.Width+x]!=full[4*(roi.Y+y)*Width+roi.X*4+x])mismatches++;
            }
            watch.Restart();var other=direct.Copy(surface,roi,deadline,token,false);double sync=watch.Elapsed.TotalMilliseconds;
            if(other==null)throw new InvalidOperationException("incomplete reference");
            int bad=0;for(int j=0;j<other.Length;j++){int y=j/(4*roi.Width),x=j%(4*roi.Width);if(other[j]!=full[(roi.Y+y)*Width*4+4*roi.X+x])bad++;}
            Console.WriteLine(new JavaScriptSerializer().Serialize(new{kind="fixture-pair",count=bytes.Length,mismatches,bad,convert,sync}));
        }
    }
}
#endif
