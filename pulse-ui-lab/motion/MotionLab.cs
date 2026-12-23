using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.IO.Compression;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

// The drawing thread has its own clock; it does not wait for tracking decisions.
sealed class MotionLab : Form {
    const string TitleText="Pulse Motion Lab";
    const int W=352, H=208, Frames=15;
    static readonly JavaScriptSerializer Json=new JavaScriptSerializer();
    readonly Timer timer=new Timer {Interval=40};
    readonly Bitmap canvas=new Bitmap(W,H,PixelFormat.Format32bppRgb);
    int inputs,step,seed,trial,phase;
    string kind;
    bool reverse;
    Color ink,back;
    protected override bool ShowWithoutActivation { get {return true;} }

    MotionLab(){
        Text=TitleText;ShowInTaskbar=false;MaximizeBox=false;FormBorderStyle=FormBorderStyle.FixedSingle;
        StartPosition=FormStartPosition.Manual;Location=new Point(10,10);ClientSize=new Size(W,H);
        DoubleBuffered=true;
        MouseDown+=(s,e)=>inputs++; MouseWheel+=(s,e)=>inputs++; KeyDown+=(s,e)=>inputs++;
        timer.Tick+=(s,e)=>DrawNext();
        Shown+=(s,e)=>{
            Console.WriteLine(Handle.ToInt64());
            new System.Threading.Thread(Commands){IsBackground=true}.Start();
        };
        FormClosed+=(s,e)=>{timer.Dispose();canvas.Dispose();};
    }

    void Commands(){
        string line;
        while((line=Console.ReadLine())!=null){
            var parts=line.Split(' ');
            Invoke(new Action(()=>{
                if(timer.Enabled)throw new InvalidOperationException("overlapping trials");
                trial=int.Parse(parts[0]);kind=parts[1];seed=int.Parse(parts[2]);
                var rng=new Random(seed);phase=rng.Next(360);reverse=parts[3]=="left";
                bool dark=rng.Next(2)==0;
                back=dark?Color.FromArgb(21,32,48):Color.FromArgb(237,241,250);
                ink=dark?Color.FromArgb(50,214,rng.Next(124,203)):Color.FromArgb(22,rng.Next(62,130),180);
                step=0;DrawNext();timer.Start();
            }));
        }
        BeginInvoke(new Action(Close));
    }

    void Glyph(Graphics g,int type,int cx,int cy,int side,bool near){
        var state=g.Save();
        g.TranslateTransform(cx-side/2,cy-side/2);g.ScaleTransform(side/40f,side/40f);
        using(var fill=new SolidBrush(ink))using(var stroke=new Pen(ink,4))using(var cut=new SolidBrush(back)){
            if(type==0){
                g.DrawArc(stroke,5,5,29,29,30,285);g.FillEllipse(fill,15,15,10,10);
            }else if(type==1){
                g.FillPolygon(fill,new[]{new Point(21,3),new Point(6,23),new Point(18,23),
                    new Point(13,37),new Point(34,15),new Point(23,15),new Point(28,3)});
            }else{
                g.FillRectangle(fill,5,4,30,32);g.FillRectangle(cut,13,12,4,16);g.FillRectangle(cut,23,12,4,16);
            }
            if(near)g.FillEllipse(Brushes.Coral,18,18,4,4);
        }
        g.Restore(state);
    }

    void DrawNext(){
        int i=step++, glyph=seed%3;
        int x=50+i*18+(int)Math.Round(8*Math.Sin(i*Math.PI/11)*Math.Cos(phase+i*.35));
        if(reverse)x=W-x;
        int y=104+(int)Math.Round(14*Math.Sin(phase*Math.PI/180+i*.51)*Math.Sin(i*Math.PI/11));
        int side=kind=="zoom"?40+2*(int)Math.Round(6*Math.Sin(i*Math.PI/7)):40;
        bool cross=kind=="cross" && i>=4 && i<=10;
        bool covered=kind=="cover" && i>=5 && i<=7;
        bool impostor=kind=="impostor" && i>=5 && i<=8;
        int twinX=cross?W-x:impostor?(reverse?54:W-54):-1;
        int twinY=cross?y+2:impostor?y:-1;
        using(var g=Graphics.FromImage(canvas)){
            g.Clear(back);g.SmoothingMode=SmoothingMode.AntiAlias;
            g.FillRectangle(Brushes.SlateGray,15,14,65+(i*17+seed)%247,7);
            Glyph(g,(glyph+1)%3,42+(i*12+seed)%266,172,32,false);
            Glyph(g,(glyph+2)%3,308-i*16,42,26,false);
            if(!impostor)Glyph(g,glyph,x,y,side,false);
            if(covered)g.FillRectangle(Brushes.Gray,x-15,y-23,28,46);
            if(twinX>=0)Glyph(g,glyph,twinX,twinY,40,cross && seed%2==0);
        }
        Refresh();long at=Stopwatch.GetTimestamp();
        if(i==Frames-1)timer.Stop();
        using(var expected=new SightFrame(new Bitmap(canvas,W,H),W,H)){
            Console.WriteLine(Json.Serialize(new {trial,seed,kind,i,x,y,side,glyph,cross,covered,impostor,
                twinX,twinY,at,inputs,children=Controls.Count,revision=expected.Revision}));
        }
    }
    protected override void OnPaint(PaintEventArgs e){e.Graphics.DrawImageUnscaled(canvas,0,0);}

    static string Receive(Process p){
        var task=p.StandardOutput.ReadLineAsync();
        if(!task.Wait(5000)||task.Result==null)throw new IOException("fixture timeout or EOF");
        return task.Result;
    }

    static void Capture(Process p,string folder){
        var hwnd=new IntPtr(long.Parse(Receive(p)));
        var surface=new SightWindow(hwnd,p.Id,TitleText);
        using(var warm=surface.Capture()){}
        using(var raw=File.Open(Path.Combine(folder,"pixels.gz"),FileMode.CreateNew,FileAccess.Write))
        using(var stream=new GZipStream(raw,CompressionLevel.Fastest))
        using(var oracle=new StreamWriter(File.Open(Path.Combine(folder,"app.jsonl"),FileMode.CreateNew,FileAccess.Write),new UTF8Encoding(false)))
        using(var trace=new StreamWriter(File.Open(Path.Combine(folder,"clock.jsonl"),FileMode.CreateNew,FileAccess.Write),new UTF8Encoding(false))){
            string command;int seq=0;
            while((command=Console.ReadLine())!=null){
                p.StandardInput.WriteLine(command);
                for(int i=0;i<Frames;i++){
                    string truth=Receive(p);
                    // Fixed settling interval, independent of scene, pixels and oracle.
                    System.Threading.Thread.Sleep(12);
                    long start=Stopwatch.GetTimestamp();
                    using(var frame=surface.Capture()){
                        long end=Stopwatch.GetTimestamp();
                        frame.Write(stream,Rectangle.Empty);
                        oracle.WriteLine(truth);
                        trace.WriteLine(Json.Serialize(new {seq,start,end,revision=frame.Revision}));
                        seq++;
                    }
                }
            }
            var self=Process.GetCurrentProcess();
            Console.WriteLine(Json.Serialize(new {seq,freq=Stopwatch.Frequency,observerMs=self.TotalProcessorTime.TotalMilliseconds,
                appMs=p.TotalProcessorTime.TotalMilliseconds,observerPeak=self.PeakWorkingSet64,appPeak=p.PeakWorkingSet64}));
        }
    }

    [STAThread] static int Main(string[] args){
        Console.InputEncoding=Console.OutputEncoding=new UTF8Encoding(false);SightWindow.SetProcessDPIAware();
        Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
        if(args.Length==1 && args[0]=="fixture"){Application.Run(new MotionLab());return 0;}
        if(args.Length!=1)throw new ArgumentException("fresh directory required");
        var info=new ProcessStartInfo(Application.ExecutablePath,"fixture"){UseShellExecute=false,
            CreateNoWindow=true,RedirectStandardOutput=true,RedirectStandardInput=true};
        using(var p=Process.Start(info)){
            try{Capture(p,args[0]);}
            finally{p.StandardInput.Close();if(!p.WaitForExit(3000)){p.Kill();p.WaitForExit();}}
            return p.ExitCode;
        }
    }
}
