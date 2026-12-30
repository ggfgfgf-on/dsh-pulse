using System;
using System.Linq;

sealed partial class ProgramMachine {
    sealed class TrackGroup {
        internal readonly FastColors Detector;internal readonly byte[] Pixels;
        internal readonly System.Collections.Generic.List<Probe> Rows=new System.Collections.Generic.List<Probe>();
        internal TrackGroup(Probe p){
            Detector=new FastColors(new[]{p.Shade},new[]{p.Shape},false,true,true,true);
            Pixels=new byte[4*p.Box.Width*p.Box.Height];
        }
    }
    sealed class CurrentHit {internal double X,Y,W,H;internal string Signature;}
    readonly System.Collections.Generic.List<TrackGroup> groups=new System.Collections.Generic.List<TrackGroup>();int scanCount;
    void AttachTrack(Probe p){
        var g=groups.FirstOrDefault(x=>x.Rows[0].Box==p.Box&&x.Rows[0].Shade==p.Shade&&x.Rows[0].Shape==p.Shape);
        if(g==null){g=new TrackGroup(p);groups.Add(g);}g.Rows.Add(p);
    }
    static double AppearanceGap(string a,string b){
        if(a==null||b==null||a.Length!=b.Length)return 0;
        int total=0;for(int i=0;i<a.Length;i++){int x=a[i],y=b[i];total+=Math.Abs((x>=97?x-87:x-48)-(y>=97?y-87:y-48));}
        return (double)total/Math.Max(1,a.Length);
    }
    static void Miss(Probe p,string reason){
        p.Found=false;p.Why=reason;p.Confirm=0;p.Margin=0;p.RecheckSignature=null;
        if(p.Segment!=0&&(reason=="crossing"||reason=="ambiguous"||reason=="overflow"||reason=="boundary"))p.Occluded=true;
    }
    double Cost(Probe p,CurrentHit hit,int at,bool sole){
        bool first=p.Segment==0,free=first&&!p.HasPin;double dt=Math.Max(1,at-p.LastHit);
        if(free)return sole?12:10000;
        bool expired=!first&&dt>480;
        if(expired&&!p.HasPin&&!sole)return 10000;
        // Recent innovation governs how far a velocity estimate is useful.
        // Shape evidence is compared with both the previous and the first
        // clean observation; later frames cannot drift the reference forever.
        double horizon=Math.Max(28,130-3*p.Jitter);
        double forecast=Math.Min(horizon,dt)/1000.0;
        double tx=first||expired&&p.HasPin?p.PinX:p.X+forecast*p.Vx,ty=first||expired&&p.HasPin?p.PinY:p.Y+forecast*p.Vy;
        if(!first&&!expired&&p.Miss==0&&p.Stable>=3&&p.Jitter<=12){
            // Bounded acceleration only orders observed candidates; never emit a forecast.
            double t=.5*forecast*forecast;
            tx+=Math.Max(-8,Math.Min(8,p.AccelX*t));ty+=Math.Max(-8,Math.Min(8,p.AccelY*t));
        }
        if(p.Confirm>0&&at-p.RecheckAt<=Math.Min(ContinuityMs,Math.Max(150,Tick*2))){
            tx=.4*tx+.6*p.AwaitX;ty=.4*ty+.6*p.AwaitY;
        }
        double x=(hit.X-tx)*image.Width/1000,y=(hit.Y-ty)*image.Height/1000;
        double distance=Math.Sqrt(x*x+y*y);
        double shape=first?0:Math.Abs(hit.W-p.W)+Math.Abs(hit.H-p.H);
        double texture=first?0:AppearanceGap(p.Signature,hit.Signature);
        if(!first&&p.Appearance!=null){
            double reference=AppearanceGap(p.Appearance,hit.Signature);
            double size=Math.Abs(hit.W-p.BaseW)+Math.Abs(hit.H-p.BaseH);
            if(reference>4.5||size>Math.Max(42,p.BaseW+p.BaseH)){p.DriftBlocks++;return 10000;}
            texture=Math.Max(texture,reference*.75);shape=Math.Max(shape,size*.65);
        }
        if(expired&&sole&&!p.HasPin)return 38+Math.Min(35,shape*.45+texture*6);
        double radius=first||expired?98:Math.Min(178,30+dt*.85+(Math.Abs(p.Dx)+Math.Abs(p.Dy))*.18);
        if(distance>radius||!first&&!expired&&(shape>Math.Max(50,p.W+p.H)||texture>4))return 10000;
        return 72*distance/radius+Math.Min(45,shape*.55+texture*6);
    }
    // At most eight tracks and ten blobs. Assign all hypotheses together, with
    // an explicit unmatched choice for each. Neither row order nor predictions
    // may synthesize a current observation.
    // A replacement must be feasible for the whole frame. Compute the cost
    // of forbidding each selected edge via forward and backward mask tables.
    static int[] Assign(double[,] cost,out double[] separation){
        int n=cost.GetLength(0),m=cost.GetLength(1),width=1<<m;
        var choice=new int[n,width];var tail=new double[n+1,width];
        for(int i=n-1;i>=0;i--)for(int mask=0;mask<width;mask++){
            double best=94+tail[i+1,mask];int pick=-1;
            for(int j=0;j<m;j++){
                int bit=1<<j;if((mask&bit)!=0||cost[i,j]>=94)continue;
                double v=cost[i,j]+tail[i+1,mask|bit];if(v<best){best=v;pick=j;}
            }
            tail[i,mask]=best;choice[i,mask]=pick;
        }
        var prefix=Enumerable.Repeat(double.PositiveInfinity,width).ToArray();prefix[0]=0;
        var next=new double[width];var picks=new int[n];separation=new double[n];int used=0;
        for(int i=0;i<n;i++){
            int k=choice[i,used];picks[i]=k;if(k>=0)used|=1<<k;
            double other=double.PositiveInfinity;
            for(int mask=0;mask<width;mask++)next[mask]=prefix[mask]+94;
            for(int mask=0;mask<width;mask++){
                if(double.IsInfinity(prefix[mask]))continue;
                if(k>=0)other=Math.Min(other,prefix[mask]+94+tail[i+1,mask]);
                for(int j=0;j<m;j++){
                    int bit=1<<j;if((mask&bit)!=0||cost[i,j]>=94)continue;
                    double score=prefix[mask]+cost[i,j];next[mask|bit]=Math.Min(next[mask|bit],score);
                    if(j!=k)other=Math.Min(other,score+tail[i+1,mask|bit]);
                }
            }
            separation[i]=Math.Max(0,other-tail[0,0]);var swap=prefix;prefix=next;next=swap;
        }
        return picks;
    }
    int ContinuityMs {get{return Math.Min(Gap,Math.Min(480,Math.Max(180,2*Math.Max(Tick,spacing))));}}
    void StartAssociations(int at){
        foreach(var g in groups){
            Test();var r=g.Rows[0].Box;var data=g.Pixels;FastColors.Item[] unused;
            for(int j=0;j<r.Height;j++)System.Buffer.BlockCopy(image.ColorData,4*((j+r.Top)*image.Width+r.Left),data,4*j*r.Width,4*r.Width);
            string issue=g.Detector.Analyze(data,r.Width,r.Height,at,out unused);scanCount++;
            if(issue!=null)throw new Fault("track-"+issue);
            var candidates=g.Detector.Blobs.Select(b=>new CurrentHit{
                X=(r.Left*1000.0+(b.box[0]+b.box[2])*.5*r.Width)/image.Width,
                Y=(r.Top*1000.0+(b.box[1]+b.box[3])*.5*r.Height)/image.Height,
                W=(b.box[2]-b.box[0])*r.Width/1000.0,H=(b.box[3]-b.box[1])*r.Height/1000.0,Signature=b.detail+b.shade}).ToArray();
            // A stalled source may skip an entire crossing. Never carry an
            // actionable lock or velocity through a blind interval.
            foreach(var p in g.Rows)if(p.Segment>0&&p.Miss==0&&at-p.LastHit>ContinuityMs){
                p.LongGaps++;p.Occluded=true;p.Confirm=0;p.RecheckSignature=null;
                p.Vx=p.Vy=p.AccelX=p.AccelY=p.Dx=p.Dy=0;
            }
            int n=g.Rows.Count,m=candidates.Length;var costs=new double[n,m];
            for(int i=0;i<n;i++)for(int j=0;j<m;j++)costs[i,j]=Cost(g.Rows[i],candidates[j],at,m==1);
            double[] margins;var match=Assign(costs,out margins);
            for(int i=0;i<n;i++){
                var p=g.Rows[i];p.Count=m;p.Found=false;p.Margin=0;int k=match[i];
                if(g.Detector.Overflow||m==0||g.Detector.Boundary&&(!p.HasPin&&p.Segment==0||Limit>0)){
                    Miss(p,g.Detector.Overflow?"overflow":g.Detector.Boundary?"boundary":"missing");continue;
                }
                if(k<0){Miss(p,"ambiguous");continue;}
                var h=candidates[k];double score=costs[i,k],margin=p.Margin=margins[i];
                // A merged blob must not inherit either identity solely by row order.
                if(m<n)for(int j=0;j<n;j++)if(j!=i&&costs[j,k]<72&&costs[j,k]-score<25)margin=0;
                if(margin<(p.Occluded?15:9)){Miss(p,"ambiguous");continue;}p.Margin=margin;
                if(p.Segment!=0&&(p.Miss>0||p.Occluded)){
                    double shift=Math.Abs(p.AwaitX-h.X)*image.Width/1000+Math.Abs(p.AwaitY-h.Y)*image.Height/1000;
                    p.RecoveryNeed=p.Occluded||at-p.LastHit>350?3:2;
                    double step=Math.Max(24,Math.Min(76,(at-p.RecheckAt)*.75));
                    if(p.Confirm==0||at-p.RecheckAt>ContinuityMs||shift>step||AppearanceGap(p.RecheckSignature,h.Signature)>3)p.Confirm=1;
                    else p.Confirm++;
                    p.RecheckAt=at;p.RecheckSignature=h.Signature;
                    p.AwaitX=h.X;p.AwaitY=h.Y;
                    if(p.Confirm<p.RecoveryNeed){p.Rechecks++;p.Why="rechecking";continue;}
                }
                p.NextW=h.W;p.NextH=h.H;p.NextSignature=h.Signature;
                p.Confidence=Math.Max(1,Math.Min(100,100-.67*score-Math.Max(0,24-margin)));
                if(p.Miss>0||p.State<0)p.Confidence=Math.Min(60,p.Confidence);
                p.Confirm=0;p.RecheckSignature=null;p.Why=null;
                p.Found=true;p.CandidateX=h.X;p.CandidateY=h.Y;
            }
        }
    }
    void CheckAssociations(){
        var tracks=probes.Values.Where(t=>t.Kind=="track"&&t.Found).ToArray();
        for(int i=0;i<tracks.Length;i++)for(int j=0;j<i;j++){
            var a=tracks[i];var b=tracks[j];if(a.Shade!=b.Shade)continue;
            double x=(a.CandidateX-b.CandidateX)*image.Width/1000,y=(a.CandidateY-b.CandidateY)*image.Height/1000;
            double dx=a.State==1&&b.State==1?x-(a.X-b.X)*image.Width/1000:0;
            double dy=a.State==1&&b.State==1?y-(a.Y-b.Y)*image.Height/1000:0;
            double t=Math.Max(0,Math.Min(1,(x*dx+y*dy)/Math.Max(1,dx*dx+dy*dy)));
            if(Math.Abs(x-dx*t)<Math.Max(5,.38*(a.NextW+b.NextW))&&Math.Abs(y-dy*t)<Math.Max(5,.38*(a.NextH+b.NextH))){
                Miss(a,"crossing");Miss(b,"crossing");a.Crossings++;b.Crossings++;
            }
        }
        foreach(var p in tracks)if(p.Found){
            if(p.Miss>0&&p.Segment!=0)p.Reacquired++;
            if(p.Miss>0||p.Segment==0){
                p.Segment++;p.Jitter=0;p.Continued=1;p.LockStreak=0;
                p.Appearance=p.NextSignature;p.BaseW=p.NextW;p.BaseH=p.NextH;
            }else{
                p.Continued++;double dt=Math.Min(.13,Math.Max(0,Now-p.LastHit)/1000.0);
                double rx=(p.CandidateX-p.X-p.Vx*dt)*image.Width/1000;
                double ry=(p.CandidateY-p.Y-p.Vy*dt)*image.Height/1000;
                p.Jitter=.75*p.Jitter+.25*Math.Min(64,Math.Sqrt(rx*rx+ry*ry));
                if(p.Jitter>6)p.Adjusted++;
            }
            p.Occluded=false;
            p.W=p.NextW;p.H=p.NextH;p.Signature=p.NextSignature;
        }
    }

}
