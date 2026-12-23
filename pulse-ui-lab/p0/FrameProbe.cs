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

sealed partial class Surface {
    public static Surface Private(FrameProbe form){
        return new Surface(form.Handle,Process.GetCurrentProcess().Id,form.Text);
    }
}

// No caller-specified window: the only capture target is this process’s form.
sealed class FrameProbe : Form {
    [DllImport("winmm.dll")] static extern uint timeBeginPeriod(uint n);
    [DllImport("winmm.dll")] static extern uint timeEndPeriod(uint n);
    protected override bool ShowWithoutActivation { get { return true; } }
    const int WidthPx=320,HeightPx=180;
    static readonly int[] levels={82,119,159,201};
    readonly object output=new object();
    readonly JavaScriptSerializer json=new JavaScriptSerializer();
    readonly int[] symbols=new int[8];
    volatile int epoch;
    int layout,cue,strength;
    double start;
    Surface surface;
    readonly Process proc=Process.GetCurrentProcess();
    static double Clock(){return Stopwatch.GetTimestamp()*(1000.0/Stopwatch.Frequency);}
    void Emit(object packet){lock(output){Console.WriteLine(json.Serialize(packet));}}
    static void Wait(double until){
        for(;;){double d=until-Clock();if(d<=0)return;if(d>1.3)Thread.Sleep(Math.Max(1,(int)(d-.6)));else Thread.SpinWait(100);}
    }
    [DllImport("kernel32.dll",EntryPoint="CreateWaitableTimerExW",SetLastError=true)]
    static extern IntPtr Timer(IntPtr attributes,IntPtr name,uint flags,uint access);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool SetWaitableTimer(IntPtr h,ref long when,int period,IntPtr callback,IntPtr state,bool resume);
    [DllImport("kernel32.dll")]static extern uint WaitForSingleObject(IntPtr h,uint limit);
    [DllImport("kernel32.dll")]static extern bool CloseHandle(IntPtr h);
    static bool precise;
    static void WaitRead(double deadline){
        if(!precise){Wait(deadline);return;}
        IntPtr handle=Timer(IntPtr.Zero,IntPtr.Zero,2,0x100002);
        if(handle==IntPtr.Zero)throw new InvalidOperationException("No high resolution timer");
        try{
            long due=-(long)((deadline-Clock()-.35)*10000);
            if(due<0 && (!SetWaitableTimer(handle,ref due,0,IntPtr.Zero,IntPtr.Zero,false)||WaitForSingleObject(handle,1500)!=0))
                throw new InvalidOperationException("Clock failure");
            while(Clock()<deadline)Thread.SpinWait(80);
        }finally{CloseHandle(handle);}
    }
    public FrameProbe(){
        Text="Pulse · transient test";ShowInTaskbar=false;FormBorderStyle=FormBorderStyle.None;
        ClientSize=new Size(WidthPx,HeightPx);StartPosition=FormStartPosition.Manual;
        var area=Screen.PrimaryScreen.WorkingArea;Location=new Point(area.Right-WidthPx-8,area.Bottom-HeightPx-8);
        DoubleBuffered=true;cue=-1;
        Shown+=(s,e)=>{surface=Surface.Private(this);Emit(new{kind="ready"});Task.Run((Action)Listen);};
    }
    Point Center(int i){
        return layout==0 ? new Point(40+80*(i%4),108+44*(i/4)) : new Point(282,51+16*i);
    }
    protected override void OnPaint(PaintEventArgs e){
        var g=e.Graphics;g.Clear(layout==0?Color.FromArgb(26,30,36):Color.FromArgb(238,241,248));
        if(cue>=0){
            int val=layout==0?32+strength:229-strength;
            using(var b=new SolidBrush(Color.FromArgb(val,val,val)))g.FillRectangle(b,cue*80,0,80,40);
        }
        for(int i=0;i<8;i++){
            var p=Center(i);int sym=symbols[i];
            if(layout==0)g.FillRectangle(Brushes.DarkSlateGray,p.X-35,p.Y-18,70,36);
            else {g.FillRectangle(Brushes.LightSteelBlue,10,p.Y-3,74+(i*37)%136,6);g.FillRectangle(Brushes.WhiteSmoke,251,p.Y-7,62,14);}
            int level=sym>0&&sym<=4?levels[sym-1]:sym==5?253:10;
            using(var b=new SolidBrush(Color.FromArgb(level,level,level)))g.FillRectangle(b,p.X-14,p.Y-5,28,10);
        }
    }
    class Signal {public int slot,code,span,on,off;public double appeared,removed;}
    void Scene(int id,int seed,int view,int hint){
        bool wide=seed<0;seed=Math.Abs(seed);
        var random=new Random(seed);var marks=new List<Signal>();
        var events=new SortedDictionary<int,List<Action>>();
        Action<int,Action> schedule=(t,update)=>{if(!events.ContainsKey(t))events[t]=new List<Action>();events[t].Add(update);};
        int[] anchors=wide?new int[]{192+random.Next(208),592+random.Next(208)}:new int[]{245+random.Next(100),623+random.Next(110)};
        foreach(int anchor in anchors){
            int[] spans={16,32,48,64,80,96,128,48};
            int[] slot={0,1,2,3,4,5,6,7};
            for(int j=7;j>0;j--){int a=random.Next(j+1),old=slot[j];slot[j]=slot[a];slot[a]=old;}
            for(int i=0;i<8;i++){
                int on=anchor+(wide?random.Next(-40,41):random.Next(-20,21));
                var m=new Signal{slot=slot[i],code=i==7?5:random.Next(1,5),span=spans[i],on=on,off=on+spans[i]};
                marks.Add(m);schedule(m.on,()=>symbols[m.slot]=m.code);schedule(m.off,()=>symbols[m.slot]=0);
            }
            if(hint!=2){
                int end=anchor+(hint==3?136:0);
                for(int j=0;j<4;j++){int column=j;schedule(end-160+j*40,()=>cue=column);}
                schedule(end,()=>cue=-1);
            }
        }
        Invoke((Action)delegate{layout=view;cue=-1;strength=hint==1?14:86;Array.Clear(symbols,0,8);Refresh();});
        start=Clock()+72;epoch=id;
        Emit(new{kind="go",id,start});
        foreach(var pair in events){
            Wait(start+pair.Key);
            Invoke((Action)delegate{
                foreach(var update in pair.Value)update();
                Refresh();double stamp=Clock()-start;
                foreach(var mark in marks){if(mark.on==pair.Key)mark.appeared=stamp;if(mark.off==pair.Key)mark.removed=stamp;}
            });
        }
        Wait(start+1020);proc.Refresh();
        Emit(new{kind="truth",id,marks,cpu=proc.TotalProcessorTime.TotalMilliseconds,peak=proc.PeakWorkingSet64});
    }
    void ReadFrame(int id,int arm,int index,int due){
        double t0=start;
        WaitRead(t0+due);if(id!=epoch)throw new Exception("stale trial");
        var px=new int[8];double issued=Clock();int[] thumb;
        using(var bitmap=surface.Grab()){
            for(int i=0;i<8;i++){var p=Center(i);px[i]=bitmap.GetPixel(p.X,p.Y).R;}
            thumb=Pixels.Fingerprint(bitmap);
        }
        var light=new double[16];var rgb=new byte[thumb.Length*3];
        for(int i=0;i<thumb.Length;i++){
            int x=i%64,y=i/64,c=thumb[i];
            byte r=(byte)(c>>16),g=(byte)(c>>8),b=(byte)c;
            rgb[i*3]=r;rgb[i*3+1]=g;rgb[i*3+2]=b;
            light[(y/9)*4+x/16]+=(.299*r+.587*g+.114*b)/(144*255);
        }
        Emit(new{kind="frame",id,arm,index,due,issued=issued-t0,sent=Clock()-t0,px,light,rgb=Convert.ToBase64String(rgb)});
    }
    void Listen(){
        try{
            string line;
            while((line=Console.ReadLine())!=null){
                var bits=line.Split(' ');int id=int.Parse(bits[1]);
                int a=int.Parse(bits[2]),b=int.Parse(bits[3]),c=int.Parse(bits[4]);
                Task.Run(delegate{try{if(bits[0]=="go")Scene(id,a,b,c);else ReadFrame(id,a,b,c);}
                    catch(Exception e){Emit(new{kind="error",message=e.Message});}});
            }
        }finally{BeginInvoke((Action)Close);}
    }
    [STAThread] public static void Main(string[] args){
        precise=args.Length==1 && args[0]=="precise";
        CultureInfo.CurrentCulture=CultureInfo.InvariantCulture;Console.OutputEncoding=new UTF8Encoding(false);
        Surface.SetProcessDPIAware();Application.EnableVisualStyles();ThreadPool.SetMinThreads(12,12);
        timeBeginPeriod(1);try{using(var form=new FrameProbe())Application.Run(form);}finally{timeEndPeriod(1);}
    }
}
