using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.Drawing.Drawing2D;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;

// The host receives only the reduced picture. Native client coordinates are
// recovered from that exact capture and checked against the unchanged geometry.
sealed class CanvasPixels {
    internal readonly int Width,Height,ClientWidth,ClientHeight;
    internal readonly string Id=Guid.NewGuid().ToString("N");
    internal readonly int[] ColorData;
    internal readonly long Taken=System.Diagnostics.Stopwatch.GetTimestamp();
    internal long Age {get{return (System.Diagnostics.Stopwatch.GetTimestamp()-Taken)*1000/System.Diagnostics.Stopwatch.Frequency;}}
    // An independently acquired, byte-identical PNG has a new timestamp.
    // Pixel arrays are immutable after construction.
    internal CanvasPixels(CanvasPixels copy){
        ClientWidth=copy.ClientWidth;ClientHeight=copy.ClientHeight;
        Width=copy.Width;Height=copy.Height;ColorData=copy.ColorData;
    }
    internal CanvasPixels(CanvasPixels prior,byte[] bytes,int[] edits){
        Width=ClientWidth=prior.Width;Height=ClientHeight=prior.Height;
        ColorData=(int[])prior.ColorData.Clone();int from=0;
        for(int i=0;i<edits.Length;i+=2){
            Buffer.BlockCopy(bytes,from,ColorData,edits[i],edits[i+1]);from+=edits[i+1];
        }
    }
    internal CanvasPixels(CanvasPixels prior,byte[] span,int offset){
        Width=ClientWidth=prior.Width;Height=ClientHeight=prior.Height;
        ColorData=(int[])prior.ColorData.Clone();Buffer.BlockCopy(span,0,ColorData,offset,span.Length);
    }
    // Direct3D staging surfaces and trusted raw providers can reuse their buffer.
    // Take a private copy before handing pixels to a temporal rule.
    internal CanvasPixels(int[] owned,int width,int height,long captured=0){
        if(captured>0)Taken=Math.Min(Taken,captured);
        if(width<20||height<20||width>1280||height>900||owned==null||owned.Length!=width*height)throw new ArgumentException("geometry");
        Width=ClientWidth=width;Height=ClientHeight=height;ColorData=owned;
    }
    internal CanvasPixels(int[] owned,CanvasPixels calibration,long taken)
        :this(owned,calibration.Width,calibration.Height,taken){
        ClientWidth=calibration.ClientWidth;ClientHeight=calibration.ClientHeight;
    }
    internal CanvasPixels(byte[] bgrx,int width,int height,long captured=0){
        if(captured>0)Taken=Math.Min(Taken,captured);
        if(width<20||height<20||width>1280||height>900||bgrx==null||bgrx.Length!=4*width*height)throw new ArgumentException("geometry");
        Width=ClientWidth=width;Height=ClientHeight=height;ColorData=new int[width*height];
        Buffer.BlockCopy(bgrx,0,ColorData,0,bgrx.Length);
    }
    internal CanvasPixels(Bitmap client,long captured=0){
        if(captured>0)Taken=Math.Min(Taken,captured);
        ClientWidth=client.Width;ClientHeight=client.Height;
        double scale=Math.Min(1.0,Math.Min(1280.0/client.Width,900.0/client.Height));
        Width=(int)(client.Width*scale);Height=(int)(client.Height*scale);
        if(Math.Min(Width,Height)<20)throw new InvalidOperationException("画面区域太窄。");
        ColorData=new int[Width*Height];
        // StoryPixels and opaque PNGs can be copied without a second bitmap.
        if(scale==1){
            var format=client.PixelFormat;
            if(format==PixelFormat.Format32bppRgb||format==PixelFormat.Format24bppRgb){
                CopyPixels(client,PixelFormat.Format32bppRgb);return;
            }
            if(format==PixelFormat.Format32bppArgb){
                CopyPixels(client,format);
                int i=0;while(i<ColorData.Length&&(uint)ColorData[i]>=0xff000000u)i++;
                if(i==ColorData.Length)return;
            }
        }
        using(var reduced=new Bitmap(Width,Height,PixelFormat.Format32bppRgb)){
            using(var g=Graphics.FromImage(reduced)){
                g.InterpolationMode=InterpolationMode.HighQualityBilinear;g.DrawImage(client,0,0,Width,Height);
            }
            CopyPixels(reduced,PixelFormat.Format32bppRgb);
        }
    }
    void CopyPixels(Bitmap source,PixelFormat format){
        var data=source.LockBits(new Rectangle(0,0,Width,Height),ImageLockMode.ReadOnly,format);
        try{
            if(data.Stride==Width*4)Marshal.Copy(data.Scan0,ColorData,0,ColorData.Length);
            else for(int i=0;i<Height;i++)Marshal.Copy(IntPtr.Add(data.Scan0,i*data.Stride),ColorData,i*Width,Width);
        }finally{source.UnlockBits(data);}
    }
    internal Bitmap Image(){
        var result=new Bitmap(Width,Height,PixelFormat.Format32bppRgb);
        var data=result.LockBits(new Rectangle(0,0,Width,Height),ImageLockMode.WriteOnly,PixelFormat.Format32bppRgb);
        try{for(int i=0;i<Height;i++)Marshal.Copy(ColorData,i*Width,IntPtr.Add(data.Scan0,i*data.Stride),Width);}
        finally{result.UnlockBits(data);}return result;
    }
    internal string Jpeg(){
        using(var image=Image())using(var stream=new MemoryStream()){
            image.Save(stream,ImageFormat.Jpeg);return Convert.ToBase64String(stream.ToArray());
        }
    }
    internal bool SameSize(CanvasPixels b){return ClientWidth==b.ClientWidth&&ClientHeight==b.ClientHeight;}
    internal int[] Box(Rectangle r){
        return new[]{1000*r.Left/Width,1000*r.Top/Height,(1000*r.Right+Width-1)/Width,(1000*r.Bottom+Height-1)/Height};
    }
    internal Rectangle Area(object raw,bool target){
        var values=new List<int>();var parts=raw as System.Collections.IEnumerable;
        if(parts==null)throw new ArgumentException();
        foreach(var n in parts){if(!(n is int)||(int)n<0||(int)n>1000||values.Count>=4)throw new ArgumentException();values.Add((int)n);}
        if(values.Count!=4)throw new ArgumentException();
        var r=Rectangle.FromLTRB(values[0]*Width/1000,values[1]*Height/1000,(values[2]*Width+999)/1000,(values[3]*Height+999)/1000);
        if(r.Width<12||r.Height<12||r.Width>(target?300:720)||r.Height>(target?240:540)||r.Width*r.Height>Width*Height/2)
            throw new ArgumentException("标记过小或过大，请框选独立图案和局部反馈。");
        return r;
    }
    internal Point ClientPoint(int x,int y){return new Point((int)((x+.5)*ClientWidth/Width),(int)((y+.5)*ClientHeight/Height));}
    internal static int Gap(int left,int right){
        if(left==right)return 0;
        return Math.Max(Math.Abs((left&255)-(right&255)),Math.Max(Math.Abs(((left>>8)&255)-((right>>8)&255)),Math.Abs(((left>>16)&255)-((right>>16)&255))));
    }
    // Skip equal runs in immutable snapshots. A changed group is always
    // rechecked pixel by pixel, including its first and last columns.
    internal static int EqualPrefix(int[] a,int i,int[] b,int j,int count){
        int k=0;
        while(k<=count-4&&a[i+k]==b[j+k]&&a[i+k+1]==b[j+k+1]&&
            a[i+k+2]==b[j+k+2]&&a[i+k+3]==b[j+k+3])k+=4;
        while(k<count&&a[i+k]==b[j+k])k++;
        return k;
    }
    internal double Change(CanvasPixels other,Rectangle r){
        if(!SameSize(other))throw new InvalidOperationException("窗口尺寸已变，请重新取图。");
        return ChangeAt(other,r,Point.Empty);
    }
    internal double ChangeAt(CanvasPixels other,Rectangle r,Point origin){
        if(!new Rectangle(origin,new Size(other.Width,other.Height)).Contains(r))throw new ArgumentException("crop");
        if(ReferenceEquals(ColorData,other.ColorData)&&origin.IsEmpty)return 0;
        int changed=0;var a=ColorData;var b=other.ColorData;
        for(int y=r.Top;y<r.Bottom;y++){
            int i=y*Width+r.Left,end=i+r.Width,j=(y-origin.Y)*other.Width+r.Left-origin.X;
            if(r.Width>=64&&a[i]==b[j]){
                int skip=EqualPrefix(a,i,b,j,r.Width);i+=skip;j+=skip;
            }
            for(;i<end;i++,j++)if(a[i]!=b[j]&&Gap(a[i],b[j])>=26)changed++;
        }
        return (double)changed/(r.Width*r.Height);
    }
}

sealed class CanvasPatch {
    internal readonly string Id=Guid.NewGuid().ToString("N"),Label;
    internal readonly Rectangle Seed,Feedback;
    internal bool Used;
    readonly int width,height,clientWidth,clientHeight;
    readonly int[] glyph,offsets,colors;readonly int contrastAt=-1;
    internal CanvasPatch(CanvasPixels seed,string label,Rectangle region,Rectangle feedback){
        Label=label;Seed=region;Feedback=feedback;width=seed.Width;height=seed.Height;clientWidth=seed.ClientWidth;clientHeight=seed.ClientHeight;
        int w=Seed.Width,h=Seed.Height;glyph=new int[w*h];
        for(int i=0;i<h;i++)Array.Copy(seed.ColorData,(region.Top+i)*width+region.Left,glyph,i*w,w);
        // Sample both sides of spatially distributed edges before comparing all pixels.
        var probes=new List<int>();
        for(int j=0;j<4;j++)for(int i=0;i<4;i++){
            int a=0,b=0,best=0;
            for(int y=j*h/4;y<Math.Min(h-1,(j+1)*h/4);y++)for(int x=i*w/4;x<Math.Min(w-1,(i+1)*w/4);x++){
                int p=y*w+x;int right=CanvasPixels.Gap(glyph[p],glyph[p+1]),down=CanvasPixels.Gap(glyph[p],glyph[p+w]);
                if(Math.Max(right,down)>best){a=p;b=right>down?p+1:p+w;best=Math.Max(right,down);}
            }
            if(best>=36){probes.Add(a);probes.Add(b);}
        }
        if(probes.Count<10)throw new ArgumentException("目标缺少可区分的边缘，请包含完整图案。");
        offsets=probes.Select(v=>v/w*width+v%w).ToArray();colors=probes.Select(v=>glyph[v]).ToArray();
        int contrast=48;
        for(int i=0;i<colors.Length;i+=2){
            int d=CanvasPixels.Gap(colors[i],colors[i+1]);if(d>contrast){contrast=d;contrastAt=i;}
        }
    }
    internal Bitmap Original(){
        var image=new Bitmap(Seed.Width,Seed.Height,PixelFormat.Format32bppRgb);
        var data=image.LockBits(new Rectangle(0,0,Seed.Width,Seed.Height),ImageLockMode.WriteOnly,PixelFormat.Format32bppRgb);
        try{for(int y=0;y<Seed.Height;y++)Marshal.Copy(glyph,y*Seed.Width,IntPtr.Add(data.Scan0,y*data.Stride),Seed.Width);}
        finally{image.UnlockBits(data);}return image;
    }
    internal Rectangle ResultArea(Rectangle match){
        if(!Seed.Contains(Feedback))return Feedback;
        var area=Feedback;area.Offset(match.Left-Seed.Left,match.Top-Seed.Top);return area;
    }
    internal string Find(CanvasPixels image,Func<bool> live,out Rectangle result){
        result=Rectangle.Empty;
        if(Used)return "spent";
        if(image.ClientWidth!=clientWidth||image.ClientHeight!=clientHeight)return "resized";
        int w=Seed.Width,h=Seed.Height,best=Int32.MaxValue,work=0;var pixels=image.ColorData;
        // Two high-contrast edge pairs cannot each be flat if at most one
        // sample may miss. Keep the full check for every other position.
        int second=-1;
        if(contrastAt>=0)for(int i=0;i<colors.Length;i+=2)if(i!=contrastAt&&CanvasPixels.Gap(colors[i],colors[i+1])>48){second=i;break;}
        for(int y=0;y<=height-h;y++){
            if((y&7)==0&&!live())throw new OperationCanceledException();
            for(int x=0;x<=width-w;x++){
                int at=y*width+x,miss=0;
                if(second>=0&&pixels[at+offsets[contrastAt]]==pixels[at+offsets[contrastAt+1]]&&
                    pixels[at+offsets[second]]==pixels[at+offsets[second+1]])continue;
                for(int n=0;n<offsets.Length;n++){
                    if(CanvasPixels.Gap(colors[n],pixels[at+offsets[n]])>24&&++miss>1)break;
                }
                if(miss>1)continue;
                int total=0,large=0;bool bad=false;
                for(int yy=0;yy<h&&!bad;yy++){
                    if((work+=w)>8000000){result=Rectangle.Empty;return "ambiguous";}
                    for(int xx=0;xx<w;xx++){
                        int d=CanvasPixels.Gap(glyph[yy*w+xx],pixels[at+yy*width+xx]);total+=d;
                        if(total>8*w*h||d>40&&++large*40>w*h){bad=true;break;}
                    }
                }
                if(bad)continue;
                if(!result.IsEmpty&&(Math.Abs(x-result.X)>2||Math.Abs(y-result.Y)>2)){result=Rectangle.Empty;return "ambiguous";}
                if(total<best){best=total;result=new Rectangle(x,y,w,h);}
            }
        }
        return result.IsEmpty?"missing":"candidate";
    }
}
