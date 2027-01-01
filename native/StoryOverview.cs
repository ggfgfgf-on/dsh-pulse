using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;

sealed partial class StoryClip {
    // One optional overview, started by the user. No raw patches, motion or audio history.
    internal const int MaxCandidates=240;
    public readonly long durationMs,cellLimit;
    public readonly bool wide;

    // Compare both the full view and the strongest 4x4 area of the 64x36 fingerprint.
    // A changed button can occupy a tiny fraction of the display.
    internal static int Change(int[] a,int[] b){
        int total=0,local=0,peak=0;
        for(int y=0;y<36;y+=4)for(int x=0;x<64;x+=4){
            int block=0;
            for(int row=y;row<y+4;row++)for(int j=row*64+x;j<row*64+x+4;j++){
                int v=Difference(a[j],b[j]);block+=v;if(v>peak)peak=v;
            }
            total+=block;if(block>local)local=block;
        }
        return total/36+local/8+peak/4;
    }

    // A short A -> B -> A in a small part of the window can be the only visible
    // feedback. Check the SAME pixels, even while other regions scroll. Keep
    // one preceding colour per grid point, never a separate set of images.
    sealed class Returns {
        readonly int[] prior=new int[64*36];
        readonly double[] since=new double[64*36],last=new double[64*36];
        internal void Observe(Shot prev,Shot next){
            int hits=0,peak=0,brief=0,high=0,peakAt=0,highAt=0;
            for(int i=0;i<prev.grid.Length;i++){
                int a=prev.grid[i],b=next.grid[i],d=Difference(a,b);
                if(d<32)continue;
                if(since[i]>0 && next.at-since[i]<=200 && Difference(prior[i],b)*4<=d){
                    // A repetitive cursor or spinner must not own every slot.
                    if(last[i]==0 || next.at-last[i]>=350){
                        if(since[i]==prev.at){hits++;if(d>peak){peak=d;peakAt=i;}}
                        else{brief++;if(d>high){high=d;highAt=i;}}
                    }
                    last[i]=next.at;
                }
                prior[i]=a;since[i]=next.at;
            }
            // Large areas go through the scene-change path. Give single-sample
            // evidence priority because no neighbouring frame can stand in.
            int single=hits>96?0:peak+Math.Min(hits,16)*3;
            int multiple=brief>96?0:(high+Math.Min(brief,16)*3)/3;
            prev.scored=true;prev.blink=Math.Max(single,multiple);
            prev.location=single>=multiple?peakAt:highAt;
        }
        internal static void SuppressLoops(List<Shot> frames){
            // A spinner looks novel on its first cycle. Revisit that provisional
            // bonus once the surrounding history is available; keep normal scores.
            foreach(var s in frames){
                if(s.blink==0)continue;
                int changes=0,k=s.location;
                for(int j=1;j<frames.Count;j++){
                    if(Math.Abs(frames[j].at-s.at)>700)continue;
                    if(Difference(frames[j-1].grid[k],frames[j].grid[k])>=32 && ++changes>=5){
                        s.blink=0;break;
                    }
                }
            }
        }
        internal static void Score(List<Shot> frames){
            var probe=new Returns();
            for(int j=1;j<frames.Count;j++)probe.Observe(frames[j-1],frames[j]);
        }
    }

    // Accumulate change, not elapsed seconds. Keep a reference while the UI
    // moves in sub-threshold increments; a single cut has bounded weight.
    static double[] Activity(List<Shot> frames){
        var path=new double[frames.Count];int anchor=0;
        for(int j=1;j<frames.Count;j++){
            int delta=Change(frames[anchor].grid,frames[j].grid);path[j]=path[j-1];
            if(delta>=8){path[j]+=Math.Sqrt(Math.Min(576,delta));anchor=j;}
        }
        return path;
    }

    // Bound the candidate pool during recording, without ending the clip just because
    // a noisy window fills the JPEG budget. Endpoints and strong brief changes survive.
    internal sealed class Overview {
        internal readonly List<Shot> frames;
        readonly Returns probe=new Returns();
        internal int bytes,reused;
        internal Overview(List<Shot> shots){frames=shots;}
        void Remove(int i){
            var old=frames[i];bytes-=old.image.Length;old.Release();frames.RemoveAt(i);
        }
        internal void Add(Shot s){
            int n=frames.Count;
            if(s.reused)reused++;
            if(n>0)probe.Observe(frames[n-1],s);
            if(n>=2){
                var prev=frames[n-2];var curr=frames[n-1];
                if(curr.Importance==0 && Change(curr.grid,s.grid)<8 && Change(prev.grid,s.grid)<8)Remove(n-1);
            }
            frames.Add(s);bytes+=s.image.Length;
            if(frames.Count<=MaxCandidates && bytes<=ByteBudget)return;
            // Drop from alternate neighbours in a batch, so each survivor is still bounded
            // by the original neighbours used to score it. Never discard the first or last.
            do{
                var cost=new List<KeyValuePair<int,double>>();
                for(int i=1;i<frames.Count-1;i++){
                    var prev=frames[i-1];var curr=frames[i];var next=frames[i+1];
                    double gap=Math.Min(curr.at-prev.at,next.at-curr.at);
                    int delta=Math.Min(Change(prev.grid,curr.grid),Change(curr.grid,next.grid));
                    cost.Add(new KeyValuePair<int,double>(i,(delta+8)*Math.Sqrt(Math.Max(1,gap))+curr.Importance*4096.0));
                }
                var drop=new HashSet<int>();
                foreach(var pair in cost.OrderBy(q=>q.Value)){
                    if(drop.Contains(pair.Key-1)||drop.Contains(pair.Key+1))continue;
                    drop.Add(pair.Key);if(drop.Count>=frames.Count/4)break;
                }
                if(drop.Count==0)throw new InvalidOperationException("overview-budget");
                foreach(int i in drop.OrderByDescending(k=>k))Remove(i);
            }while(frames.Count>MaxCandidates||bytes>ByteBudget);
        }
    }

    internal static Shot[] SelectWide(List<Shot> frames,int limit){
        if(frames.Count==0 || limit<1 || limit>PageCells)throw new ArgumentOutOfRangeException();
        if(limit==1)return new[]{frames.Last()};
        int n=frames.Count;var keep=new SortedSet<int>{0,n-1};
        var flash=new int[n];var diff=new int[n];
        if(!frames[0].scored)Returns.Score(frames);
        Returns.SuppressLoops(frames);
        var path=Activity(frames);
        for(int i=1;i<n;i++)diff[i]=Change(frames[i-1].grid,frames[i].grid);
        // Reward a state that is absent on BOTH sides, including a one-frame flash.
        for(int i=1;i<n-1;i++){
            int a=i-1,b=i+1;
            while(a>0 && frames[i].at-frames[a].at<155)a--;
            while(b<n-1 && frames[b].at-frames[i].at<155)b++;
            flash[i]=Math.Max(Math.Min(diff[i],diff[i+1]),Math.Min(Change(frames[i].grid,frames[a].grid),Change(frames[i].grid,frames[b].grid)));
        }
        if(path[n-1]==0 && frames.All(f=>f.Importance==0))return new[]{frames[n-1]};
        // Protect rare UI feedback before allocating the rest by visual travel.
        // Reserve the endpoints and leave space for persistent state changes.
        var local=Enumerable.Range(1,n-2).Where(i=>frames[i].Importance>0).OrderByDescending(i=>frames[i].Importance);
        foreach(int i in local){
            if(keep.Count>=Math.Min(limit,2+Math.Max(1,limit/3)))break;
            frames[i].extra=true;keep.Add(i);
        }
        // A brief high-contrast screen can disappear again before the next stable
        // state. Keep at most two such peaks even on a four-cell sheet.
        var peaks=Enumerable.Range(1,Math.Max(0,n-2)).Where(i=>
            Math.Min(diff[i],diff[i+1])>=240 && frames[i+1].at-frames[i-1].at<=200)
            .OrderByDescending(i=>Math.Min(diff[i],diff[i+1]));
        foreach(int i in peaks){
            if(keep.Count>=Math.Min(4+Math.Max(0,limit/3-1),limit))break;
            if(keep.Any(j=>j>0 && j<n-1 && Math.Abs(frames[j].at-frames[i].at)<160))continue;
            frames[i].extra=true;keep.Add(i);
        }
        // A discontinuous cut after a hold (seek, slide change, modal) needs both
        // sides. Limit the space used by matched edges on larger sheets.
        var jumps=Enumerable.Range(1,n-1).Where(i=>diff[i]>=240 &&
            (i<2 || diff[i-1]*4<diff[i]) && (i==n-1 || diff[i+1]*4<diff[i]))
            .OrderByDescending(i=>diff[i]);
        int budget=Math.Min(limit,2+Math.Max(2,(limit-2)/2));
        foreach(int i in jumps){
            // Some players repaint the progress bar one frame before replacing the
            // video. Use the start of a stationary hold as the clean before-view.
            int prior=i-1;
            if(i>=3 && diff[prior]<8 && frames[prior].at-frames[prior-1].at>160)prior--;
            int cost=(keep.Contains(prior)?0:1)+(keep.Contains(i)?0:1);
            if(keep.Count+cost>budget)continue;
            keep.Add(prior);keep.Add(i);
        }
        // Split the interval where a frame adds the most information. Compare with
        // temporal neighbours, not every earlier image: returning to a menu matters.
        var left=new int[n];var right=new int[n];
        int start=0;
        foreach(int end in keep){
            for(int i=start+1;i<end;i++){
                left[i]=Change(frames[start].grid,frames[i].grid);right[i]=Change(frames[end].grid,frames[i].grid);
            }
            start=end;
        }
        while(keep.Count<limit){
            int lo=0,best=-1,first=0,last=0;double high=0;
            foreach(int hi in keep){
                for(int i=lo+1;i<hi;i++){
                    double before=frames[i].at-frames[lo].at,after=frames[hi].at-frames[i].at;
                    int contrast=Math.Min(left[i],right[i]);
                    // Repeated A→B→A→B can match each endpoint exactly. Preserve an
                    // inner transition if it runs in the opposite direction.
                    if(contrast<8 && i>lo+1 && diff[i]>=8 && right[i-1]<left[i-1] && left[i]<right[i])
                        contrast=Math.Min(diff[i],right[i]);
                    if(contrast<8)continue;
                    double novelty=Math.Min(contrast,flash[i]);
                    double balance=Math.Sqrt(Math.Min(500,Math.Min(before,after))/500);
                    double travel=Math.Min(path[i]-path[lo],path[hi]-path[i]);
                    double score=Math.Sqrt(contrast)*(1+balance)+Math.Sqrt(novelty)*2.25+Math.Sqrt(travel)*2;
                    if(score>high){best=i;first=lo;last=hi;high=score;}
                }
                lo=hi;
            }
            if(best<0)break;
            frames[best].extra=true;keep.Add(best);
            for(int i=first+1;i<best;i++)right[i]=Change(frames[i].grid,frames[best].grid);
            for(int i=best+1;i<last;i++)left[i]=Change(frames[i].grid,frames[best].grid);
        }
        return keep.Select(i=>frames[i]).ToArray();
    }

    // Pack in reading order. Low-density spans get larger panels; the pixel ceiling
    // also keeps an incompressible RGB PNG below the host attachment limit.
    internal static Rectangle[] LayoutWide(Shot[] cells,int width,int height){
        const int gap=10,header=50,caption=31;int n=cells.Length;
        if(n<1||n>PageCells||width<1||height<1)throw new ArgumentOutOfRangeException();
        double ratio=width/(double)height;var weight=new double[n];
        double average=(cells[n-1].at-cells[0].at)/Math.Max(1,n-1);
        for(int i=0;i<n;i++){
            double span=(cells[Math.Min(n-1,i+1)].at-cells[Math.Max(0,i-1)].at)/(i>0&&i<n-1?2:1);
            weight[i]=Math.Min(1.8,Math.Max(.65,Math.Sqrt(span/Math.Max(1,average))));
        }
        Rectangle[] best=null;double high=double.NegativeInfinity;
        for(int rows=1;rows<=Math.Min(5,n);rows++){
            if(rows*5<n)continue;
            int rowHeight=(1000-header)/rows-caption-gap;
            var score=new double[rows+1,n+1];var back=new int[rows+1,n+1];
            for(int r=0;r<=rows;r++)for(int j=0;j<=n;j++)score[r,j]=double.NegativeInfinity;
            score[0,0]=0;
            for(int r=1;r<=rows;r++)for(int j=r;j<=n;j++){
                double importance=0;
                for(int count=1;count<=Math.Min(5,j);count++){
                    importance+=weight[j-count];int sw=(1440-gap)/count-gap;
                    int h=Math.Min(rowHeight,Math.Max(1,(int)(sw/ratio)));
                    double quality=score[r-1,j-count]+importance*Math.Log(h);
                    if(quality>score[r,j]){score[r,j]=quality;back[r,j]=count;}
                }
            }
            if(score[rows,n]<=high)continue;
            high=score[rows,n];var rowLengths=new int[rows];int end=n;
            for(int r=rows;r>0;r--){rowLengths[r-1]=back[r,end];end-=back[r,end];}
            int y=header,k=0;best=new Rectangle[n];
            foreach(int count in rowLengths){
                int sw=(1440-gap)/count-gap;int h=Math.Min(rowHeight,Math.Max(1,(int)(sw/ratio)));
                int w=Math.Max(1,Math.Min(sw,(int)(h*ratio)));int cw=Math.Max(191,w);
                int x=(1440-(cw+gap)*count+gap)/2;
                for(int j=0;j<count;j++)best[k++]=new Rectangle(x+j*(cw+gap)+(cw-w)/2,y+caption,w,h);
                y+=h+caption+gap;
            }
        }
        return best;
    }
    internal static byte[] ComposeWide(Shot[] cells,int width,int height,int pageNumber=0,long offset=0){
        var boxes=LayoutWide(cells,width,height);int margin=Math.Max(0,boxes.Min(r=>r.X)-104);
        using(var page=new Bitmap(1440-2*margin,boxes.Last().Bottom+10,PixelFormat.Format24bppRgb))
        using(var g=Graphics.FromImage(page))
        using(var title=new Font("Microsoft YaHei UI",17,FontStyle.Bold,GraphicsUnit.Pixel))
        using(var label=new Font("Microsoft YaHei UI",15,FontStyle.Regular,GraphicsUnit.Pixel))
        using(var mint=new SolidBrush(Color.FromArgb(115,234,209))){
            g.Clear(Color.FromArgb(19,34,52));g.InterpolationMode=InterpolationMode.HighQualityBicubic;
            g.TextRenderingHint=System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
            var prefix=pageNumber==0?"":"   /   P"+pageNumber;
            g.DrawString("Pulse  /  长分镜"+prefix+"   ·   "+cells.Length+" 格",title,Brushes.White,12,12);
            for(int i=0;i<cells.Length;i++){
                var b=boxes[i];b.Offset(-margin,0);var c=cells[i];
                g.DrawString(String.Format("#{0:00}   +{1:0} ms",offset+i+1,c.at),label,c.extra?mint:Brushes.White,
                    Math.Max(2,b.Left+Math.Min(0,(b.Width-172)/2)),b.Top-26);
                using(var stream=new MemoryStream(c.image,false))using(var img=Image.FromStream(stream))g.DrawImage(img,b);
            }
            return Encode(page,ImageFormat.Png);
        }
    }
}
