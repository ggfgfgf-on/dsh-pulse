using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Diagnostics;
using System.IO;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.InteropServices;

// Only accepts our private, software-rendered arena. No desktop input.
sealed class Arena : IDisposable {
    public readonly Bitmap Frame = new Bitmap(640, 320, PixelFormat.Format32bppRgb);
    readonly byte[] pixels = new byte[640*320*4];
    readonly Random rand = new Random(902);
    readonly Stopwatch clock = Stopwatch.StartNew();
    public int Speed = 2, Hits, Miss, Empty, Samples;
    public bool Green = true, Enabled;
    public Point? Cursor;
    readonly List<double> gap = new List<double>(), costs = new List<double>();
    double born, current, startX, startY, vx, vy;
    int blank;
    Point truth;
    bool truthGreen;
    public Arena() { Spawn(0); }
    public void Clear() { Enabled=false; Cursor=null; }
    public void Track(bool green) { Clear(); Enabled=true; Green=green; }
    void Spawn(double ms) {
        startX=rand.Next(64,576); startY=rand.Next(62,258);
        double a=rand.NextDouble()*Math.PI*2; vx=Math.Cos(a); vy=Math.Sin(a);
        born=ms; blank=rand.Next(2,6);
    }
    static int Fold(double v,int edge){
        var size=edge-60; var k=Math.Abs((v-30)%(2*size));
        return 30+(int)Math.Min(k,2*size-k);
    }
    // Paint two moving coloured disks, plus neutral clutter and blank frames.
    void Draw(double ms) {
        double travel=(ms-born)*Speed*.17;
        int x=Fold(startX+vx*travel,640), y=Fold(startY+vy*travel,320);
        truthGreen=Green; truth=new Point(x,y);
        using(var g=Graphics.FromImage(Frame)){
            g.Clear(Color.FromArgb(17,28,43));
            using (var pen=new Pen(Color.FromArgb(32,49,68))) {
                for(int i=0;i<640;i+=32) g.DrawLine(pen,i,0,i,320);
                for(int i=0;i<320;i+=32) g.DrawLine(pen,0,i,640,i);
            }
            for(int i=0;i<12;i++) g.FillEllipse(Brushes.SlateGray,(int)(i*51+ms*.05)%630, (i*83+9)%310,8,8);
            using(var green=new SolidBrush(Color.FromArgb(42,223,165)))
            using(var gold=new SolidBrush(Color.FromArgb(251,155,57))) {
                g.FillEllipse(Green?gold:green,(x+297)%596+10,(y+97)%275+10,20,20);
                if (blank==0) g.FillEllipse(Green?green:gold,x-12,y-12,24,24);
            }
        }
    }
    // Only raster bytes and the colour selected by the user enter this detector.
    static Point? Locate(Bitmap image, byte[] buf, bool green) {
        BitmapData d=image.LockBits(new Rectangle(0,0,640,320),ImageLockMode.ReadOnly,PixelFormat.Format32bppRgb);
        try { Marshal.Copy(d.Scan0,buf,0,buf.Length); } finally {image.UnlockBits(d);}
        int n=0, sx=0, sy=0;
        for(int y=0;y<320;y+=2) for(int x=0;x<640;x+=2){
            int i=(y*640+x)*4; int b=buf[i],g=buf[i+1],r=buf[i+2];
            bool ok=green ? (r<85 && g>180 && b>125 && b<200) : (r>220 && g>120 && g<190 && b<85);
            if(ok){n++; sx+=x; sy+=y;}
        }
        return n<28 ? (Point?)null : new Point(sx/n,sy/n);
    }
    public void Click(Point p) {
        if(blank!=0) { Empty++; return; }
        double dx=p.X-truth.X, dy=p.Y-truth.Y;
        if(truthGreen==Green && dx*dx+dy*dy<=144) { Hits++; gap.Add(current-bornVisible); Spawn(current); }
        else Miss++;
    }
    double bornVisible;
    public void Tick() {
        current=clock.Elapsed.TotalMilliseconds;
        if (current-born>1500) { if(Enabled) Miss++; Spawn(current); Cursor=null; }
        Draw(current);
        if (blank>0) {
            if (Enabled && Locate(Frame,pixels,Green).HasValue) Empty++;
            blank--; bornVisible=current; Cursor=null; return;
        }
        if(!Enabled) return;
        // Commit an estimate one tick later, not against the pixels that produced it.
        bool wasVisible=Cursor.HasValue;
        if (!wasVisible) bornVisible=current;
        if (wasVisible) { Click(Cursor.Value); if(blank!=0){ Cursor=null; return; } }
        double t=clock.Elapsed.TotalMilliseconds;
        Cursor=Locate(Frame,pixels,Green); costs.Add(clock.Elapsed.TotalMilliseconds-t); Samples++;
        if(gap.Count>1000)gap.RemoveRange(0,500); if(costs.Count>2000)costs.RemoveRange(0,1000);
    }
    static double P(List<double> x, double q){
        if (x.Count==0) return 0; var a=x.ToArray(); Array.Sort(a);
        return Math.Round(a[(int)Math.Ceiling(q*a.Length)-1],3);
    }
    public object Report(){return new {hits=Hits,misses=Miss,blankFalse=Empty,framesScanned=Samples,
        scanP50ms=P(costs,.5),scanP95ms=P(costs,.95),simP50ms=P(gap,.5),simP95ms=P(gap,.95)};}
    public string Summary(){ return String.Format("命中 {0}    脱靶 {1}    空帧误判 {2}    模拟 p50/p95  {3:F1} / {4:F1} ms",Hits,Miss,Empty,P(gap,.5),P(gap,.95)); }
    public static object Bench(){
        using (var a=new Arena()){
            var sw=Stopwatch.StartNew(); a.Track(true);
            for (int f=0; f<360; f++){
                if(f==180) a.Track(false);
                if(f%90==0) a.Speed=1+f/90%3;
                a.Tick();
                int toWait=(int)((f+1)*1000.0/60-sw.Elapsed.TotalMilliseconds);
                if(toWait>0) System.Threading.Thread.Sleep(toWait);
            }
            a.Clear();
            return new {simulation="640x320 BGRA, paced 60Hz, action one tick later",ticks=360,elapsedMs=sw.ElapsedMilliseconds,result=a.Report()};
        }
    }
    public void Dispose() {Frame.Dispose();}
}

static class Pixels {
    public static string Jpeg(Bitmap b) {
        using(var s=new MemoryStream()){b.Save(s,ImageFormat.Jpeg); return Convert.ToBase64String(s.ToArray());}
    }
    public static int[] Fingerprint(Bitmap b){
        var data=new int[64*36];
        using(var tiny=new Bitmap(b,64,36))
            for(int y=0;y<36;y++) for(int x=0;x<64;x++) data[y*64+x]=tiny.GetPixel(x,y).ToArgb();
        return data;
    }
    public static double Delta(int[] a,int[] b){
        if(a==null||b==null) return 1; int count=0;
        for(int i=0;i<a.Length;i++){
            int diff=0; for(int k=0;k<=16;k+=8) diff+=Math.Abs(((a[i]>>k)&255)-((b[i]>>k)&255));
            if(diff>65)count++;
        }
        return count/(double)a.Length;
    }
}
