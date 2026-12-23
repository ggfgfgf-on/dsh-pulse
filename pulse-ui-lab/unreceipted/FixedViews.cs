// Only archived lab JPEGs and two previously learned appearance descriptors enter this worker.
using System;
using System.IO;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Globalization;
using System.Collections.Generic;
class FixedViews {
    class View {
        public double[] shade=new double[1024], chroma=new double[32]; public double width,height; public int x,y; public bool held;
        public View(string text){
            string[] s=text.Split(' '); if(s.Length!=35||s[2].Length!=1024) throw new InvalidDataException();
            width=double.Parse(s[0]);height=double.Parse(s[1]);double mean=0;
            for(int i=0;i<1024;i++){shade[i]=17*Convert.ToInt32(s[2][i].ToString(),16);mean+=shade[i]/1024;}
            double energy=0;for(int i=0;i<1024;i++){shade[i]-=mean;energy+=shade[i]*shade[i];}
            if(energy<100000||!(width>0&&width<.6&&height>0&&height<.6))throw new InvalidDataException();
            for(int i=0;i<1024;i++)shade[i]/=Math.Sqrt(energy);
            for(int i=0;i<32;i++)chroma[i]=double.Parse(s[i+3]);
        }
    }
    int w,h,stride; byte[] rgb,gray; bool[] seen; int[] pool; View[] views;
    void decode(string jpeg){
        using(var ms=new MemoryStream(Convert.FromBase64String(jpeg)))using(var b=new Bitmap(ms)){
            if(b.Width!=w||b.Height!=h)throw new InvalidDataException();
            var data=b.LockBits(new Rectangle(0,0,w,h),ImageLockMode.ReadOnly,PixelFormat.Format24bppRgb);
            try{stride=data.Stride;if(stride<3*w||stride>3*w+4)throw new InvalidDataException();Marshal.Copy(data.Scan0,rgb,0,stride*h);}finally{b.UnlockBits(data);}
        }
        for(int y=0;y<h;y++)for(int x=0,p=y*stride;x<w;x++,p+=3)gray[y*w+x]=(byte)((rgb[p]*29+rgb[p+1]*150+rgb[p+2]*77)>>8);
    }
    // A component is only a proposal. Scores use the full shade template and 4 x 4 colour bands.
    List<Point> sites(){
        Array.Clear(seen,0,seen.Length);var found=new List<Point>();
        for(int i=0;i<gray.Length;i++){
            if(gray[i]<100||seen[i])continue;
            int count=1,l=w,t=h,r=0,b=0;pool[0]=i;seen[i]=true;
            for(int k=0;k<count;k++){
                int p=pool[k],x=p%w,y=p/w;l=Math.Min(x,l);r=Math.Max(x,r);t=Math.Min(t,y);b=Math.Max(b,y);
                if(x==0||y==0||x==w-1||y==h-1)continue;
                for(int dy=-w;dy<=w;dy+=w)for(int n=p+dy-1;n<=p+dy+1;n++){
                    if(!seen[n]&&gray[n]>=100){pool[count++]=n;seen[n]=true;}
                }
            }
            if(count>=60&&Math.Min(r-l,b-t)>=.10*h&&Math.Max(r-l,b-t)<=.35*h)found.Add(new Point((l+r+1)/2,(t+b+1)/2));
            if(found.Count>20)break;
        }return found;
    }
    double score(View v,int x,int y,int a,int b,bool color){
        if(x<0||y<0||x+a>w||y+b>h)return -1;
        double sum=0,sq=0,dot=0;double[] bands=color?new double[32]:null;
        for(int j=0;j<32;j++)for(int i=0;i<32;i++){
            int u=x+((i*2+1)*a-32)/64,z=y+((j*2+1)*b-32)/64,p=z*w+u;
            double val=(gray[p]+gray[p+1]+gray[p+w]+gray[p+w+1])*.25;
            sum+=val;sq+=val*val;dot+=val*v.shade[j*32+i];
            if(color){int pix=z*stride+u*3,slot=2*((j/8)*4+i/8);bands[slot]+=(rgb[pix+2]-rgb[pix+1])/512.0;bands[slot+1]+=(rgb[pix]-rgb[pix+1])/512.0;}
        }
        if(color){double d=0;for(int i=0;i<32;i++)d+=Math.Abs(bands[i]-v.chroma[i]);if(d/32>3.8)return -1;}
        return dot/Math.Sqrt(Math.Max(1,sq-sum*sum/1024));
    }
    Rectangle match(View v,List<Point> points){
        int a=(int)Math.Round(h*v.width),b=(int)Math.Round(h*v.height);Rectangle box=Rectangle.Empty;
        if(Math.Min(a,b)<40||points.Count>20)return box;
        foreach(Point site in points){
            double best=.815;Rectangle loc=Rectangle.Empty;
            for(int dy=-4;dy<=4;dy++)for(int dx=-4;dx<=4;dx++){
                int x=site.X-a/2+dx,y=site.Y-b/2+dy;double fit=score(v,x,y,a,b,false);
                if(fit>best){best=fit;loc=new Rectangle(x,y,a,b);}
            }
            if(loc.IsEmpty||score(v,loc.X,loc.Y,a,b,true)<0)continue;
            if(!box.IsEmpty&&(Math.Abs(loc.X-box.X)>.3*a||Math.Abs(loc.Y-box.Y)>.3*b))return Rectangle.Empty;
            box=loc;
        }return box;
    }
    void run(){
        views=new View[]{new View(Console.ReadLine()),new View(Console.ReadLine())};Console.WriteLine("ready");double last=-1;
        for(int i=0;i<48;i++){
            string line=Console.ReadLine();if(line==null)return;if(line.Length>1000000)throw new InvalidDataException();
            string[] s=line.Split(' ');int width=int.Parse(s[0]),height=int.Parse(s[1]);double at=double.Parse(s[2]),dt=at-last;
            if(i==0){w=width;h=height;if(w<80||h<80||w>1280||h>720)throw new InvalidDataException();
                rgb=new byte[(3*w+4)*h];gray=new byte[w*h];seen=new bool[w*h];pool=new int[w*h];}
            if(w!=width||h!=height||!(at>=0&&at<4000)||(i>0&&!(dt>0&&dt<=240))){Console.WriteLine("stop");return;}
            decode(s[3]);List<Point> proposals=sites();Rectangle[] boxes={match(views[0],proposals),match(views[1],proposals)};
            if(boxes[0].IntersectsWith(boxes[1]))boxes[0]=boxes[1]=Rectangle.Empty;
            string[] answers={"-","-"};
            for(int j=0;j<2;j++){
                View v=views[j];Rectangle b=boxes[j];int dx=b.X-v.x,dy=b.Y-v.y;double d=.55*Math.Min(b.Width,b.Height);
                if(!b.IsEmpty&&v.held&&dt>=12&&dt<=180&&dx*dx+dy*dy<=d*d)
                    answers[j]=String.Join(",",new int[]{norm(b.X,w),norm(b.Y,h),norm(b.Right,w),norm(b.Bottom,h)});
                v.held=!b.IsEmpty;v.x=b.X;v.y=b.Y;
            }last=at;Console.WriteLine(String.Join(" ",answers));
        }
    }
    static int norm(int v,int n){return (int)Math.Round(1000.0*v/n);}
    static void Main(){System.Threading.Thread.CurrentThread.CurrentCulture=CultureInfo.InvariantCulture;new FixedViews().run();}
}
