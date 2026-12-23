using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

// Compiled only by --policy-trial. Both the receiver and its repaint log belong to this child.
sealed partial class Surface {
    internal static int testUia;
    partial void CountFollowUia(){Interlocked.Increment(ref testUia);}
}
sealed partial class Studio {
    protected override bool ShowWithoutActivation {get{return true;}}
    long cpuStart;
    internal void AttachReact(Surface child,int variant){
        Hide();sources.Items.Add(child);sources.SelectedIndex=0;Bind();
        var timer=new System.Windows.Forms.Timer{Interval=20000};timer.Tick+=(s,e)=>Close();timer.Start();
        if(variant!=20)return;
        // Drive the actual preview selection path; never synthesize input in the OS.
        int[][] boxes={new[]{150,125,250,303},new[]{500,600,600,778},new[]{775,600,875,778},new[]{360,600,460,778}};
        var picks=new System.Windows.Forms.Timer{Interval=350};int step=0;
        picks.Tick+=(s,e)=>{
            if(last==null||localSelection!=null||!previewAllowed||step>=boxes.Length)return;
            var b=PreviewArea();if(b.Width<=0||b.Height<=0)return;int[] box=boxes[step++];
            Func<int,int,Point> pt=(x,y)=>new Point((int)Math.Round(b.Left+x*b.Width/1000),(int)Math.Round(b.Top+y*b.Height/1000));
            pickStart=pt(box[0],box[1]);CompletePick(pt(box[2],box[3]));
            if(step==boxes.Length)picks.Stop();
        };picks.Start();
    }
    partial void FlashFailure(Exception e){Send(new{kind="test-failure",type=e.GetType().Name,code=e.HResult,message=e.Message});}
    partial void FlashDrained(){Send(new{kind="test-drain",holding=holdPreview,users=Surface.testUia});}
    partial void InspectFlash(byte[] pixels,int w,int h,double acquired,string state){
        bool small=flash!=null&&flash.area!=null;
        Func<int,int,int> value=(x,y)=>{int factor=small?2:1;return pixels[4*((y*h*factor/1000)*w+x*w*factor/1000)+1];};
        int serial=0,seen=0;bool valid=value(470,470)>190&&(small||value(960,960)>190);
        for(int k=0;k<12;k++){bool bit=value(32+k*27,52)>140;valid&=bit!=(value(32+k*27,88)>140);if(bit)serial|=1<<k;}
        for(int k=0;k<6;k++)if(value(378+k*17,355)>140)seen|=1<<k;
        Send(new{kind="test-pixel",serial,seen,valid,w,h,acquired,state});
    }
    partial void InspectLocalNotice(Dictionary<string,object> packet){
        if(!packet.ContainsKey("reaction")||!packet.ContainsKey("testAcquired"))return;
        ContextTrial.Receipt(Convert.ToInt32(packet["reaction"]),Convert.ToDouble(packet["testAcquired"]));
    }
    partial void FlashStarted(double origin){
        using(var p=Process.GetCurrentProcess())cpuStart=p.TotalProcessorTime.Ticks;
        ContextTrial.Begin(origin,line=>{
            using(var p=Process.GetCurrentProcess())Send(new{kind="test-cpu",cpu=(p.TotalProcessorTime.Ticks-cpuStart)/10000.0,
                memory=p.PrivateMemorySize64,handles=p.HandleCount,users=Surface.testUia});
            Console.WriteLine(line);
        });
    }
}

class ContextTrial:Form {
    static Process child;static readonly CultureInfo inv=CultureInfo.InvariantCulture;
    static double Now(){return FlashCamera.Clock();}
    [StructLayout(LayoutKind.Sequential)] struct Header {
        public int size,width,height;public ushort planes,bits;public int compression,imageSize,x,y,used,important;
    }
    [DllImport("gdi32.dll")]static extern IntPtr CreateCompatibleDC(IntPtr h);
    [DllImport("gdi32.dll")]static extern IntPtr CreateDIBSection(IntPtr dc,ref Header header,uint usage,out IntPtr pixels,IntPtr file,uint offset);
    [DllImport("gdi32.dll")]static extern IntPtr SelectObject(IntPtr dc,IntPtr image);
    [DllImport("gdi32.dll")]static extern bool DeleteObject(IntPtr image);
    [DllImport("gdi32.dll")]static extern bool DeleteDC(IntPtr dc);
    [DllImport("gdi32.dll")]static extern bool GdiFlush();
    [DllImport("user32.dll",SetLastError=true)]static extern bool UpdateLayeredWindow(IntPtr h,IntPtr target,ref Point pos,ref Size size,IntPtr dc,ref Point src,int key,IntPtr mix,int mode);
    [DllImport("user32.dll")]static extern bool SetWindowPos(IntPtr h,IntPtr after,int x,int y,int w,int ht,uint flags);
    readonly int w,h,seed,variant;IntPtr dc,dib,old;Graphics g;
    int serial,display,mark,ack,inputs,dx,dy;double origin,on;bool active;
    readonly List<object> paints=new List<object>(),truth=new List<object>(),receipts=new List<object>();
    readonly HashSet<int> accepted=new HashSet<int>();
    readonly SolidBrush background=new SolidBrush(Color.FromArgb(21,30,43));
    readonly SolidBrush normal=new SolidBrush(Color.FromArgb(244,190,65)),alternate=new SolidBrush(Color.FromArgb(80,232,212));
    bool changed;
    [DllImport("gdi32.dll")]static extern bool BitBlt(IntPtr target,int x,int y,int w,int h,IntPtr source,int sx,int sy,uint mode);
    protected override void WndProc(ref Message message){
        if((message.Msg==0x317||message.Msg==0x318)&&dc!=IntPtr.Zero){
            BitBlt(message.WParam,0,0,w,h,dc,0,0,0x00CC0020);return;
        }
        base.WndProc(ref message);
    }
    protected override void OnPaintBackground(PaintEventArgs e){}
    protected override void OnPaint(PaintEventArgs e){}
    protected override CreateParams CreateParams {get{var p=base.CreateParams;p.ExStyle|=0x08080080;return p;}}
    protected override bool ShowWithoutActivation {get{return true;}}
    ContextTrial(int width,int height,int plan,int test){
        w=width;h=height;seed=plan;variant=test;AutoScaleMode=AutoScaleMode.None;
        ShowInTaskbar=false;FormBorderStyle=FormBorderStyle.None;StartPosition=FormStartPosition.Manual;Location=Point.Empty;Text="Pulse Fixture";
        MouseDown+=(s,e)=>inputs++;KeyDown+=(s,e)=>inputs++;
    }
    void Block(int x,int y,Brush brush){
        g.FillRectangle(brush,(x-5)*w/1000,(y-9)*h/1000,Math.Max(6,w/100),Math.Max(6,18*h/1000));
    }
    // Ordinary examples. The independent truth strips are outside the learned regions.
    static readonly byte[][] motifs={
        new byte[]{0,0x38,0x7c,0x76,0x62,0x30,0x18,0},
        new byte[]{0,0x18,0x24,0x42,0x42,0x24,0x18,0},
        new byte[]{0,0x42,0x42,0x5a,0x5a,0x7e,0x24,0}
    };
    void Symbol(int left,int top,int index,int style){
        for(int row=0;row<8;row++)for(int col=0;col<8;col++){
            int bit=style==4?col:7-col;
            if((motifs[index][row]&(1<<bit))==0||style==10&&row>=5)continue;
            int a=(int)Math.Round((left+col*8)*w/640.0),b=(int)Math.Round((top+row*8)*h/360.0);
            int r=(int)Math.Round((left+col*8+8)*w/640.0),d=(int)Math.Round((top+row*8+8)*h/360.0);
            Brush brush=index==0?(style==2?alternate:normal):variant==6?Brushes.LightGray:Brushes.WhiteSmoke;
            g.FillRectangle(brush,a,b,r-a,d-b);
        }
    }
    int drawn=-1;
    void Pattern(){
        int key=display+(changed?32:0);if(drawn==key)return;drawn=key;
        g.FillRectangle(background,0,h*11/100,w,h*22/100);
        g.FillRectangle(background,0,h*56/100,w,h*29/100);
        int nudge=variant==6?2:0;
        if(display!=5&&(display!=7||!changed))Symbol(320+nudge,216,1,1);
        if(display!=6&&(display!=7||!changed)&&variant!=4)Symbol(496,216+nudge,2,1);
        if((display!=0||variant==20)&&!(display==8&&changed))Symbol(96+dx,45+dy,0,display);
        if(display==3)g.FillRectangle(background,126*w/640,45*h/360,Math.Max(1,3*w/640),64*h/360);
        if(display==9)g.FillRectangle(Brushes.Gray,w*45/100,h*14/100,w/5,h/7);
    }
    double Draw(){
        double begin=Now();var size=new Size(w,h);var pos=Point.Empty;var src=Point.Empty;
        for(int k=0;k<12;k++){bool bit=(serial&(1<<k))!=0;Block(32+27*k,52,bit?Brushes.White:Brushes.Black);Block(32+27*k,88,bit?Brushes.Black:Brushes.White);}
        for(int k=0;k<6;k++)Block(378+17*k,355,(ack&(1<<k))!=0?Brushes.White:Brushes.Black);
        Block(470,470,Brushes.White);Block(960,960,Brushes.White);
        Pattern();
        g.FillRectangle(background,0,h*39/100,w*45/100,h/16);
        g.FillRectangle(Brushes.DodgerBlue,(serial*17)%(w*38/100),h*40/100,w/22,h/29);
        g.Flush();GdiFlush();double submit=Now();
        if(!UpdateLayeredWindow(Handle,IntPtr.Zero,ref pos,ref size,dc,ref src,0,IntPtr.Zero,4))throw new Exception("paint failed "+Marshal.GetLastWin32Error());
        double finish=Now();if(origin!=0)paints.Add(new{serial,mark,display,changed,ack,begin=begin-origin,submit=submit-origin,at=finish-origin});
        return finish;
    }
    void Receive(int seq,double captured){
        if(!active)return;
        double at=Now();int current=mark;string result;
        if(display==0)result="gone";
        else if(display!=1)result="rejected";
        else if(captured<on||captured>at+1||at-captured>=120)result="stale";
        else if(!accepted.Add(mark))result="duplicate";
        else{result="marked";ack=seq;serial++;Draw();}
        receipts.Add(new{seq,current,result,received=at-origin,done=Now()-origin});
    }
    async void Listen(){
        for(;;){string line=await Task.Run(()=>Console.ReadLine());if(line==null)return;var values=line.Split(':');
            if(values.Length==2)Receive(int.Parse(values[0],inv),double.Parse(values[1],inv));
        }
    }
    void Schedule(){
        var rng=new Random(seed);var cases=new List<int>();for(int j=0;j<16;j++)cases.Add(j);
        for(int i=cases.Count-1;i>0;i--){int j=rng.Next(i+1),a=cases[j];cases[j]=cases[i];cases[i]=a;}
        using(var signal=new AutoResetEvent(false)){
            var alarm=new PreviewAlarm(()=>signal.Set());double next=origin+150;
            Action<double> wait=due=>{double left=due-Now();if(left>0&&(!alarm.Arm(left)||!signal.WaitOne((int)Math.Ceiling(left)+250)))throw new TimeoutException();};
            Action<double> moveTo=due=>{
                while(next<due-1){
                    wait(next);if(Now()>=due-1)break;
                    Invoke((Action)(()=>{serial++;Draw();}));
                    do{next+=variant==12||seed>=36300&&seed<36400&&next>=origin+2700?24:seed>=36200&&seed<36300?16:12;}while(next<=Now());
                }wait(due);
            };
            try{
                for(int i=0;i<24;i++){
                    bool noise=i%3==2;int code=noise?0:cases[i-i/3],span=noise?66:new[]{16,33,66,100}[code/4];
                    bool shifted=seed>=36200&&seed<36300;
                    int mode=noise?2+(i/3+(shifted?3:0))%8:1;int shift=noise?0:2*(code%4);
                    int prelude=!noise&&variant==10?new[]{7,11,18,38}[code/4]:!noise&&variant==11?new[]{50,62,75,88}[code/4]:0;
                    if(prelude!=0)span=variant==11?66:100;
                    if(!noise&&variant==0&&code%4==1)prelude=code<8?9:22;
                    int px=shift*(i%2==0?1:-1),py=shift*(i%4<2?1:-1);
                    moveTo(origin+495+i*210+rng.Next(10,42));
                    int token=i+1;double preview=0,mutation=0;
                    if(prelude!=0){
                        Invoke((Action)(()=>{changed=false;dx=px;dy=py;mark=token;display=10;serial++;preview=Draw();}));
                        if(prelude>12)moveTo(preview+prelude);else wait(preview+prelude);
                    }
                    Invoke((Action)(()=>{changed=false;dx=px;dy=py;mark=token;display=mode;serial++;on=Draw();}));
                    double start=on;
                    if(mode==7||mode==8){
                        wait(start+(shifted?(mode==7?12:8):(mode==7?7:5)));
                        Invoke((Action)(()=>{changed=true;serial++;mutation=Draw();}));
                    }
                    moveTo(start+span);
                    var end=(double)Invoke((Func<double>)(()=>{display=0;mark=0;serial++;return Draw();}));
                    truth.Add(new{token,mode,span,shift,dx=px,dy=py,start=start-origin,end=end-origin,prelude,
                        partialMs=prelude==0?0:start-preview,changedMs=mutation==0?0:mutation-start});
                }
                moveTo(origin+5810);wait(origin+6160);
            }finally{alarm.Shutdown();}
        }
    }
    async void ShowTrial(){
        dc=CreateCompatibleDC(IntPtr.Zero);var header=new Header{size=40,width=w,height=-h,planes=1,bits=32};IntPtr bytes;
        dib=CreateDIBSection(dc,ref header,0,out bytes,IntPtr.Zero,0);if(dc==IntPtr.Zero||dib==IntPtr.Zero)throw new Exception("DIB");
        old=SelectObject(dc,dib);g=Graphics.FromHdc(dc);g.Clear(background.Color);Draw();
        SetWindowPos(Handle,new IntPtr(1),0,0,w,h,0x13);
        if(ClientSize.Width!=w||ClientSize.Height!=h||Controls.Count!=0)throw new Exception("geometry");
        // A host preview may issue WM_PRINT between binding and WGC startup. Keep the idle surface fully composed.
        var idle=new System.Windows.Forms.Timer{Interval=25};idle.Tick+=(s,e)=>Draw();idle.Start();
        Console.WriteLine(Handle.ToInt64());Console.Out.Flush();
        string request=await Task.Run(()=>Console.ReadLine());if(request==null){Close();return;}
        idle.Stop();idle.Dispose();
        origin=double.Parse(request,inv);active=true;Listen();await Task.Run(()=>Schedule());active=false;
        Console.WriteLine(new JavaScriptSerializer{MaxJsonLength=4000000}.Serialize(new{kind="test-truth",w,h,seed,variant,receipts,paints,truth,inputs,controls=Controls.Count}));Console.Out.Flush();
        await Task.Delay(350);Close();
    }
    protected override void Dispose(bool disposing){
        if(disposing&&dc!=IntPtr.Zero){g.Dispose();background.Dispose();normal.Dispose();alternate.Dispose();SelectObject(dc,old);DeleteObject(dib);DeleteDC(dc);dc=IntPtr.Zero;}
        base.Dispose(disposing);
    }
    internal static void Receipt(int seq,double stamp){
        if(child.HasExited)return;
        child.StandardInput.WriteLine(seq+":"+stamp.ToString("R",inv));child.StandardInput.Flush();
    }
    internal static void Begin(double stamp,Action<string> output){
        child.StandardInput.WriteLine(stamp.ToString("R",inv));child.StandardInput.Flush();
        Task.Run(()=>{string line=child.StandardOutput.ReadLine();if(line!=null)output(line);});
    }
    [STAThread] static void Main(string[] args){
        Console.InputEncoding=new UTF8Encoding(false);Console.OutputEncoding=new UTF8Encoding(false);
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);Surface.SetProcessDPIAware();Application.EnableVisualStyles();
        bool sub=args.Length==2&&args[0]=="child";var v=Array.ConvertAll(args[sub?1:0].Split(':'),int.Parse);
        if(sub){
            var timer=new System.Threading.Timer(o=>Environment.Exit(4),null,22000,Timeout.Infinite);
            using(var f=new ContextTrial(v[0],v[1],v[2],v[3])){f.Shown+=(s,e)=>f.BeginInvoke((Action)f.ShowTrial);Application.Run(f);}
            GC.KeepAlive(timer);return;
        }
        var si=new ProcessStartInfo(Application.ExecutablePath,"child "+args[0]){UseShellExecute=false,RedirectStandardInput=true,RedirectStandardOutput=true,CreateNoWindow=true};
        using(child=Process.Start(si)){try{
            var pipe=child.StandardOutput.ReadLineAsync();if(!pipe.Wait(4500)||pipe.Result==null)throw new Exception("child unavailable");
            var surface=Surface.ForChild(new IntPtr(long.Parse(pipe.Result)),child.Id);
            using(var studio=new Studio(true,true,true)){studio.Shown+=(s,e)=>studio.AttachReact(surface,v[3]);Application.Run(studio);}
        }finally{if(!child.HasExited){child.Kill();child.WaitForExit(1500);}}}
    }
}
