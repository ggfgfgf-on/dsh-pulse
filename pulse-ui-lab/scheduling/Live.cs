using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Forms;

// Fixture lives in a separate process. Its journal never goes to the tracker.
sealed class Live : Form {
    const string Caption="Pulse timing fixture";
    const int W=352,H=208;
    readonly Timer timer=new Timer{Interval=12};
    readonly Bitmap canvas=new Bitmap(W,H,PixelFormat.Format32bppRgb);
    readonly StreamWriter journal;
    readonly JavaScriptSerializer json=new JavaScriptSerializer();
    int trial,seed,phase,step,inputs;
    long origin;
    string kind;
    Color ink,back;
    bool reverse;
    static long Now(){return Stopwatch.GetTimestamp();}
    protected override bool ShowWithoutActivation { get{return true;} }

    Live(){
        Text=Caption;ShowInTaskbar=false;FormBorderStyle=FormBorderStyle.FixedSingle;MaximizeBox=false;
        StartPosition=FormStartPosition.Manual;Location=new Point(8,8);ClientSize=new Size(W,H);DoubleBuffered=true;
        journal=new StreamWriter(File.Open("app.jsonl",FileMode.CreateNew,FileAccess.Write),new UTF8Encoding(false));
        MouseDown+=(s,e)=>inputs++;MouseWheel+=(s,e)=>inputs++;KeyDown+=(s,e)=>inputs++;
        timer.Tick+=(s,e)=>{
            int due=(int)((Now()-origin)*20/Stopwatch.Frequency);
            if(due>step)Draw(Math.Min(due,10));
            if(step>=10)timer.Stop();
        };
        Shown+=(s,e)=>{Console.WriteLine(Handle.ToInt64());
            new System.Threading.Thread(Commands){IsBackground=true}.Start();};
        FormClosed+=(s,e)=>{timer.Dispose();journal.Dispose();canvas.Dispose();};
    }

    void Commands(){
        string line;
        while((line=Console.ReadLine())!=null){
            var fields=line.Split(' ');
            Invoke(new Action(()=>{
                if(fields[0]=="arm"){
                    origin=Now();timer.Start();Console.WriteLine(origin);return;
                }
                if(fields[0]=="end"){
                    timer.Stop();long end=Now();
                    journal.WriteLine(json.Serialize(new {trial,end,inputs,children=Controls.Count}));
                    journal.Flush();Console.WriteLine(end);return;
                }
                if(timer.Enabled)throw new InvalidOperationException("trial overlap");
                trial=int.Parse(fields[0]);seed=int.Parse(fields[1]);kind=fields[2];
                var rng=new Random(seed);phase=rng.Next(360);reverse=fields[3]=="left";
                bool dark=rng.Next(2)==0;
                back=dark?Color.FromArgb(21,32,48):Color.FromArgb(237,241,250);
                ink=dark?Color.FromArgb(50,214,rng.Next(124,203)):Color.FromArgb(22,rng.Next(62,130),180);
                Draw(0);Console.WriteLine(Now());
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

    void Draw(int i){
        step=i;
        int glyph=seed%3;
        bool still=kind=="idle" || kind=="stop" || kind=="lag";
        int stride=still?0:kind=="wake"?Math.Max(0,i-5):i;
        int x=76+20*stride+(int)Math.Round(6*Math.Sin(stride*.5)*Math.Cos(phase+stride*.3));
        if(reverse)x=W-x;
        int y=104+(int)Math.Round(12*Math.Sin(stride*.45)*Math.Cos(phase));
        int side=kind=="zoom"?40+2*(int)Math.Round(6*Math.Sin(i*Math.PI/6)):40;
        bool cross=kind=="cross" && i>=4 && i<=7;
        bool cover=kind=="cover" && i>=4 && i<=6;
        bool decoy=kind=="decoy" && i>=4 && i<=7;
        using(var g=Graphics.FromImage(canvas)){
            g.Clear(back);g.SmoothingMode=SmoothingMode.AntiAlias;
            g.FillRectangle(Brushes.SlateGray,15,14,58+13*i,7);
            Glyph(g,(glyph+1)%3,52+(i*12+seed)%244,172,32,false);
            Glyph(g,(glyph+2)%3,305-i*12,43,26,false);
            if(!decoy)Glyph(g,glyph,x,y,side,false);
            if(cover)g.FillRectangle(Brushes.Gray,x-15,y-23,28,46);
            if(cross)Glyph(g,glyph,W-x,y+2,side,seed%2==0);
            if(decoy)Glyph(g,glyph,reverse?42:W-42,y,side,false);
        }
        Refresh();long at=Now();
        using(var expected=new SightFrame(new Bitmap(canvas,W,H),W,H)){
            journal.WriteLine(json.Serialize(new {trial,seed,kind,i,x,y,side,at,inputs,children=Controls.Count,
                revision=expected.Revision}));
        }
    }
    protected override void OnPaint(PaintEventArgs e){e.Graphics.DrawImageUnscaled(canvas,0,0);}

    static long Receive(Process p){
        var read=p.StandardOutput.ReadLineAsync();
        if(!read.Wait(3000) || read.Result==null)throw new IOException("fixture timeout or EOF");
        return long.Parse(read.Result);
    }
    static void Camera(Process child){
        var source=new SightWindow(new IntPtr(Receive(child)),child.Id,Caption);
        using(var warm=source.Capture()){}
        using(var stream=Console.OpenStandardOutput())using(var log=new BinaryWriter(stream)){
            log.Write(Stopwatch.Frequency);log.Write(child.Id);log.Flush();
            string line;
            while((line=Console.ReadLine())!=null){
                if(line=="snap"){
                    long start=Now();
                    using(var f=source.Capture()){
                        log.Write(start);log.Write(Now());f.Write(stream,Rectangle.Empty);
                    }
                }else{child.StandardInput.WriteLine(line);log.Write(Receive(child));}
                log.Flush();
            }
        }
    }
    [STAThread] static int Main(string[] args){
        Console.InputEncoding=Console.OutputEncoding=new UTF8Encoding(false);SightWindow.SetProcessDPIAware();
        Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
        if(args.Length==1 && args[0]=="fixture"){Application.Run(new Live());return 0;}
        if(args.Length!=0)throw new ArgumentException();
        var info=new ProcessStartInfo(Application.ExecutablePath,"fixture"){UseShellExecute=false,
            CreateNoWindow=true,RedirectStandardOutput=true,RedirectStandardInput=true};
        using(var p=Process.Start(info)){
            try{Camera(p);}
            finally{p.StandardInput.Close();if(!p.WaitForExit(3000)){p.Kill();p.WaitForExit();}}
            return p.ExitCode;
        }
    }
}
