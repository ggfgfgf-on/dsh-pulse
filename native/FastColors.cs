using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

// A bounded, single-pass color search. Only one description per hue is allowed.
// This object belongs to one observation, never to the process or the window.
internal sealed class FastColors {
    internal sealed class Item {
        public int slot,segment;
        public int[] region;
        public string state;
    }
    internal sealed class Blob {public int[] box;public string shade,detail;}
    internal readonly List<Blob> Blobs=new List<Blob>();
    internal readonly bool Gather;
    internal bool Overflow {get;private set;}
    internal bool Boundary {get;private set;}
    sealed class Track {
        internal string shape;
        internal Rectangle last,initial,next,pending;
        internal int count,segment;
        internal bool paused,clipped;
        internal double seen;
        internal byte[] signature;
    }
    static readonly string[] names={"red","orange","yellow","green","cyan","blue","purple","pink"};
    readonly byte[] slots=new byte[8];
    readonly Track[] tracks;
    byte[] rgb,mask,scene;
    int[] queue;
    int width,height;
    double previous=-1;
    readonly bool snapshot,guardEdges,detailed;
    internal bool Screened {get;private set;}
    // A read-only track can alternate between two real capture areas.
    // The parent measures every interval; the full detector still checks
    // its original scene, but intervals spent tracking a crop are not gaps.
    internal void ResumeArea(bool moved){
        if(!Gather)throw new InvalidOperationException();
        previous=-1;if(moved)scene=null;
    }
    internal FastColors(string[] colors,string[] shapes,bool snapshot=false,bool guardEdges=false,bool gather=false,bool detailed=false){
        if(detailed&&!gather)throw new ArgumentException();this.detailed=detailed;
        Gather=gather;if(gather&&(colors.Length!=1||snapshot))throw new ArgumentException();
        this.snapshot=snapshot;this.guardEdges=guardEdges;
        if(colors.Length<1||colors.Length>8||colors.Length!=shapes.Length)throw new ArgumentException();
        tracks=new Track[colors.Length];
        for(int i=0;i<colors.Length;i++){
            int hue=Array.IndexOf(names,colors[i]);string shape=shapes[i];
            if(hue<0||slots[hue]!=0||(shape!="circle"&&shape!="square"&&shape!="rect"&&shape!="any"))throw new ArgumentException();
            slots[hue]=(byte)(i+1);tracks[i]=new Track{shape=shape};
        }
    }
    void Allocate(int w,int h){
        if(w<20||h<20||w>640||h>400)throw new ArgumentException();
        width=w;height=h;rgb=new byte[w*h*4];mask=new byte[w*h];queue=new int[w*h];
    }
    internal string Observe(Bitmap image,double stamp,out Item[] items){
        items=null;
        if(width==0)Allocate(image.Width,image.Height);
        if(image.Width!=width||image.Height!=height)return "geometry";
        var data=image.LockBits(new Rectangle(0,0,width,height),ImageLockMode.ReadOnly,PixelFormat.Format32bppRgb);
        try{
            if(data.Stride==width*4)Marshal.Copy(data.Scan0,rgb,0,rgb.Length);
            else for(int y=0;y<height;y++)Marshal.Copy(IntPtr.Add(data.Scan0,y*data.Stride),rgb,y*width*4,width*4);
        }finally{image.UnlockBits(data);}
        return Analyze(rgb,width,height,stamp,out items);
    }
    internal string Analyze(byte[] pixels,int w,int h,double stamp,out Item[] items){
        items=null;
        if(width==0)Allocate(w,h);
        if(w!=width||h!=height||pixels.Length!=w*h*4)return "geometry";
        if(Double.IsNaN(stamp)||Double.IsInfinity(stamp)||stamp<0||previous>=0&&(stamp<=previous||!snapshot&&stamp-previous>240))return "gap";
        previous=stamp;
        if(SceneChanged(pixels))return "scene";
        if(Gather){Blobs.Clear();Overflow=Boundary=false;}
        foreach(var t in tracks){t.count=0;t.clipped=false;t.next=Rectangle.Empty;}
        int possible=0;
        for(int i=0,j=0;i<mask.Length;i++,j+=4){
            int r=pixels[j+2],g=pixels[j+1],b=pixels[j];
            int hi=Math.Max(r,Math.Max(g,b));
            if(hi<95){mask[i]=0;continue;}
            int range=hi-Math.Min(r,Math.Min(g,b));
            if(range*255<94*hi){mask[i]=0;continue;}
            int hue=r==hi?(g-b)*30/range:g==hi?60+(b-r)*30/range:120+(r-g)*30/range;
            if(hue<0)hue+=180;
            mask[i]=slots[hue<8||hue>=173?0:hue<21?1:hue<36?2:hue<81?3:hue<99?4:hue<129?5:hue<153?6:7];
            if(mask[i]!=0)possible++;
        }
        // No connected component can reach the minimum area with fewer than 75 matching pixels.
        Screened=snapshot&&possible<75;
        if(!Screened)for(int i=0;i<mask.Length;i++)if(mask[i]!=0)Component(i,mask[i],pixels);
        if(Gather)return null;
        var rows=new Item[tracks.Length];
        for(int i=0;i<tracks.Length;i++){
            var t=tracks[i];var row=rows[i]=new Item{slot=i+1,segment=t.segment};
            if(snapshot){
                row.state=t.clipped?"boundary":t.count==0?"absent":t.count>1?"ambiguous":"present";
                if(!t.clipped&&t.count==1){var r=t.next;row.region=new[]{Unit(r.Left,w),Unit(r.Top,h),Unit(r.Right,w),Unit(r.Bottom,h)};}
                continue;
            }
            if(t.segment==0&&t.count!=1)return t.count==0?"missing":"ambiguous";
            string why=Update(t,pixels,stamp);
            if(why!=null){row.state=why;continue;}
            row.segment=t.segment;row.state=t.segment==1?"following":"candidate";
            var x=t.last;row.region=new[]{Unit(x.Left,w),Unit(x.Top,h),Unit(x.Right,w),Unit(x.Bottom,h)};
        }
        items=rows;return null;
    }
    bool SceneChanged(byte[] p){
        bool first=scene==null;if(first)scene=new byte[12*8*3];int errors=0;
        for(int y=0;y<8;y++)for(int x=0;x<12;x++){
            int off=4*((2*y+1)*height/16*width+(2*x+1)*width/24),k=(y*12+x)*3;
            if(first){scene[k]=p[off];scene[k+1]=p[off+1];scene[k+2]=p[off+2];}
            else if(Math.Abs(scene[k]-p[off])>40||Math.Abs(scene[k+1]-p[off+1])>40||Math.Abs(scene[k+2]-p[off+2])>40)errors++;
        }
        return errors>40;
    }
    static int Unit(int coord,int size){return (coord*1000+size/2)/size;}
    void Add(int j,byte id,ref int n){if(mask[j]==id){mask[j]=0;queue[n++]=j;}}
    void Component(int start,byte id,byte[] pixels){
        int n=1,left=width,top=height,right=0,bottom=0;mask[start]=0;queue[0]=start;
        for(int k=0;k<n;k++){
            int j=queue[k],y=j/width,x=j-y*width;
            if(x<left)left=x;if(x>right)right=x;if(y<top)top=y;if(y>bottom)bottom=y;
            if(x>0)Add(j-1,id,ref n);if(x+1<width)Add(j+1,id,ref n);
            if(y>0)Add(j-width,id,ref n);if(y+1<height)Add(j+width,id,ref n);
        }
        int w=right-left+1,h=bottom-top+1;
        if(detailed&&n>=75&&(left==0||top==0||right==width-1||bottom==height-1)){Boundary=true;return;}
        if(guardEdges&&n>=75&&(left==0||top==0||right==width-1||bottom==height-1)){tracks[id-1].clipped=true;return;}
        if(w<14||h<14||w>280||h>280||n<.38*w*h)return;
        var obj=tracks[id-1];bool equal=w>=.81*h&&w<=1.24*h;
        if(obj.shape=="circle"||obj.shape=="square"){if(!equal)return;}
        if(obj.shape!="any"){
            int corners=0,edge=0;
            for(int i=0;i<n;i++){
                int j=queue[i],y=j/width,x=j-y*width;
                bool rimX=Math.Min(x-left,right-x)*10<w,rimY=Math.Min(y-top,bottom-y)*10<h;
                if(rimX&&rimY)corners++;if(rimX||rimY)edge++;
            }
            bool round=corners<.008*w*h&&edge>=.095*w*h&&n<.87*w*h;
            bool square=corners>=.021*w*h&&edge>=.27*w*h;
            if(obj.shape=="circle"?!round:!square)return;
        }
        if(Gather){
            if(Blobs.Count>=10||left==0||top==0||right==width-1||bottom==height-1){Overflow=true;return;}
            var q=new char[64];
            for(int v=0;v<8;v++)for(int u=0;u<8;u++){
                int x0=left+u*w/8,x1=left+(u+1)*w/8,y0=top+v*h/8,y1=top+(v+1)*h/8,light=0;
                for(int y=y0;y<y1;y++)for(int x=x0;x<x1;x++){
                    int k=4*(y*width+x);light+=pixels[k]+2*pixels[k+1]+pixels[k+2];
                }
                q[v*8+u]="0123456789abcdef"[light/(64*(x1-x0)*(y1-y0))];
            }
            Blobs.Add(new Blob{box=new[]{Unit(left,width),Unit(top,height),Unit(right+1,width),Unit(bottom+1,height)},shade=new string(q),detail=detailed?Detail(pixels,n,left,top,w,h):null});return;
        }
        obj.count++;obj.next=new Rectangle(left,top,w,h);
    }
    // Coarse hue differences plus connected fill per tile; luminance alone
    // cannot distinguish several colours with the same apparent brightness.
    string Detail(byte[] pixels,int count,int left,int top,int w,int h){
        var code=new char[48];int[] bins=new int[16],red=new int[16],blue=new int[16];
        for(int k=0;k<count;k++){
            int p=queue[k],y=p/width,x=p-y*width;
            int tile=((y-top)*4/h)*4+(x-left)*4/w,at=4*p;
            red[tile]+=pixels[at+2]-pixels[at+1];blue[tile]+=pixels[at]-pixels[at+1];bins[tile]++;
        }
        const string levels="0123456789abcdef";
        for(int i=0;i<16;i++){
            int row=i/4,col=i%4,n=Math.Max(1,bins[i]);
            int area=(((col+1)*w+3)/4-(col*w+3)/4)*(((row+1)*h+3)/4-(row*h+3)/4);
            code[3*i]=levels[(red[i]/n+256)/32];code[3*i+1]=levels[(blue[i]/n+256)/32];
            code[3*i+2]=levels[Math.Min(15,(bins[i]*15+area/2)/area)];
        }
        return new string(code);
    }
    static double Dist(Rectangle a,Rectangle b){
        int x=a.Left+a.Right-b.Left-b.Right,y=a.Top+a.Bottom-b.Top-b.Bottom;
        return Math.Sqrt(x*x+y*y)/2;
    }
    bool Matches(Track t,byte[] p){
        var b=t.next;bool init=t.signature==null;if(init)t.signature=new byte[12*12];
        int sum=0;
        for(int j=0;j<12;j++)for(int i=0;i<12;i++){
            int left=b.Left+i*b.Width/12,right=b.Left+(i+1)*b.Width/12;
            int top=b.Top+j*b.Height/12,bottom=b.Top+(j+1)*b.Height/12;
            int light=0,index=j*12+i;
            for(int y=top;y<bottom;y++)for(int x=left;x<right;x++){
                int k=4*(y*width+x);light+=p[k]+2*p[k+1]+p[k+2];
            }
            light/=4*(right-left)*(bottom-top);
            if(init)t.signature[index]=(byte)light;
            int diff=light-t.signature[index];sum+=diff*diff;
        }
        return sum<=144*28*28;
    }
    static string Pause(Track t,string why){t.paused=true;t.pending=Rectangle.Empty;return why;}
    string Update(Track t,byte[] p,double stamp){
        var b=t.next;
        if(t.segment!=0&&stamp-t.seen>1300)return Pause(t,"expired");
        if(t.count!=1)return Pause(t,t.count==0?"missing":"ambiguous");
        if(t.segment==0)t.initial=b;
        if(b.Width<t.initial.Width*.76||b.Width>t.initial.Width*1.28||b.Height<t.initial.Height*.76||b.Height>t.initial.Height*1.28||
           t.segment!=0&&Dist(b,t.last)>18+Math.Min(110,.21*(stamp-t.seen))||!Matches(t,p))return Pause(t,"different");
        if(t.paused){
            if(t.pending.IsEmpty||Dist(t.pending,b)>28){t.pending=b;return "confirming";}
            t.segment++;t.paused=false;t.pending=Rectangle.Empty;
        }
        if(t.segment==0)t.segment=1;
        t.seen=stamp;t.last=b;return null;
    }
}
