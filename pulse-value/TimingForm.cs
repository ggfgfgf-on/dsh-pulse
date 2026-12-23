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
class TimingForm : Form {
    [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h,IntPtr dc,uint flags);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    protected override bool ShowWithoutActivation { get {return true;} }
    readonly int[] state=new int[4]; readonly double[] due=new double[4],end=new double[4],start=new double[4];
    readonly int[] duration=new int[4],mode=new int[4],lag=new int[4];
    readonly ConcurrentQueue<string> inbox=new ConcurrentQueue<string>();
    static double Ms(){return Stopwatch.GetTimestamp()*1000.0/Stopwatch.Frequency;}
    static string S(double x){return x.ToString("F3", CultureInfo.InvariantCulture);}
    static void Say(string x){Console.WriteLine(x);Console.Out.Flush();}
    TimingForm(){ClientSize=new Size(512,288);Text="Pulse Value | local measurement";ShowInTaskbar=false;
        FormBorderStyle=FormBorderStyle.FixedToolWindow;StartPosition=FormStartPosition.Manual;Location=new Point(8,8);DoubleBuffered=true;}
    protected override void OnPaint(PaintEventArgs e){
        var g=e.Graphics;g.Clear(Color.FromArgb(25,32,43));
        for(int k=0;k<4;k++){int x=(k%2)*256,y=(k/2)*144;
            g.FillRectangle(Brushes.DarkSlateGray,x+4,y+5,248,3);
            if(state[k]==1)g.FillRectangle(Brushes.SteelBlue,x+6+(int)(Ms()%190),y+38,48,28);
            if(mode[k]==1)g.FillRectangle(Brushes.SlateGray,x+(int)(Ms()/3%175),y+115,68,17);
            g.FillRectangle(state[k]==2?Brushes.MediumSeaGreen:state[k]==3?Brushes.Goldenrod:Brushes.DarkSlateGray,x+65,y+72,126,35);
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
            var watchdog=Stopwatch.StartNew();
            while(watchdog.ElapsedMilliseconds<350000){
                Application.DoEvents();if(IsDisposed)return;string cmd;
                if(!inbox.TryDequeue(out cmd)){Thread.Sleep(1);continue;}if(cmd=="quit")return;
                var w=cmd.Split(' ');if(w[0]!="go")continue;
                int id=int.Parse(w[1]);for(int k=0;k<4;k++){state[k]=0;start[k]=end[k]=due[k]=1e30;
                    mode[k]=int.Parse(w[2+3*k]);duration[k]=int.Parse(w[3+3*k]);lag[k]=int.Parse(w[4+3*k]);}
                Refresh();double zero=Ms(),next=zero;Say("T "+id+" "+S(zero));
                var lines=new List<string>();while(Ms()-zero<1050){
                    Application.DoEvents();if(IsDisposed)return;double at=Ms();
                    while(inbox.TryDequeue(out cmd)){
                        if(cmd=="quit")return;var c=cmd.Split(' ');if(c.Length!=3||int.Parse(c[1])!=id)continue;int k=int.Parse(c[2]);
                        if(c[0]=="begin" && mode[k]!=2 && state[k]==0)state[k]=1;
                        if(c[0]=="end" && mode[k]<2)due[k]=at+lag[k];else if(c[0]=="end" && mode[k]==3 && state[k]==1)state[k]=0;
                    }
                    if(at<next){Thread.Sleep(1);continue;}next=at+8;
                    for(int k=0;k<4;k++){
                        if(mode[k]>=2)due[k]=zero+lag[k];
                        if(at>=due[k] && state[k]<2){state[k]=2;start[k]=at;end[k]=at+duration[k];lines.Add("B "+k+" "+S(at));}
                        if(state[k]==2 && at>=end[k]){state[k]=4;lines.Add("E "+k+" "+S(at));}
                        if(state[k]<2 && at-zero>=52 && at-zero<99 && mode[k]==1)state[k]=3;else if(state[k]==3)state[k]=0;
                    }
                    Refresh();lines.Add(Observe(b));
                }
                foreach(var line in lines)Console.WriteLine(line);Say("DONE");
            }
        }
    }
    [STAThread] public static void Main(){Console.OutputEncoding=new UTF8Encoding(false);SetProcessDPIAware();Application.EnableVisualStyles();using(var f=new TimingForm()){f.Show();f.RunSeries();}}
}
