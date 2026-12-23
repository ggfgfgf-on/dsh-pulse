using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Threading;
using System.Drawing;
using System.Windows.Forms;
using System.Runtime.InteropServices;
using System.IO;
using System.Text;
using System.Collections.Concurrent;
using System.Globalization;

// This fixture cannot enumerate windows or direct input. Capture only its own client surface.
class Dynamics : Form {
    [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h,IntPtr dc,uint flags);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    protected override bool ShowWithoutActivation { get {return true;} }
    readonly int[] mode=new int[4],periodA=new int[4],periodB=new int[4],change=new int[4],width=new int[4];
    readonly double[] phase=new double[4],until=new double[4],periodNow=new double[4];
    readonly bool[] on=new bool[4];readonly Random[] rands=new Random[4];
    readonly ConcurrentQueue<string> inbox=new ConcurrentQueue<string>();
    static double Ms(){return Stopwatch.GetTimestamp()*1000.0/Stopwatch.Frequency;}
    static string S(double x){return x.ToString("F3", CultureInfo.InvariantCulture);}
    static void Say(string x){Console.WriteLine(x);Console.Out.Flush();}
    Dynamics(){ClientSize=new Size(512,288);Text="Pulse Dynamics | observation bench";ShowInTaskbar=false;
        FormBorderStyle=FormBorderStyle.FixedToolWindow;StartPosition=FormStartPosition.Manual;Location=new Point(8,8);DoubleBuffered=true;}
    protected override void OnPaint(PaintEventArgs e){
        var g=e.Graphics;g.Clear(Color.FromArgb(25,32,43));
        for(int k=0;k<4;k++){int x=(k%2)*256,y=(k/2)*144;
            g.FillRectangle(Brushes.SteelBlue,x+4,y+6,(int)(248*phase[k]),24);
            g.FillRectangle(on[k]?Brushes.MediumSeaGreen:Brushes.DarkSlateGray,x+65,y+72,126,35);
        }
    }
    string Observe(Bitmap b){
        double t=Ms();using(var g=Graphics.FromImage(b)){var dc=g.GetHdc();
            try{if(!PrintWindow(Handle,dc,3))throw new Exception("capture");}finally{g.ReleaseHdc(dc);} }
        byte[] cells=new byte[68];
        using(var small=new Bitmap(b,64,64)){
            for(int k=0;k<4;k++){int x=(k%2)*32,y=(k/2)*32;
                for(int i=0;i<16;i++){
                    int v=0;for(int j=0;j<8;j++) for(int l=0;l<8;l++){var c=small.GetPixel(x+8*(i%4)+l,y+8*(i/4)+j);v+=c.R+c.G+c.B;}
                    cells[k*17+i]=(byte)(v/192);
                }
                var p=small.GetPixel(x+16,y+19);cells[k*17+16]=(byte)(p.G>135&&p.G>p.R+48?1:p.R>175&&p.G>90?2:0);
            }
        }
        return "F "+S(t)+" "+S(Ms())+" "+Convert.ToBase64String(cells);
    }
    void RunSeries(){
        var read=new Thread(delegate(){string s;try{while((s=Console.ReadLine())!=null)inbox.Enqueue(s);}finally{inbox.Enqueue("quit");}});read.IsBackground=true;read.Start();
        using(var b=new Bitmap(512,288)){Refresh();Observe(b);Say("READY "+S(Ms()));
            var watchdog=Stopwatch.StartNew();while(watchdog.ElapsedMilliseconds<440000){
                Application.DoEvents();if(IsDisposed)return;string cmd;
                if(!inbox.TryDequeue(out cmd)){Thread.Sleep(1);continue;}if(cmd=="quit")return;
                var w=cmd.Split(' ');if(w[0]!="go")continue;
                int id=int.Parse(w[1]);for(int k=0;k<4;k++){
                    int j=2+7*k;mode[k]=int.Parse(w[j]);periodA[k]=int.Parse(w[j+1]);periodB[k]=int.Parse(w[j+2]);
                    change[k]=int.Parse(w[j+3]);width[k]=int.Parse(w[j+4]);phase[k]=int.Parse(w[j+5])/1000.0;
                    rands[k]=new Random(int.Parse(w[j+6]));periodNow[k]=periodA[k];on[k]=false;until[k]=0;
                }
                Refresh();double zero=Ms(),next=zero,previous=zero;Say("T "+id+" "+S(zero));
                var lines=new List<string>();while(Ms()-zero<1050){
                    Application.DoEvents();if(IsDisposed)return;double at=Ms();
                    if(at<next){Thread.Sleep(1);continue;}next=at+8;
                    for(int k=0;k<4;k++){
                        if(on[k] && at>=until[k]){on[k]=false;lines.Add("E "+k+" "+S(at));}
                        if(mode[k]==1 && at-zero>=change[k])periodNow[k]=periodB[k];
                        if(mode[k]==2)periodNow[k]=periodA[k]+(periodB[k]-periodA[k])*Math.Min(1,(at-zero)/1000.0);
                        phase[k]+=(at-previous)/periodNow[k];
                        if(phase[k]>=1){
                            if(phase[k]>=2 || on[k])throw new Exception("frame too late for single wrap");
                            phase[k]-=1;on[k]=true;until[k]=at+width[k];lines.Add("B "+k+" "+S(at));
                            if(mode[k]==3)periodNow[k]=rands[k].Next(123,249);
                        }
                    }
                    previous=at;Refresh();lines.Add(Observe(b));
                }
                foreach(var line in lines)Console.WriteLine(line);Say("DONE");
            }
        }
    }
    [STAThread] public static void Main(){Console.OutputEncoding=new UTF8Encoding(false);SetProcessDPIAware();Application.EnableVisualStyles();using(var f=new Dynamics()){f.Show();f.RunSeries();}}
}
