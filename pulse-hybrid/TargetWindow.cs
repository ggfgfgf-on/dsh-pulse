// Independent WinForms stimulus and receiver. All interactions stay inside this process.
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

sealed class TargetWindow : Form {
    [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("winmm.dll")] static extern uint timeBeginPeriod(uint ms);
    [DllImport("winmm.dll")] static extern uint timeEndPeriod(uint ms);
    protected override bool ShowWithoutActivation { get { return true; } }
    const int W = 256, H = 144;
    readonly Button receiver = new Button();
    readonly Bitmap image = new Bitmap(W,H+28), sample = new Bitmap(48,32);
    readonly ConcurrentQueue<string> commands = new ConcurrentQueue<string>();
    readonly AutoResetEvent wake = new AutoResetEvent(false);
    readonly List<string> trace = new List<string>();
    readonly string[] scenes;
    readonly string folder;
    readonly bool demo;
    int current = -1, scenario, tick = -1, layout, kind, onset, duration, mode, shot, clicks;
    bool active, pendingEnd, requested;
    double zero, received, painted;
    double[] phases; int[] events;
    static double Ms() { return Stopwatch.GetTimestamp() * 1000.0 / Stopwatch.Frequency; }
    static string F(double t) { return t.ToString("F6", CultureInfo.InvariantCulture); }
    bool InMask { get { return tick>=onset && tick<onset+duration; } }
    bool HasFrame { get { return tick>=0 && tick<64 && !(kind==3 && InMask); } }
    public TargetWindow(string dir, bool smoke) {
        folder=dir; demo=smoke; scenes=File.ReadAllLines(Path.Combine(dir,"scenes.txt"));
        Text="Pulse | local timing test"; ClientSize=new Size(W,H+28);
        FormBorderStyle=FormBorderStyle.FixedToolWindow; StartPosition=FormStartPosition.Manual;
        ShowInTaskbar=false; AutoScaleMode=AutoScaleMode.None; DoubleBuffered=true;
        Rectangle area=Screen.PrimaryScreen.WorkingArea; Location=new Point(area.Right-W-28,area.Bottom-H-88);
        receiver.SetBounds(0,H,W,28); receiver.Text="Local response test";
        receiver.FlatStyle=FlatStyle.Flat; receiver.ForeColor=Color.White; receiver.BackColor=Color.FromArgb(38,51,74);
        receiver.UseVisualStyleBackColor=false; receiver.TabStop=false;
        receiver.Click += delegate {
            if(!requested) return;
            received=Ms(); clicks++; receiver.Text="Received  " + clicks;
            receiver.BackColor=Color.FromArgb(32,108,149); receiver.Refresh(); painted=Ms();
        };
        Controls.Add(receiver);
    }
    static void Box(Graphics g,Color c,int x,int y,int w,int h) {
        if(w>0 && h>0) using(var brush=new SolidBrush(c))g.FillRectangle(brush,x,y,w,h);
    }
    protected override void OnPaint(PaintEventArgs e) {
        Graphics g=e.Graphics;
        Color bg=layout==1?Color.FromArgb(241,235,224):layout==2?Color.FromArgb(24,48,38):Color.FromArgb(25,32,43);
        g.Clear(bg); if(tick<0 || tick>=64 || (kind==2 && InMask))return;
        Color track=layout==1?Color.FromArgb(202,196,185):layout==2?Color.FromArgb(39,94,77):Color.FromArgb(55,62,73);
        Color ink=layout==1?Color.FromArgb(117,28,90):layout==2?Color.FromArgb(229,163,61):Color.FromArgb(70,132,184);
        int x=layout==0?4:layout==1?34:20, y=layout==0?18:layout==1?104:71;
        int w=layout==0?188:layout==1?146:166, h=layout==0?16:13;
        for(int j=0;j<3;j++)Box(g,layout==1?Color.Silver:Color.DarkSlateGray,(int)((tick*1.12+31*j)%214),55+12*j,11+4*j,3);
        Box(g,Color.DarkSlateGray,11,51,36,6); Box(g,Color.DimGray,11,66,21,4);
        if(!(kind==1 && InMask)) {Box(g,track,x,y,w,h);Box(g,ink,x,y,(int)(phases[tick]*w),h);}
        if(events[tick]>0)Box(g,Color.MediumSeaGreen,69,63,72,28);
    }
    void StartTrial() {
        if(active || ++current>=scenes.Length)throw new InvalidOperationException("trial order");
        string[] s=scenes[current].Split(';');
        scenario=int.Parse(s[0]);layout=int.Parse(s[1]);kind=int.Parse(s[2]);onset=int.Parse(s[3]);duration=int.Parse(s[4]);mode=int.Parse(s[5]);
        phases=Array.ConvertAll(s[6].Split(','),x=>Double.Parse(x,CultureInfo.InvariantCulture));events=Array.ConvertAll(s[7].Split(','),x=>Int32.Parse(x,CultureInfo.InvariantCulture));
        if(onset<0 || duration<0 || onset+duration>64 || phases.Length!=64 || events.Length!=64)throw new InvalidDataException();
        tick=-1; clicks=0; shot=-1; receiver.Text="Watching";receiver.BackColor=Color.FromArgb(38,51,74);Refresh();
        zero=Ms()+12; active=true; trace.Clear(); pendingEnd=false;
        trace.Add("B,"+current+","+scenario+","+F(zero)); Console.WriteLine("B "+current+" "+scenario+" "+F(zero));
    }
    void RenderDue() {
        while(active && tick<64 && Ms()>=zero+(tick+1)*16) {
            tick++; double begin=Ms(); Refresh(); double end=Ms();
            trace.Add("F,"+current+","+tick+","+F(begin)+","+F(end)); Console.WriteLine("F "+current+" "+tick+" "+F(begin)+" "+F(end));
        }
    }
    void CaptureOwnWindow() {
        using(var g=Graphics.FromImage(image)){IntPtr dc=g.GetHdc();
            try { if(!PrintWindow(Handle,dc,3))throw new Exception("PrintWindow failed"); }
            finally {g.ReleaseHdc(dc);}
        }
    }
    string Camera() {
        CaptureOwnWindow();
        using(var g=Graphics.FromImage(sample)) {
            g.DrawImage(image,new Rectangle(0,0,48,32),new Rectangle(0,0,W,H),GraphicsUnit.Pixel);
        }
        var bits=sample.LockBits(new Rectangle(0,0,48,32),ImageLockMode.ReadOnly,PixelFormat.Format32bppArgb);
        byte[] raw=new byte[48*32*4];
        try { if(bits.Stride!=48*4)throw new Exception("stride"); Marshal.Copy(bits.Scan0,raw,0,raw.Length); }
        finally {sample.UnlockBits(bits);}return Convert.ToBase64String(raw);
    }
    void Respond() {
        received=-1; requested=true; try {receiver.PerformClick();} finally {requested=false;}
        if(received<0)throw new InvalidOperationException("No button receipt");
        trace.Add("A,"+current+","+shot+","+tick+","+F(received)+","+F(painted));
        Console.WriteLine("A "+current+" "+shot+" "+tick+" "+F(received)+" "+F(painted));
        if(demo && clicks==1){CaptureOwnWindow();image.Save(Path.Combine(folder,"after-"+current+".png"));}
    }
    void Loop(StreamWriter audit) {
        var reader=new Thread(delegate(){
            while(true){string s=Console.ReadLine();commands.Enqueue(s??"X");wake.Set();if(s==null || s=="X")break;}
        }); reader.IsBackground=true;reader.Start();
        Refresh();Camera();Console.WriteLine("READY "+Stopwatch.Frequency);
        double last=Ms();
        while(!IsDisposed && Ms()-last<30000) {
            Application.DoEvents(); if(IsDisposed)break; RenderDue();string cmd;
            if(commands.TryDequeue(out cmd)){
                last=Ms(); if(cmd=="X")return;
                if(cmd=="G")StartTrial();
                else if(cmd.StartsWith("S ") && active){
                    int desired=int.Parse(cmd.Substring(2),CultureInfo.InvariantCulture);if(desired<0||desired>63)throw new ArgumentOutOfRangeException("sample tick");
                    while(tick<desired){Application.DoEvents();RenderDue();if(tick<desired)Thread.Sleep(1);}
                    shot++;double start=Ms();string pixels=HasFrame?Camera():"-";double done=Ms();
                    trace.Add("S,"+current+","+shot+","+tick+","+F(start)+","+F(done));
                    Console.WriteLine("S "+current+" "+shot+" "+tick+" "+F(start)+" "+F(done)+" "+pixels);
                    if(demo && shot==0){CaptureOwnWindow();image.Save(Path.Combine(folder,"before-"+current+".png"));}
                    if(demo && InMask && !File.Exists(Path.Combine(folder,"mask-"+current+".png"))){CaptureOwnWindow();image.Save(Path.Combine(folder,"mask-"+current+".png"));}
                } else if(cmd=="A" && active)Respond();
                else if(cmd=="E" && active)pendingEnd=true;
                else throw new InvalidOperationException("invalid request");
            }else wake.WaitOne(1);
            if(active && pendingEnd && tick>=64){
                foreach(string line in trace)audit.WriteLine(line);audit.Flush(); active=false;Console.WriteLine("E "+current);
            }
        }
        throw new Exception("fixture closed or timed out");
    }
    [STAThread] static void Main(string[] args) {
        Thread.CurrentThread.CurrentCulture=CultureInfo.InvariantCulture; SetProcessDPIAware(); timeBeginPeriod(1);
        try {using(var form=new TargetWindow(args[0],args[1]=="smoke"))
             using(var audit=new StreamWriter(new FileStream(Path.Combine(args[0],"ui.csv"),FileMode.CreateNew,FileAccess.Write))) {
                 form.Show(); Application.DoEvents();form.Loop(audit);form.Close();
             }}catch(Exception ex){Console.Error.WriteLine(ex.GetType().FullName+": "+ex.Message); Environment.ExitCode=1;}finally {timeEndPeriod(1);}
    }
}
