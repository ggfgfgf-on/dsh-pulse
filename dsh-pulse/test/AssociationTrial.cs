using System;
using System.IO;
using System.Collections.Generic;
using System.Linq;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

// Compiled only by --association-trial. Both the receiver and its repaint log belong to this child.
sealed partial class Surface {
    internal static int testUia;
    partial void CountFollowUia(){Interlocked.Increment(ref testUia);}
}
sealed partial class Studio {
    protected override bool ShowWithoutActivation {get{return true;}}
    long cpuStart;
    internal void AttachReact(Surface child,int variant){
        Send(new{kind="test-owner",owner=child.MotionWindow()});
        Hide();sources.Items.Add(child);sources.SelectedIndex=0;Bind();
        var timer=new System.Windows.Forms.Timer{Interval=20000};timer.Tick+=(s,e)=>Close();timer.Start();
        if(variant<20||variant>23)return;
        // Drive the actual preview selection path; never synthesize input in the OS.
        int[][] boxes={new[]{150,125,250,303},new[]{500,600,600,778},new[]{775,600,875,778},new[]{360,600,460,778}};
        if(variant>20)boxes=new[]{boxes[0]};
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
        AssociationTrial.Receipt(Convert.ToInt32(packet["reaction"]),Convert.ToDouble(packet["testAcquired"]));
    }
    partial void FlashStarted(double origin){
        using(var p=Process.GetCurrentProcess())cpuStart=p.TotalProcessorTime.Ticks;
        AssociationTrial.Begin(origin,line=>{
            using(var p=Process.GetCurrentProcess())Send(new{kind="test-cpu",cpu=(p.TotalProcessorTime.Ticks-cpuStart)/10000.0,
                memory=p.PrivateMemorySize64,handles=p.HandleCount,users=Surface.testUia});
            Console.WriteLine(line);
        });
    }
}

class AssociationTrial:Form {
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
    const bool changed=false;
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
    AssociationTrial(int width,int height,int plan,int test){
        w=width;h=height;seed=plan;variant=test;AutoScaleMode=AutoScaleMode.None;
        ShowInTaskbar=false;FormBorderStyle=FormBorderStyle.None;StartPosition=FormStartPosition.Manual;Location=Point.Empty;Text="Pulse Fixture";
        MouseDown+=(s,e)=>inputs++;KeyDown+=(s,e)=>inputs++;
    }
    void Block(int x,int y,Brush brush){
        g.FillRectangle(brush,(x-5)*w/1000,(y-9)*h/1000,Math.Max(6,w/100),Math.Max(6,18*h/1000));
    }
    // Ordinary examples. The independent truth strips are outside the learned regions.
    static readonly byte[][] motifs={
        new byte[]{0,0x3c,0x7e,0x52,0x66,0x3c,0x18,0},
        new byte[]{0,0x18,0x24,0x42,0x42,0x24,0x18,0},
        new byte[]{0,0x42,0x42,0x5a,0x5a,0x7e,0x24,0},
        new byte[]{0,0x3c,0x7e,0x52,0,0,0,0},
        new byte[]{0,0x3c,0x7e,0x52,0x66,0,0,0},
        new byte[]{0,0x78,0x7c,0x4e,0x6e,0x38,0x08,0},
        new byte[]{0,0x3c,0x7e,0x42,0x5a,0x7e,0x18,0}
    };
    void Symbol(int left,int top,int index,int style){
        for(int row=0;row<8;row++)for(int col=0;col<8;col++){
            int bit=7-col;
            if((motifs[index][row]&(1<<bit))==0)continue;
            int a=(int)Math.Round((left+col*8)*w/640.0),b=(int)Math.Round((top+row*8)*h/360.0);
            int r=(int)Math.Round((left+col*8+8)*w/640.0),d=(int)Math.Round((top+row*8+8)*h/360.0);
            Brush brush=index==0||index>=3?(style==4?alternate:normal):variant==6?Brushes.LightGray:Brushes.WhiteSmoke;
            g.FillRectangle(brush,a,b,r-a,d-b);
        }
    }
    int drawn=-1;
    void Pattern(){
        int key=display+(changed?32:0);if(drawn==key)return;drawn=key;
        g.FillRectangle(background,0,h*11/100,w,h*22/100);
        g.FillRectangle(background,0,h*56/100,w,h*29/100);
        int nudge=variant==6?2:0;
        if(display!=15)Symbol(320+nudge,216,1,1);
        if(variant!=4)Symbol(496,216+nudge,2,1);
        int style=variant>=20?new[]{1,11,12,13}[variant-20]:(display>=2&&display<=9?1:display);
        int index=style==11?3:style==12||style==15||style==5?4:style==13?5:style==8?6:0;
        if(style!=0&&style!=14)Symbol(96+dx,45+dy,index,style);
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
        else if(display!=1&&display!=13)result="rejected";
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
    static string directory;
    string slot,card,container;int epoch,revision;bool exposed,conflict;
    int recordX;double since;
    // This projection belongs to the test business object. It contains no display class, plan or receipt fields.
    void Publish(bool newInterval=true){
        if(newInterval)since=Now();
        int offset=(int)Math.Round(recordX*1000.0/640);
        var writer=new JavaScriptSerializer();
        var items=new List<object>();
        if(exposed){
            items.Add(new{key=slot,instance=card,container,generation=epoch,box=new[]{150+offset,125,250+offset,303}});
            if(conflict)items.Add(new{key="neighbor",instance="second",container,generation=epoch,box=new[]{152+offset,126,252+offset,304}});
        }
        string file=Path.Combine(directory,"record.json"),temp=Path.Combine(directory,"next.json");
        var data=new{stamp=since,revision=++revision,complete=exposed,items};
        File.WriteAllText(temp,writer.Serialize(data),new UTF8Encoding(false));
        if(File.Exists(file))File.Replace(temp,file,null);else File.Move(temp,file);
    }
    void NewObject(bool publish){
        slot="active";container="main";card=Guid.NewGuid().ToString("N");epoch++;exposed=publish;conflict=false;Publish();
    }
    void ReplaceObject(int action){
        if(action==2||action==9){card=Guid.NewGuid().ToString("N");epoch++;}
        if(action==3){container="other";epoch++;}
        if(action==4){var old=card;card=Guid.NewGuid().ToString("N");epoch++;Publish();card=old;epoch++;}
        if(action==5)conflict=true;
        if(action==6||action==9)exposed=false;
        if(action!=7&&action!=8)Publish();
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
                    do{next+=12;}while(next<=Now());
                }wait(due);
            };
            try{
                for(int i=0;i<24;i++){
                    bool noise=i%3==2;int code=noise?0:cases[i-i/3],span=66;
                    int mode=noise?2+(i/3+seed%8)%8:1;
                    bool travel=variant==13||variant==14||variant==10,hidden=variant==14||variant==10;
                    bool eligible=noise||i!=18&&i!=22;
                    int direction=code%2==0?1:-1,terminal=noise?mode:code%2==0?1:13;
                    int prelude=72,cover=hidden?(variant==10?70:14):0;
                    int px=(travel||mode==7)?-6*direction:0,py=0;
                    moveTo(origin+400+i*222+rng.Next(5,14));
                    int token=i+1;double preview=0,blank=0,restored=0;
                    Action<int,int> show=(phase,position)=>{
                        if(recordX!=position){recordX=position;Publish(false);}
                        mark=token;dx=position;dy=py;display=phase;drawn=-1;serial++;Draw();
                    };
                    Invoke((Action)(()=>{recordX=px;NewObject(eligible);preview=Now();show(11,px);}));
                    moveTo(preview+23);Invoke((Action)(()=>show(11,travel&&mode!=7?-3*direction:px)));
                    moveTo(preview+44);Invoke((Action)(()=>show(mode==8?15:12,mode==7?px:0)));
                    moveTo(preview+62);Invoke((Action)(()=>{
                        if(noise&&variant!=12)ReplaceObject(mode);
                        if(hidden){blank=Now();show(14,0);}else show(mode==8?15:12,travel&&mode!=7?3*direction:mode==7?px:0);
                    }));
                    if(hidden){
                        moveTo(blank+cover);
                        if(variant!=10){Invoke((Action)(()=>{restored=Now();show(mode==8?15:12,mode==7?px:3*direction);}));moveTo(restored+22);}
                    }else moveTo(preview+85);
                    Invoke((Action)(()=>{
                        int last=(mode==7||travel)?6*direction:0;
                        if(recordX!=last){recordX=last;Publish(false);}
                        mark=token;dx=(mode==7||travel)?6*direction:0;dy=0;display=terminal;drawn=-1;serial++;on=Draw();
                    }));
                    double start=on;moveTo(start+span);
                    var end=(double)Invoke((Func<double>)(()=>{display=0;mark=0;serial++;var stop=Draw();exposed=false;Publish();return stop;}));
                    truth.Add(new{token,mode,span,shift=Math.Abs(px),dx=px,dy=py,start=start-origin,end=end-origin,prelude,terminal,cover,eligible,
                        partialMs=prelude==0?0:start-preview,changedMs=blank==0?0:(restored==0?start:restored)-blank});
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
        bool sub=args.Length==2&&args[0]=="child";var parts=args[sub?1:0].Split(':');
        var v=Array.ConvertAll(parts.Take(4).ToArray(),int.Parse);
        if(parts.Length==5){
            if(!System.Text.RegularExpressions.Regex.IsMatch(parts[4],@"^pulse38-[A-Za-z0-9_-]+$"))throw new ArgumentException();
            directory=Path.Combine(Path.GetTempPath(),parts[4]);
        }
        if(sub){
            var timer=new System.Threading.Timer(o=>Environment.Exit(4),null,22000,Timeout.Infinite);
            using(var f=new AssociationTrial(v[0],v[1],v[2],v[3])){f.Shown+=(s,e)=>f.BeginInvoke((Action)f.ShowTrial);Application.Run(f);}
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
