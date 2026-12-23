using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

// This process renders and captures only its own controlled test window.
sealed class FilterForm:Form{
 [DllImport("user32.dll")]static extern bool PrintWindow(IntPtr h,IntPtr dc,uint flags);
 [DllImport("user32.dll")]static extern bool SetProcessDPIAware();
 protected override bool ShowWithoutActivation{get{return true;}}
 const int PW=256,PH=144;
 int[] lane=new int[4],duration=new int[4],bx=new int[4],by=new int[4],bw=new int[4],bh=new int[4];double[] onset=new double[4];
 int style;double phase,period,elapsed;bool cue;
 static double Ms(){return Stopwatch.GetTimestamp()*1000.0/Stopwatch.Frequency;}
 static void Fill(Graphics g,Color c,int x,int y,int w,int h){if(w>0&&h>0)using(var b=new SolidBrush(c))g.FillRectangle(b,x,y,w,h);}
 FilterForm(){Text="Pulse Filter | owned capture window";ClientSize=new Size(512,288);StartPosition=FormStartPosition.Manual;Location=new Point(8,8);ShowInTaskbar=false;DoubleBuffered=true;FormBorderStyle=FormBorderStyle.FixedToolWindow;}
 protected override void OnPaint(PaintEventArgs e){
   var g=e.Graphics;g.Clear(Color.Black);
   for(int k=0;k<4;k++){int x=k%2*PW,y=k/2*PH;bool masked=elapsed>=onset[k]&&elapsed<onset[k]+duration[k];
     Color bg=style==1?Color.FromArgb(241,235,224):style==2?Color.FromArgb(24,48,38):Color.FromArgb(25,32,43);
     if(lane[k]==2&&masked){Fill(g,bg,x,y,PW,PH);continue;}
     Color track=style==1?Color.FromArgb(202,196,185):style==2?Color.FromArgb(39,94,77):Color.FromArgb(55,62,73);
     Color ink=style==1?Color.FromArgb(117,28,90):style==2?Color.FromArgb(229,163,61):Color.FromArgb(70,132,184);
     Fill(g,bg,x,y,PW,PH);
     for(int j=0;j<3;j++){int xx=x+(int)((elapsed*.07+31*j+11*k)%214);Fill(g,style==1?Color.Silver:Color.DarkSlateGray,xx,y+55+12*j,11+4*j,3);}
     Fill(g,Color.DarkSlateGray,x+11,y+51,36,6);Fill(g,Color.DimGray,x+11,y+66,21,4);
     if(!(lane[k]==1&&masked)){Fill(g,track,x+bx[k],y+by[k],bw[k],bh[k]);Fill(g,ink,x+bx[k],y+by[k],(int)(bw[k]*Math.Min(1,Math.Max(0,phase))),bh[k]);}
     if(cue)Fill(g,Color.MediumSeaGreen,x+69,y+63,72,28);
   }
 }
 byte[] Shot(Bitmap bmp){using(var g=Graphics.FromImage(bmp)){IntPtr dc=g.GetHdc();try{if(!PrintWindow(Handle,dc,3))throw new Exception("PrintWindow failed");}finally{g.ReleaseHdc(dc);}}
   using(var small=new Bitmap(bmp,96,64)){var bits=small.LockBits(new Rectangle(0,0,96,64),ImageLockMode.ReadOnly,PixelFormat.Format32bppArgb);byte[] raw=new byte[96*64*4];try{Marshal.Copy(bits.Scan0,raw,0,raw.Length);}finally{small.UnlockBits(bits);}return raw;}}
 void Run(BinaryWriter writer,int count,int seed){
   var rng=new Random(seed);using(var bmp=new Bitmap(512,288)){writer.Write(count);writer.Flush();Refresh();Shot(bmp);
     for(int group=0;group<count;group++){
       int cadence=group%4;style=(group/4)%3;int pa=rng.Next(124,153),pb=rng.Next(207,250);if(rng.Next(2)==0){int v=pa;pa=pb;pb=v;}if(cadence==0)pa=pb=rng.Next(134,231);
       int change=rng.Next(350,610),pulse=rng.Next(42,79),start=rng.Next(320,520);phase=rng.Next(0,1000)/1000.0;period=pa;cue=false;elapsed=0;
       for(int k=0;k<4;k++){lane[k]=k;duration[k]=k==0?0:new int[]{0,80,160,320}[(group+k)%4];onset[k]=start;
          bx[k]=style==0?4:style==1?34:20;by[k]=style==0?18:style==1?104:71;bw[k]=style==0?188:style==1?146:166;bh[k]=style==0?16:13;}
       Refresh();double zero=Ms(),next=zero,prev=zero,lightEnd=0;
       writer.Write(group);writer.Write(cadence);writer.Write(style);writer.Write(start);writer.Write(pa);writer.Write(pb);writer.Write(change);writer.Write(pulse);writer.Write((int)(phase*1000));for(int k=0;k<4;k++)writer.Write(duration[k]);writer.Flush();
       int frames=0;while(Ms()-zero<1040){
          Application.DoEvents();if(IsDisposed)return;double now=Ms();if(now<next){Thread.Sleep(1);continue;}next=now+8;elapsed=now-zero;
          if(cue&&now>=lightEnd){cue=false;writer.Write((byte)2);writer.Write(elapsed);}
          if(cadence==1&&elapsed>=change)period=pb;else if(cadence==2)period=pa+(pb-pa)*Math.Min(1,elapsed/900.0);else if(cadence==3)period=((int)(elapsed/160)%2==0)?pa:pb;else period=pa;
          phase+=(now-prev)/period;prev=now;
          if(phase>=1){phase-=1;cue=true;lightEnd=now+pulse;writer.Write((byte)1);writer.Write(elapsed);if(cadence==3)period=130+(group*37+(int)elapsed)%110;}
          Refresh();byte[] pixels=Shot(bmp);writer.Write((byte)3);writer.Write(elapsed);writer.Write(Ms()-zero);writer.Write(phase);writer.Write(period);writer.Write(pixels);frames++;
       }
       writer.Write((byte)0);writer.Flush();if(frames<38)throw new Exception("insufficient capture");if(group%8==7||count<3)Console.WriteLine((group+1)+"/"+count+" captured "+frames);
     }
   }
 }
 [STAThread]static void Main(string[] a){SetProcessDPIAware();Application.EnableVisualStyles();using(var f=new FilterForm())using(var raw=new FileStream(a[0],FileMode.CreateNew))using(var gz=new GZipStream(raw,CompressionMode.Compress))using(var w=new BinaryWriter(gz)){f.Show();Application.DoEvents();Thread.Sleep(60);f.Run(w,int.Parse(a[1]),int.Parse(a[2]));f.Close();}}
}
