using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;

// Detail is acquired at the same PrintWindow call as the ordinary story frame.
// Only the signed-in panel can opt in. No secondary capture is made during review.
sealed partial class Surface {
    internal object MotionWindow(){
        Check();using(var p=Process.GetProcessById(pid))return new{pid,birth=p.StartTime.ToUniversalTime().Ticks.ToString(),window=hwnd.ToInt64().ToString()};
    }
    internal Bitmap StoryPixels(){
        Bitmap frame=null;
        try{PaintStory(ref frame);return frame;}catch{if(frame!=null)frame.Dispose();throw;}
    }
    // A scratch bitmap belongs to exactly one reviewed window and stage. The
    // consumer takes a private pixel snapshot before the next call can paint.
    long PaintStory(ref Bitmap frame){
        Check();Rect r;
        if(!GetClientRect(hwnd,out r)||r.w<20||r.h<20||r.w>8192||r.h>8192||r.w*(long)r.h>9000000)
            throw new InvalidOperationException("detail-size");
        bool reuse=frame!=null;
        if(!reuse)frame=new Bitmap(r.w,r.h,PixelFormat.Format32bppRgb);
        else if(frame.Width!=r.w||frame.Height!=r.h)throw new InvalidOperationException("geometry");
        long taken;
        using(var g=Graphics.FromImage(frame)){
            if(reuse)g.Clear(Color.Black); // A partial paint must never reveal the preceding frame.
            IntPtr dc=g.GetHdc();
            try{taken=Stopwatch.GetTimestamp();if(!PrintWindow(hwnd,dc,3))throw new InvalidOperationException("capture");}
            finally{g.ReleaseHdc(dc);}
        }
        Check();Rect now;
        if(!GetClientRect(hwnd,out now)||r.w!=now.w||r.h!=now.h)throw new InvalidOperationException("geometry");
        return taken;
    }
}

// Immutable 16-row bands are shared by consecutive native frames. No image
// hashing or approximate equality: even a one-pixel text change must survive.
sealed class StoryDetail {
    const int Band=16,Capacity=64*1024*1024;
    [System.Runtime.InteropServices.DllImport("msvcrt.dll",CallingConvention=System.Runtime.InteropServices.CallingConvention.Cdecl)]
    static extern int memcmp(byte[] a,byte[] b,UIntPtr size);
    readonly List<byte[]> allocated=new List<byte[]>();
    byte[][] previous;byte[] scratch;
    public int width,height,bytes,omitted;
    public byte[][] Capture(Bitmap frame){
        if(width==0){
            width=frame.Width;height=frame.Height;scratch=new byte[width*4*Band];
        }
        if(frame.Width!=width || frame.Height!=height)throw new InvalidOperationException("size");
        int checkpoint=allocated.Count,priorBytes=bytes;
        var bands=new byte[(height+Band-1)/Band][];
        var data=frame.LockBits(new Rectangle(0,0,width,height),ImageLockMode.ReadOnly,PixelFormat.Format32bppRgb);
        try{
            if(data.Stride!=width*4)throw new InvalidOperationException("stride");
            for(int k=0;k<bands.Length;k++){
                int y=k*Band,n=Math.Min(Band,height-y)*data.Stride;
                System.Runtime.InteropServices.Marshal.Copy(IntPtr.Add(data.Scan0,y*data.Stride),scratch,0,n);
                if(previous!=null && memcmp(previous[k],scratch,(UIntPtr)n)==0){bands[k]=previous[k];continue;}
                if(bytes+n>Capacity){
                    for(int i=checkpoint;i<allocated.Count;i++)Array.Clear(allocated[i],0,allocated[i].Length);
                    allocated.RemoveRange(checkpoint,allocated.Count-checkpoint);bytes=priorBytes;omitted++;return null;
                }
                bands[k]=new byte[n];Buffer.BlockCopy(scratch,0,bands[k],0,n);
                allocated.Add(bands[k]);bytes+=n;
            }
            previous=bands;return bands;
        }finally{frame.UnlockBits(data);}
    }
    public void Retain(StoryClip.Shot[] chosen){
        previous=null;if(scratch!=null)Array.Clear(scratch,0,scratch.Length);scratch=null;
        var keep=new HashSet<byte[]>();
        if(chosen!=null)foreach(var s in chosen)if(s.bands!=null)foreach(var band in s.bands)keep.Add(band);
        foreach(var block in allocated)if(!keep.Contains(block))Array.Clear(block,0,block.Length);
        allocated.Clear();allocated.AddRange(keep);
    }
    // Inspect mode only: keep 16 local luminance patches from the already authorized
    // full-size frame, never another window read. 3.3 MiB at the 125-frame limit.
    public byte[] Patches(byte[][] bands){
        if(bands==null || width<208 || height<160)return null;
        var raw=new byte[16*48*36];int next=0;
        for(int slot=0;slot<16;slot++){
            int x=(2*(slot%4)+1)*width/8-24,top=(2*(slot/4)+1)*height/8-18;
            for(int y=top;y<top+36;y++){
                var line=bands[y/Band];int p=((y%Band)*width+x)*4;
                for(int k=0;k<48;k++,p+=4)raw[next++]=(byte)((29*line[p]+150*line[p+1]+77*line[p+2]+128)>>8);
            }
        }
        return raw;
    }
    public byte[] Crop(byte[][] bands,int[] box){
        if(bands==null || box.Length!=4)throw new InvalidOperationException("missing");
        int x=box[0],y=box[1],w=box[2]-x,h=box[3]-y;
        if(x<0 || y<0 || w<1 || h<1 || w>1024 || h>720 || x+w>width || y+h>height)throw new ArgumentOutOfRangeException();
        using(var image=new Bitmap(w,h,PixelFormat.Format32bppRgb)){
            var output=image.LockBits(new Rectangle(0,0,w,h),ImageLockMode.WriteOnly,PixelFormat.Format32bppRgb);
            try{
                for(int j=0;j<h;j++){
                    int row=y+j,offset=(row%Band*width+x)*4;
                    System.Runtime.InteropServices.Marshal.Copy(bands[row/Band],offset,IntPtr.Add(output.Scan0,j*output.Stride),w*4);
                }
            }finally{image.UnlockBits(output);}
            using(var stream=new MemoryStream()){image.Save(stream,ImageFormat.Png);return stream.ToArray();}
        }
    }
}

// A bounded clip. Track mode can stream JPEG batches to the private local worker.
// Only requested sheets, individual cells and crops become model attachments.
sealed partial class StoryClip {
    public const int Duration=2000, Lifetime=60000, Limit=6;
    const int Period=16, ByteBudget=32*1024*1024;
    public readonly int epoch;
    public readonly string token;
    public readonly Surface target;
    public readonly double origin;
    public readonly StoryDetail detail;
    public readonly bool audio,track,inspect,motion,journal;
    internal int Priority;
    public string review;
    public double expires;
    public volatile bool cancelled;
    public sealed class Shot {
        internal double at,ready; internal int[] grid; internal byte[] image;
        internal bool extra;internal byte[][] bands;
        internal int blink,location;internal bool reused,scored;
        internal int fine;internal int[] changeRegion;
        internal int Importance {get{return Math.Max(blink,fine);}}
        internal byte[] texture;
        internal void Release(){
            if(texture!=null)Array.Clear(texture,0,texture.Length);texture=null;
            if(image!=null)Array.Clear(image,0,image.Length);image=null;grid=null;bands=null;
        }
    }
    public sealed class Board {
        public Shot[] cells,history; public byte[] sheet;
        public int count,reusedFrames,candidates,previews,bytes,width,height;public double last,gap;
        public bool trimmed;public StoryDetail detail;
        public void Clear(){
            if(detail!=null)detail.Retain(null);
            foreach(var s in history??cells)s.Release();
            history=null;
            Array.Clear(sheet,0,sheet.Length);
        }
    }
    readonly List<Shot> previews=new List<Shot>();
    internal static double Now(){return Stopwatch.GetTimestamp()*(1000.0/Stopwatch.Frequency);}
    public StoryClip(int id,string source,Surface window,bool highRes,bool withAudio,bool withTrack=false,bool compare=false,bool continuous=false,bool paired=false,long secondsMs=0,long maxCells=0,bool untilFinish=false){
        wide=untilFinish || secondsMs!=0 || maxCells!=0;
        if(wide && (secondsMs<0 || secondsMs>SafeInteger || secondsMs%1000!=0 || untilFinish!=(secondsMs==0) ||
            maxCells<1 || maxCells>SafeInteger || highRes || withAudio || withTrack || compare || continuous || paired))
            throw new ArgumentException("overview");
        durationMs=wide?secondsMs:Duration;cellLimit=wide?maxCells:Limit;
        if(wide && (untilFinish || secondsMs>SinglePageMs || maxCells>PageCells))sequence=new PageStore();
        detail=highRes?new StoryDetail():null;audio=withAudio;track=withTrack;
        inspect=compare && highRes && withTrack;
        motion=continuous&&withTrack;journal=motion&&paired;
        epoch=id;token=source;target=window;origin=Now();
    }
    public void Preview(int[] grid,double at){
        if(wide || cancelled || grid==null || at<origin || at>=origin+Duration)return;
        lock(previews)previews.Add(new Shot{at=at-origin,grid=grid});
    }
    static byte[] Encode(Bitmap bmp,ImageFormat type){
        using(var mem=new MemoryStream()){bmp.Save(mem,type);return mem.ToArray();}
    }
    // A fingerprint is a ranking hint, never proof of equal pixels. One scratch
    // frame per recording avoids re-encoding a stationary window. Shots own
    // their bytes: discarding a candidate/page must not zero the next one.
    internal sealed class StoryEncoder : IDisposable {
        [System.Runtime.InteropServices.DllImport("msvcrt.dll",CallingConvention=System.Runtime.InteropServices.CallingConvention.Cdecl)]
        static extern int memcmp(IntPtr previous,IntPtr current,UIntPtr length);
        int[] pixels,band,grid,counts,peaks,soft,signs;double[] touched;byte[] jpeg;
        int width,height,cols,rows;
        internal int Priority;

        // Compare authorized preview pixels before resizing or JPEG. An 8px
        // tile identifies a change; its 3x3 neighbourhood distinguishes a
        // small indicator from a scroll. Retain only a ranking and a hint.
        void Update(IntPtr src,IntPtr previous,Shot s){
            Array.Clear(counts,0,counts.Length);Array.Clear(peaks,0,peaks.Length);
            Array.Clear(soft,0,soft.Length);Array.Clear(signs,0,signs.Length);
            for(int top=0;top<height;top+=8){
                int offset=top*width,n=width*Math.Min(8,height-top);
                IntPtr start=IntPtr.Add(src,offset*4);
                if(memcmp(IntPtr.Add(previous,offset*4),start,(UIntPtr)(n*4))==0)continue;
                System.Runtime.InteropServices.Marshal.Copy(start,band,0,n);
                int row=top/8*cols;
                for(int i=0;i<n;i++){
                    int old=pixels[offset+i],value=band[i];if(old==value)continue;
                    pixels[offset+i]=value;
                    int change=Difference(old,value);if(change<6)continue;
                    int b=row+(i%width)/8;
                    if(change<32){
                        // A subtle patch must change coherently across neighbours.
                        // Scattered noise or a full-window fade gets no priority.
                        int delta=((value>>8)&255)-((old>>8)&255);
                        if(Math.Abs(delta)>=14){soft[b]++;signs[b]+=Math.Sign(delta);}
                        continue;
                    }
                    counts[b]++;if(change>peaks[b])peaks[b]=change;
                }
            }
            int best=-1;
            for(int k=0;k<counts.Length;k++){
                bool subtle=counts[k]<3;
                if(subtle&&soft[k]<3)continue;
                int x=k%cols,y=k/cols,near=0,faint=0,polarity=0;
                for(int j=Math.Max(0,y-1);j<=Math.Min(rows-1,y+1);j++)
                    for(int i=Math.Max(0,x-1);i<=Math.Min(cols-1,x+1);i++){
                        int at=j*cols+i;near+=counts[at];faint+=soft[at];polarity+=signs[at];
                    }
                if(subtle){
                    if(near>4||faint<12||faint>224||Math.Abs(polarity)*5<faint*4)continue;
                    near=faint;
                }
                bool repeat=touched[k]>0&&s.at+1-touched[k]<350;
                touched[k]=s.at+1;
                if(repeat||near<8||near>320)continue;
                int cx=Math.Min(width-1,x*8+4),cy=Math.Min(height-1,y*8+4);
                int region=1+cx*4/width+4*(cy*4/height);
                int score=(subtle?12+Math.Min(16,soft[k]):peaks[k]+Math.Min(32,counts[k]))+(region==Priority?512:0);
                if(score>s.fine){s.fine=score;best=k;}
            }
            if(best<0)return;
            int left=best%cols*8,topY=best/cols*8;
            s.changeRegion=new[]{Math.Max(0,left-20)*1000/width,Math.Max(0,topY-20)*1000/height,
                Math.Min(1000,((left+28)*1000+width-1)/width),Math.Min(1000,((topY+28)*1000+height-1)/height)};
        }
        internal Shot Read(Bitmap frame,double at,double ready){
            int w=frame.Width,h=frame.Height;
            if(pixels==null){
                width=w;height=h;pixels=new int[checked(w*h)];band=new int[8*w];
                cols=(w+7)/8;rows=(h+7)/8;counts=new int[cols*rows];peaks=new int[counts.Length];touched=new double[counts.Length];
                soft=new int[counts.Length];signs=new int[counts.Length];
            }
            if(w!=width||h!=height)throw new InvalidOperationException("size");
            var s=new Shot{at=at,ready=ready};
            var bits=frame.LockBits(new Rectangle(0,0,w,h),ImageLockMode.ReadOnly,PixelFormat.Format32bppArgb);
            try{
                if(bits.Stride!=4*w)throw new InvalidOperationException("stride");
                if(jpeg==null)System.Runtime.InteropServices.Marshal.Copy(bits.Scan0,pixels,0,pixels.Length);
                else{
                    var pin=System.Runtime.InteropServices.GCHandle.Alloc(pixels,System.Runtime.InteropServices.GCHandleType.Pinned);
                    try{
                        IntPtr old=pin.AddrOfPinnedObject();
                        s.reused=memcmp(old,bits.Scan0,(UIntPtr)(4*pixels.Length))==0;
                        if(!s.reused)Update(bits.Scan0,old,s);
                    }finally{pin.Free();}
                }
            }finally{frame.UnlockBits(bits);}
            if(!s.reused){
                if(jpeg!=null)Array.Clear(jpeg,0,jpeg.Length);
                jpeg=Encode(frame,ImageFormat.Jpeg);grid=Pixels.Fingerprint(frame);
            }
            s.grid=grid;s.image=(byte[])jpeg.Clone();return s;
        }
        public void Dispose(){
            if(pixels!=null)Array.Clear(pixels,0,pixels.Length);
            if(band!=null)Array.Clear(band,0,band.Length);
            if(jpeg!=null)Array.Clear(jpeg,0,jpeg.Length);
            pixels=band=grid=counts=peaks=soft=signs=null;touched=null;jpeg=null;
        }
    }

    // A flash can be absent in both neighbouring regular previews. Score this
    // separately from ordinary motion and downweight near-duplicate pixels.
    static int Difference(int a,int b){
        int sum=Math.Abs((a&255)-(b&255))+Math.Abs(((a>>8)&255)-((b>>8)&255))+Math.Abs(((a>>16)&255)-((b>>16)&255));
        return Math.Max(0,sum/3-12);
    }
    internal static Shot[] Select(List<Shot> frames,Shot[] regular){
        if(frames.Count==0)throw new InvalidOperationException();
        var first=frames[0];var last=frames[frames.Count-1];
        var anchors=new List<Shot>{first};
        anchors.AddRange(regular.Where(q=>q.at>first.at && q.at<last.at).OrderBy(q=>q.at));anchors.Add(last);
        int n=first.grid.Length;var scores=new int[frames.Count][];int right=1;
        for(int j=0;j<frames.Count;j++){
            var s=frames[j];while(right<anchors.Count-1 && anchors[right].at<s.at)right++;
            var a=anchors[right-1].grid;var b=anchors[right].grid;
            var row=scores[j]=new int[n];
            for(int k=0;k<n;k++)row[k]=Math.Min(Difference(s.grid[k],a[k]),Difference(s.grid[k],b[k]));
        }
        Returns.Score(frames);Returns.SuppressLoops(frames);
        var path=Activity(frames);var used=new List<int>();
        var keep=new List<Shot>();
        for(int pass=0;pass<2;pass++){
            // Reserve room for a before/after view. If there is no transient,
            // pick changes by distance to the frames already in the sheet.
            if(pass==1){
                keep.Add(first);
                if(last!=first && (keep.Count>1 || last.fine>0 || Pixels.Delta(first.grid,last.grid)>0))keep.Add(last);
                for(int j=0;j<frames.Count;j++){
                    var s=frames[j];var row=scores[j];
                    for(int k=0;k<n;k++)row[k]=Difference(s.grid[k],first.grid[k]);
                    foreach(var seen in keep)for(int k=0;k<n;k++)row[k]=Math.Min(row[k],Difference(s.grid[k],seen.grid[k]));
                }
            }
            while(keep.Count<(pass==0?Limit-2:Limit)){
                int best=-1;double peak=0;
                for(int j=0;j<scores.Length;j++){
                    if(used.Contains(j))continue;
                    int sum=0;foreach(int d in scores[j])sum+=d;
                    double distance=Math.Min(path[j],path[path.Length-1]-path[j]);
                    foreach(int k in used)distance=Math.Min(distance,Math.Abs(path[j]-path[k]));
                    // Preserve preview-relative novelty, but spread the remaining
                    // slots over actual activity rather than repeating one burst.
                    double score=Math.Sqrt(sum)*(1+Math.Min(.5,Math.Sqrt(distance)/32));
                    if(pass==0 && keep.Count<2 && j+1<frames.Count && frames[j].Importance>0)score+=2048+frames[j].Importance;
                    if(score>peak){best=j;peak=score;}
                }
                if(best<0)break;
                var picked=frames[best];picked.extra=pass==0;keep.Add(picked);used.Add(best);
                for(int j=0;j<frames.Count;j++){
                    if(pass==0 && Math.Abs(frames[j].at-picked.at)>96)continue;
                    int[] row=scores[j];
                    for(int k=0;k<n;k++)row[k]=Math.Min(row[k],Difference(frames[j].grid[k],picked.grid[k]));
                }
            }
        }
        return keep.Distinct().OrderBy(s=>s.at).ToArray();
    }
    internal static byte[] Compose(Shot[] cells,int width,int height,string[] sound=null,string subtitle="",int[][] path=null,string review=null){
        int cols=cells.Length<=2?cells.Length:cells.Length<=4?2:3;
        int rows=(cells.Length+cols-1)/cols;
        double fit=Math.Min((1140.0/cols)/width,((900.0/rows)-42)/height);
        int iw=Math.Max(1,(int)(width*fit)),ih=Math.Max(1,(int)(height*fit));
        int cw=Math.Max(iw,260)+12,ch=ih+42;
        int extra=path!=null && cw*cols<680?34:0;
        using(var sheet=new Bitmap(cw*cols+12,ch*rows+58+extra,PixelFormat.Format24bppRgb))
        using(var g=Graphics.FromImage(sheet))
        using(var header=new Font("Microsoft YaHei UI",16,FontStyle.Bold,GraphicsUnit.Pixel))
        using(var label=new Font("Microsoft YaHei UI",14,FontStyle.Regular,GraphicsUnit.Pixel))
        using(var mint=new SolidBrush(Color.FromArgb(115,234,209)))
        using(var white=new SolidBrush(Color.FromArgb(240,245,251))){
            g.Clear(Color.FromArgb(19,34,52));g.InterpolationMode=InterpolationMode.HighQualityBicubic;
            g.TextRenderingHint=System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
            string caption="Pulse   /   历史回看    ·    "+cells.Length+" 格";
            if(path!=null){
                g.DrawString(review??"历史轨迹   /   仅按外观",header,white,14,12);
                g.DrawString(subtitle,label,mint,extra==0?240:14,extra==0?13:37);
            }
            else if(sound==null)g.DrawString(caption,header,white,14,12);
            else{
                var tag="历史分镜 · "+cells.Length+" 格";
                float end=14+g.MeasureString(tag,header).Width;
                g.DrawString(tag,header,white,14,12);
                g.DrawString(subtitle,label,mint,end+8,13);
            }
            for(int j=0;j<cells.Length;j++){
                int x=12+j%cols*cw,y=44+extra+j/cols*ch;
                var cell=cells[j];
                string text=String.Format("#{0:00}     +{1:0} ms     {2}",j+1,cell.at,cell.extra?"变化候选":"参考帧");
                if(sound!=null && sound[j].Length>0)text=String.Format("#{0:00}   +{1:0} ms   {2}",j+1,cell.at,sound[j]);
                if(path!=null)text=String.Format("#{0:00}   +{1:0} ms   {2}",j+1,cell.at,sound[j]);
                g.DrawString(text,label,cell.extra?mint:white,x,y+4);
                using(var stream=new MemoryStream(cell.image,false))using(var image=Image.FromStream(stream)){
                    int left=x+(cw-12-iw)/2,top=y+30;
                    g.DrawImage(image,left,top,iw,ih);
                    if(path!=null && path[j].Length==4){
                        int[] r=path[j];
                        int x1=left+r[0]*iw/1000,y1=top+r[1]*ih/1000;
                        int w=Math.Max(1,(r[2]-r[0])*iw/1000),h=Math.Max(1,(r[3]-r[1])*ih/1000);
                        using(var shadow=new Pen(Color.FromArgb(15,30,50),5))g.DrawRectangle(shadow,x1,y1,w,h);
                        using(var outline=new Pen(Color.FromArgb(255,211,75),2))g.DrawRectangle(outline,x1,y1,w,h);
                    }
                }
            }
            return Encode(sheet,ImageFormat.Png);
        }
    }
    void Check(){if(cancelled)throw new OperationCanceledException();}
    // Both short clips and multi-page recordings use the same capture clock.
    // A page break does not restart the clock or loosen the window binding.
    void Capture(Func<Shot,int,int,bool> accept){
        int width=0,height=0;
        using(var encoder=new StoryEncoder{Priority=Priority})
        using(var wake=new AutoResetEvent(false)){
            PreviewAlarm alarm=null;
            try{
                try{alarm=new PreviewAlarm(()=>wake.Set());}catch(NotSupportedException){}
                for(long tick=0;!finishing && (durationMs==0 || tick<durationMs/Period);tick++){
                    Check();double wait=origin+tick*Period-Now();
                    if(wait>0){
                        if(alarm!=null && alarm.Arm(wait))wake.WaitOne(40);
                        else Thread.Sleep(Math.Max(1,(int)Math.Ceiling(wait)));
                    }
                    Check();double at=Now()-origin;
                    if(finishing || (durationMs!=0 && at>=durationMs))break;
                    tick=Math.Max(tick,(long)(at/Period));
                    using(var raw=detail==null?null:target.StoryPixels())
                    using(var frame=raw==null?target.Grab():PreviewSize(raw)){
                        Check();double ready=Now()-origin;
                        if(durationMs!=0 && ready>durationMs)break;
                        if(width!=0 && (width!=frame.Width || height!=frame.Height))throw new InvalidOperationException("size");
                        width=frame.Width;height=frame.Height;
                        var shot=encoder.Read(frame,at,ready);
                        if(detail!=null)shot.bands=detail.Capture(raw);
                        if(inspect)shot.texture=detail.Patches(shot.bands);
                        if(!accept(shot,width,height)){shot.Release();break;}
                        StorySample(shot);
                    }
                }
            }finally{if(alarm!=null)alarm.Shutdown();}
        }
        Check();target.Check();
    }
    public Board Record(){
        if(sequence!=null)throw new InvalidOperationException("Use RecordPages for a paged recording");
        var frames=new List<Shot>();int bytes=0,width=0,height=0;double gap=0;
        var overview=wide?new Overview(frames):null;int count=0,reused=0;
        bool trimmed=false;Board result=null;
        try {
            Capture((shot,w,h)=>{
                if(!wide && bytes+shot.image.Length>ByteBudget){trimmed=true;return false;}
                width=w;height=h;
                if(frames.Count>0)gap=Math.Max(gap,shot.at-frames.Last().at);
                count++;if(shot.reused)reused++;
                if(wide){overview.Add(shot);bytes=overview.bytes;}
                else {bytes+=shot.image.Length;frames.Add(shot);}
                return true;
            });
            Shot[] regular;lock(previews)regular=previews.ToArray();
            var chosen=wide?SelectWide(frames,(int)cellLimit):Select(frames,regular);Check();
            // Preserve the final observation even if it looks like the first one.
            if(track && chosen.Last()!=frames.Last()){
                chosen=chosen.Take(Limit-1).Concat(new[]{frames.Last()}).ToArray();
            }
            byte[] sheet=wide?ComposeWide(chosen,width,height):Compose(chosen,width,height);Check();
            result=new Board{sheet=sheet,cells=chosen,history=track?frames.ToArray():null,
                count=count,reusedFrames=reused,candidates=frames.Count,previews=regular.Length,bytes=bytes,detail=detail,
                width=width,height=height,last=frames.Last().at,gap=gap,trimmed=trimmed};
            return result;
        }finally{
            if(detail!=null)detail.Retain(result==null?null:result.cells);
            foreach(var f in frames){
                if(result==null || (!track && !result.cells.Contains(f)))f.Release();
                else {f.grid=null;if(!result.cells.Contains(f))f.bands=null;}
            }
            lock(previews)previews.Clear();
        }
    }
    static Bitmap PreviewSize(Bitmap raw){
        double scale=Math.Min(1.0,Math.Min(1024.0/raw.Width,720.0/raw.Height));
        return new Bitmap(raw,(int)(raw.Width*scale),(int)(raw.Height*scale));
    }
    partial void StorySample(Shot s);
}

sealed partial class Studio {
    StoryClip story;
    StoryClip.Board board;
    bool storyWorking;
    string storyNote;long noteUntil;
    void StoryNotice(string message){
        storyNote=message;noteUntil=time.ElapsedMilliseconds+4600;StoryStatus();
    }
    partial void DropStory(){
        if(story!=null){story.cancelled=true;if(story.sequence!=null)story.sequence.Dispose();}
        if(board!=null)board.Clear();
        bool hadStory=story!=null;
        story=null;board=null;lastStatus=0;
        if(hadStory)StoryNotice("分镜已清除");
    }
    partial void TracePreview(int[] grid,double acquired);
    partial void StoryPreview(int[] grid,double acquired,int generation){
        TracePreview(grid,acquired);
        if(story!=null && board==null && generation==story.epoch)story.Preview(grid,acquired);
    }
    partial void StoryStatus(){
        if(story!=null && story.expires>0 && StoryClip.Now()>=story.expires){DropStory();StoryNotice("历史分镜已过期");return;}
        bool note=story==null && time.ElapsedMilliseconds<noteUntil;
        string label=story==null?null:story.detail!=null?(story.audio?"局部＋应用声":"局部分镜"):(story.audio?"分镜＋应用声":"分镜");
        if(story!=null && story.wide)label="长分镜 "+(story.durationMs/1000)+"秒";
        if(story!=null && story.track)label="轨迹"+(story.detail!=null?"＋局部":"")+(story.audio?"＋应用声":"");
        if(story!=null && story.inspect)label="外观复核";
        if(story!=null && story.motion)label=story.review??(story.journal?"连续 · 待核记录":"连续外观");
        string status=note?storyNote:story==null?null:board==null?
            label+"采集 · Esc 停止":
            (board.trimmed?"已截短":label)+" "+board.cells.Length+" 格 · "+(int)Math.Ceiling((story.expires-StoryClip.Now())/1000)+"秒";
        if(story!=null && story.sequence!=null){
            status="分镜 "+story.sequence.Count+" 页 · "+(story.expires==0?
                (story.finishing?"收尾中":((long)((StoryClip.Now()-story.origin)/1000))+"秒 · Esc 停止"):
                (int)Math.Ceiling((story.expires-StoryClip.Now())/1000)+"秒后清除");
        }
        if(board!=null && story.detail!=null && board.cells.Any(c=>c.bands==null))
            status=label+" 原图 "+board.cells.Count(c=>c.bands!=null)+"/"+board.cells.Length+" · "+(int)Math.Ceiling((story.expires-StoryClip.Now())/1000)+"秒";
        if(status==null){
            if(title.Text!="Pulse    实时操控"){title.Text="Pulse    实时操控";title.Font=titleFont;title.ForeColor=dark;}
        }else{
            if(titleFont==null)titleFont=title.Font;
            title.Font=Font;title.Text=status;title.ForeColor=accent;
        }
    }
    Font titleFont;
    void StoryError(int stamp,string source,string text){
        if(stamp==id && story==null){StoryNotice("分镜未完成 · 请检查预览");info.Text=text;}
        Send(new{kind="story-error",id=stamp,source,message=text});
    }
    async void RecordStory(StoryClip clip){
        storyWorking=true;
        try{
            if(clip.sequence!=null){
                await Task.Run(()=>clip.RecordPages(Send));
                if(clip!=story || clip.epoch!=id || clip.cancelled || closing || win!=clip.target)return;
                win.Check();clip.expires=StoryClip.Now()+StoryClip.Lifetime;
                Send(new{kind="story-complete",id,source=clip.token,pages=clip.sequence.Count,expires=clip.expires});
                StoryStatus();return;
            }
            var result=await Task.Run(()=>clip.Record());
            if(clip!=story || clip.epoch!=id || clip.cancelled || closing || win!=clip.target){result.Clear();return;}
            board=result;win.Check();clip.expires=StoryClip.Now()+StoryClip.Lifetime;
            var cells=board.cells.Select((s,i)=>new{cell=i+1,atMs=Math.Round(s.at,2),readyMs=Math.Round(s.ready,2),
                role=s.extra?"change":"context",s.changeRegion,hasDetail=s.bands!=null,
                sample=board.history==null?(int?)null:Array.IndexOf(board.history,s)+1}).ToArray();
            var raw=clip.detail;
            Send(new{kind="story-ready",id,source=clip.token,cells,clip.durationMs,clip.cellLimit,board.count,board.reusedFrames,board.candidates,board.previews,board.bytes,board.width,board.height,
                detail=raw==null?null:new{raw.width,raw.height,raw.omitted,raw.bytes},
                board.trimmed,inspect=clip.inspect,lastMs=Math.Round(board.last,2),maxGapMs=Math.Round(board.gap,2),expires=clip.expires});
            StoryStatus();
        }catch(Exception){
            if(story==clip){DropStory();StoryError(id,clip.token,clip.sequence!=null?
                "连续分镜已中止，请检查窗口与本机临时存储。":"分镜已中止，请检查窗口。局部模式要求客户区不超过 900 万像素；也可用 /pulse story 仅看画面。");}
        }finally{storyWorking=false;}
    }
    async void SendPage(StoryClip clip,int page,int cell,string nonce){
        byte[] bytes=null;
        try{
            bytes=await Task.Run(()=>clip.sequence.Image(page,cell));
            if(story!=clip || clip.cancelled || closing || id!=clip.epoch || win!=clip.target)return;
            if(clip.expires>0 && StoryClip.Now()>=clip.expires){DropStory();return;}
            win.Check();Send(new{kind="story-image",id,source=clip.token,nonce,page,cell,encoded=Convert.ToBase64String(bytes)});
        }catch(Exception){
            if(story==clip){DropStory();StoryError(clip.epoch,clip.token,"分镜页不可用，已停止。请重新选择窗口。");}
        }finally{if(bytes!=null)Array.Clear(bytes,0,bytes.Length);}
    }
    partial void StoryRequest(Dictionary<string,object> data){
        string kind=(string)data["kind"],source=(string)data["source"];int stamp=Convert.ToInt32(data["id"]);
        if(kind=="story-drop"){
            if(story!=null && source==story.token){
                bool expired=story.expires>0 && StoryClip.Now()>=story.expires-100;
                DropStory();if(expired)StoryNotice("历史分镜已过期");
            }
            return;
        }
        if(stamp!=id || !online || !useClock || win==null || identityPreview.Checked || closing){
            StoryError(stamp,source,"分镜需要普通采样预览，请重新选择窗口并退出记录核对模式。");return;
        }
        try{
            win.Check();
            if(kind=="story-prepare"){
                if(storyWorking){StoryError(id,source,"上段分镜正在收尾，请稍后重试。");return;}
                Send(new{kind="story-approved",id,source,binding=win.AudioOwner()});return;
            }
            if(kind=="story-start"){
                if(storyWorking){StoryError(id,source,"上段分镜正在收尾，请稍后重试。");return;}
                DropStory();story=new StoryClip(id,source,win,
                    data.ContainsKey("detail") && (bool)data["detail"],data.ContainsKey("audio") && (bool)data["audio"],
                    data.ContainsKey("track") && (bool)data["track"],data.ContainsKey("inspect") && (bool)data["inspect"],
                    data.ContainsKey("motion") && (bool)data["motion"],data.ContainsKey("journal") && (bool)data["journal"],
                    data.ContainsKey("durationMs")?Convert.ToInt64(data["durationMs"]):0,
                    data.ContainsKey("cellLimit")?Convert.ToInt64(data["cellLimit"]):0,
                    data.ContainsKey("untilFinish") && (bool)data["untilFinish"]);
                if(data.ContainsKey("priority")){
                    int region=Convert.ToInt32(data["priority"]);
                    if(region<1||region>16)throw new ArgumentException("priority");
                    story.Priority=region;
                }
                StoryStatus();
                if(data.ContainsKey("journal") && (bool)data["journal"])
                    Send(new{kind="story-started",id,source,origin=story.origin,owner=win.MotionWindow()});
                else Send(new{kind="story-started",id,source,origin=story.origin});
                RecordStory(story);return;
            }
            if(story!=null && story.token==source && story.sequence!=null){
                if(kind=="story-finish"){story.finishing=true;return;}
                if(kind!="story-fetch" || data.ContainsKey("box") || data.ContainsKey("trace") ||
                    (story.expires>0 && StoryClip.Now()>=story.expires))throw new InvalidOperationException();
                SendPage(story,Convert.ToInt32(data["page"]),Convert.ToInt32(data["cell"]),(string)data["nonce"]);return;
            }
            if((kind!="story-fetch" && kind!="story-batch" && kind!="story-texture") || story==null || story.token!=source || board==null || StoryClip.Now()>=story.expires){
                StoryError(stamp,source,"分镜已失效。请重新预览并带原选项采集，联合复核请保留 motion api 和应用名称。");return;
            }
            if(kind=="story-texture"){
                if(!story.inspect || board.history==null)throw new InvalidOperationException();
                int first=Convert.ToInt32(data["sample"]);
                if(first<1||first>board.history.Length)throw new ArgumentOutOfRangeException();
                var rows=board.history.Skip(first-1).Take(8).Select(s=>new{atMs=Math.Round(s.at,2),
                    readyMs=Math.Round(s.ready,2),texture=s.texture==null?null:Convert.ToBase64String(s.texture)}).ToArray();
                Send(new{kind="story-texture",id,source,nonce=(string)data["nonce"],sample=first,rows});return;
            }
            if(kind=="story-batch"){
                if(board.history==null)throw new InvalidOperationException();
                int first=Convert.ToInt32(data["sample"]),bytes=0;
                if(first<1 || first>board.history.Length)throw new ArgumentOutOfRangeException();
                var rows=new List<object>();
                for(int i=first-1;i<board.history.Length && rows.Count<12;i++){
                    var shot=board.history[i];
                    if(rows.Count!=0 && bytes+shot.image.Length>768*1024)break;
                    rows.Add(new{atMs=Math.Round(shot.at,2),readyMs=Math.Round(shot.ready,2),
                        jpeg=Convert.ToBase64String(shot.image)});
                    bytes+=shot.image.Length;
                }
                Send(new{kind="story-batch",id,source,nonce=(string)data["nonce"],sample=first,rows});return;
            }
            int cell=Convert.ToInt32(data["cell"]);
            if(cell<0 || cell>board.cells.Length)throw new ArgumentOutOfRangeException();
            bool crop=data.ContainsKey("box");
            if(data.ContainsKey("trace")){
                if(board.history==null || cell!=0 || crop)throw new InvalidOperationException();
                var boxes=((System.Collections.IEnumerable)data["trace"]).Cast<object>().Select(row=>
                    ((System.Collections.IEnumerable)row).Cast<object>().Select(Convert.ToInt32).ToArray()).ToArray();
                var labels=((System.Collections.IEnumerable)data["labels"]).Cast<object>().Select(v=>(string)v).ToArray();
                if(boxes.Length!=board.cells.Length || labels.Length!=board.cells.Length)throw new InvalidOperationException();
                string mode=null;
                if(data.ContainsKey("motion") && (bool)data["motion"]){
                    bool conflict=data.ContainsKey("conflict") && (bool)data["conflict"];
                    mode=story.journal?(conflict?"历史候选 / 记录冲突":"历史候选 / 已比记录"):"历史候选 / 连续外观";
                    story.review=story.journal?(conflict?"连续 · 记录冲突":"连续 · 已比记录"):"连续外观";
                }
                byte[] rendered=StoryClip.Compose(board.cells,board.width,board.height,labels,(string)data["summary"],boxes,mode);
                try{Send(new{kind="story-image",id,source,cell,trace=true,nonce=(string)data["nonce"],encoded=Convert.ToBase64String(rendered)});}
                finally{Array.Clear(rendered,0,rendered.Length);}
                return;
            }
            if(cell==0 && story.audio && data.ContainsKey("markers")){
                var labels=((System.Collections.IEnumerable)data["markers"]).Cast<object>().Select(v=>(string)v).ToArray();
                if(labels.Length!=board.cells.Length)throw new InvalidOperationException();
                var tagged=StoryClip.Compose(board.cells,board.width,board.height,labels,(string)data["subtitle"]);
                Array.Clear(board.sheet,0,board.sheet.Length);board.sheet=tagged;
            }
            byte[] image;
            if(crop){
                var box=((System.Collections.IEnumerable)data["box"]).Cast<object>().Select(v=>Convert.ToInt32(v)).ToArray();
                image=board.detail.Crop(board.cells[cell-1].bands,box);
            }else image=cell==0?board.sheet:board.cells[cell-1].image;
            try{Send(new{kind="story-image",id,source,cell,crop,nonce=(string)data["nonce"],encoded=Convert.ToBase64String(image)});}
            finally{if(crop)Array.Clear(image,0,image.Length);}
        }catch(Exception){DropStory();StoryError(stamp,source,"所选预览不可用，已停止分镜。");}
    }
}
