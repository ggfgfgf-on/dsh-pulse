using System;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Drawing.Imaging;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using System.Threading;

// Windows replay corpus: only this form; there is no handle/selector argument.
sealed class Probe : Form {
    [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr handle,IntPtr target,uint flags);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    protected override bool ShowWithoutActivation {get{return true;}}
    readonly Bitmap bitmap=new Bitmap(512,288,PixelFormat.Format32bppRgb);
    readonly Stopwatch timer=new Stopwatch();
    int cue=0,x=0; bool moving=false;
    Probe(){
        Text="Pulse | Local timing fixture";FormBorderStyle=FormBorderStyle.FixedToolWindow;ShowInTaskbar=false;
        ClientSize=new Size(512,288);StartPosition=FormStartPosition.Manual;Location=new Point(18,24);
        DoubleBuffered=true;
    }
    protected override void OnPaint(PaintEventArgs e){
        var g=e.Graphics;g.Clear(Color.FromArgb(22,32,46));
        using(var f=new Font("Segoe UI",12))g.DrawString("PULSE    /    LOCAL REPLAY",f,Brushes.SlateGray,15,14);
        if(moving)g.FillRectangle(Brushes.SlateGray,20+x,66,44,48);
        var brush=cue==1?Brushes.MediumSeaGreen:cue==2?Brushes.Goldenrod:Brushes.DarkSlateGray;
        g.FillRectangle(brush,158,120,196,100);
    }
    byte[] ReadGrid(out int observed){
        using(var g=Graphics.FromImage(bitmap)){
            var dc=g.GetHdc();try{if(!PrintWindow(Handle,dc,3))throw new Exception("capture failed");}finally{g.ReleaseHdc(dc);}
        }
        Color p=bitmap.GetPixel(255,153);observed=p.G>130&&p.G>p.R+50?1:p.R>180&&p.G>100?2:0;
        byte[] row=new byte[64*36];
        using(var thumb=new Bitmap(bitmap,64,36))for(int j=0;j<36;j++)for(int i=0;i<64;i++){
            var c=thumb.GetPixel(i,j);row[j*64+i]=(byte)((c.R+c.G+c.B)/3);
        }
        return row;
    }
    void CaptureTape(StreamWriter outp,int episode,int nonce,int duration){
        var rand=new Random(nonce);int type=episode%3;var events=new int[7,3];
        for(int i=0;i<7;i++){int start=360+i*790+rand.Next(0,180);events[i,0]=start;events[i,1]=start+rand.Next(105,273);events[i,2]=rand.Next(5)==0?2:1;}
        int next=0,frames=0,good=0,last=-1;timer.Restart();
        while(timer.ElapsedMilliseconds<duration){
            Application.DoEvents();if(IsDisposed)throw new Exception("closed");
            int now=(int)timer.ElapsedMilliseconds;if(now<next){Thread.Sleep(1);continue;}
            int id=-1;moving=false;cue=0;
            for(int i=0;i<7;i++){
                if(type!=2 && now>=events[i,0]-235 && now<events[i,1])moving=true;
                if(now>=events[i,0] && now<events[i,1]){id=i;cue=events[i,2];}
            }
            x=(now/(type==1?2:4))%402;Refresh();
            if(id!=last){
                if(last>=0)outp.WriteLine("E,"+last+","+now);
                if(id>=0)outp.WriteLine("B,"+id+","+now+","+cue);last=id;
            }
            int a=(int)timer.ElapsedMilliseconds,observed;var grid=ReadGrid(out observed);
            int work=Math.Max(1,(int)timer.ElapsedMilliseconds-a);
            if(cue==1 && observed==1)good++;
            outp.WriteLine("F,"+a+","+work+","+observed+","+Convert.ToBase64String(grid));
            frames++;next=now+16+(type==1 && rand.Next(6)==0?rand.Next(8,30):0);
        }
        if(last>=0)outp.WriteLine("E,"+last+","+duration);
        if(frames<90||good<1)throw new Exception("invalid local signal");
        outp.Flush();Console.WriteLine("episode "+(episode+1)+": "+frames+" frames");
    }
    [STAThread] public static void Main(string[] args){
        SetProcessDPIAware(); Application.EnableVisualStyles();
        int n=int.Parse(args[0]),duration=int.Parse(args[1]),first=int.Parse(args[2]);
        using(var app=new Probe()){
            app.Show();Application.DoEvents();Thread.Sleep(100);
            using(var f=new FileStream(args[3],FileMode.CreateNew,FileAccess.Write))
            using(var zip=new GZipStream(f,CompressionMode.Compress))using(var s=new StreamWriter(zip)){
                for(int i=0;i<n;i++){s.WriteLine("T,"+i);app.CaptureTape(s,i,first+i,duration);}
            }
            app.bitmap.Dispose();app.Close();
        }
    }
}
