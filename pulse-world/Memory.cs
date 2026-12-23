using System;
using System.Linq;
using System.IO;
using System.IO.Compression;
using System.Diagnostics;
using System.Drawing;
using System.Windows.Forms;
using System.Drawing.Imaging;
using System.Threading;
using System.Runtime.InteropServices;

// Only this window can be rendered. No external HWND, input hooks or user interaction.
sealed class Visual : Form {
    [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h, IntPtr dc,uint flags);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    protected override bool ShowWithoutActivation {get{return true;}}
    int kind,layout,blankAt; double elapsedNow,phase; bool lamp,show; int[] widths=new int[4], ys=new int[4],xs=new int[4],masks=new int[4];
    const int W=192,H=128;
    Visual(){Text="Pulse World | local timing fixture";ClientSize=new Size(2*W,2*H);DoubleBuffered=true;
        StartPosition=FormStartPosition.Manual;Location=new Point(10,10);ShowInTaskbar=false;FormBorderStyle=FormBorderStyle.FixedToolWindow;}
    static void Block(Graphics g,Color c,int x,int y,int w,int h){
        if(w>0)using(var b=new SolidBrush(c))g.FillRectangle(b,x,y,w,h);
    }
    protected override void OnPaint(PaintEventArgs e){
        var g=e.Graphics;g.Clear(Color.FromArgb(25,32,43));if(!show)return;
        for(int k=0;k<4;k++){
            int x=(k%2)*W,y=(k/2)*H;var back=layout==2?Color.FromArgb(242,236,225):Color.FromArgb(25,32,43);
            var ink=layout==2?Color.FromArgb(118,29,88):Color.SteelBlue;
            var rail=layout==2?Color.FromArgb(203,196,185):Color.FromArgb(56,62,73);
            Block(g,back,x,y,W,H);
            Block(g,layout==2?Color.FromArgb(180,183,181):Color.DarkSlateGray,x+10,y+50,36,6);
            Block(g,layout==2?Color.FromArgb(129,130,136):Color.DimGray,x+10,y+64,20,5);
            int u=x+xs[k],v=y+ys[k],ht=layout==0?21:14;
            if(layout!=0)Block(g,rail,u,v,widths[k],ht);
            Block(g,ink,u,v,(int)(widths[k]*phase),ht);
            if(elapsedNow>=blankAt && elapsedNow<blankAt+new int[]{0,80,160,320}[k])Block(g,back,u,v,widths[k],ht);
            // Indicator is spatially separate from all bars.
            Block(g,lamp?Color.MediumSeaGreen:Color.DarkSlateGray,x+64,y+62,72,28);
        }
    }
    static double Ms(){return Stopwatch.GetTimestamp()*1000.0/Stopwatch.Frequency;}
    byte[] Shot(Bitmap b){
        using(var g=Graphics.FromImage(b)){var dc=g.GetHdc();try{if(!PrintWindow(Handle,dc,3))throw new Exception("PrintWindow failed");}finally{g.ReleaseHdc(dc);}}
        using(var small=new Bitmap(b,96,64)){
            var d=small.LockBits(new Rectangle(0,0,96,64),ImageLockMode.ReadOnly,PixelFormat.Format32bppArgb);
            byte[] bytes=new byte[96*64*4];try{Marshal.Copy(d.Scan0,bytes,0,bytes.Length);}finally{small.UnlockBits(d);}return bytes;
        }
    }
    void Run(BinaryWriter f,int count,int seed){
        var r=new Random(seed);f.Write(count);using(var b=new Bitmap(2*W,2*H)){
            Refresh();Shot(b);
            for(int n=0;n<count;n++){
                kind=n%4;layout=(n/4+n%4)%3;blankAt=r.Next(328,538);elapsedNow=0;int a=r.Next(125,151),z=r.Next(209,247);if(n%8<4){int tmp=a;a=z;z=tmp;}
                if(kind==0)a=z=r.Next(143,227);int change=r.Next(380,601),width=r.Next(42,79);phase=r.Next(0,925)/1000.0;
                for(int k=0;k<4;k++){widths[k]=layout==0?186:r.Next(102,168);ys[k]=layout==0?5:new int[]{31,100,109}[r.Next(3)];
                    xs[k]=layout==0?3:r.Next(4,188-widths[k]);masks[k]=(int)(widths[k]*(.20+.28*r.NextDouble()));}
                // Color-only contrast uses the same geometry as the relocated view.
                for(int k=1;k<4;k++){widths[k]=widths[0];xs[k]=xs[0];ys[k]=ys[0];}
                f.Write(n);f.Write(kind);f.Write(layout);f.Write(blankAt);f.Write(a);f.Write(z);f.Write(change);f.Write(width);f.Write(widths[1]);f.Write(ys[1]);f.Write(xs[1]);
                double period=a,stop=0.0;lamp=false;show=true;Refresh();double origin=Ms(),prev=origin,next=origin;int frames=0;
                while(Ms()-origin<1040){
                    Application.DoEvents();if(IsDisposed)throw new Exception("closed");double at=Ms();if(at<next){Thread.Sleep(1);continue;}next=at+9;double elapsed=at-origin;elapsedNow=elapsed;
                    if(lamp&&at>=stop){lamp=false;f.Write((byte)2);f.Write(elapsed);}
                    if(kind==1&&elapsed>=change)period=z;
                    if(kind==2)period=a+(z-a)*Math.Min(1,elapsed/1000.0);
                    phase+=(at-prev)/period;prev=at;
                    if(phase>=1){if(phase>=2||lamp)throw new Exception("overlap");phase-=1;lamp=true;stop=at+width;
                        f.Write((byte)1);f.Write(elapsed);if(kind==3)period=r.Next(123,249);}
                    Refresh();var snap=Shot(b);f.Write((byte)3);f.Write(elapsed);f.Write(Ms()-origin);f.Write(phase);f.Write(period);f.Write(snap);frames++;
                }
                f.Write((byte)0);if(frames<38)throw new Exception("slow capture");if(n%16==15||count<3)Console.WriteLine((n+1)+"/"+count+" captured");
            }
        }
    }
    [STAThread] public static void Main(string[] args){
        SetProcessDPIAware();Application.EnableVisualStyles();
        using(var window=new Visual())using(var raw=new FileStream(args[0],FileMode.CreateNew,FileAccess.Write))
        using(var zip=new GZipStream(raw,CompressionMode.Compress))using(var f=new BinaryWriter(zip)){
            window.Show();Application.DoEvents();Thread.Sleep(60);window.Run(f,int.Parse(args[1]),int.Parse(args[2]));window.Close();
        }
    }
}
