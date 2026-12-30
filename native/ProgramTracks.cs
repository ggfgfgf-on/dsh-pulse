using System;
using System.Linq;
using System.Drawing;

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
        // Past a crossing the last velocity could belong to either candidate.
        double forecast=p.Occluded||p.DirectionHold>0?0:Math.Min(horizon,dt)/1000.0;
        if(p.Miss>0)forecast/=1.0+p.Miss;
        double tx=first||expired&&p.HasPin?p.PinX:p.X+forecast*p.Vx,ty=first||expired&&p.HasPin?p.PinY:p.Y+forecast*p.Vy;
        if(!first&&!expired&&!p.Occluded&&p.Miss==0&&p.Stable>=3&&p.Jitter<=12){
            // Bounded acceleration only orders observed candidates; never emit a forecast.
            double t=.5*forecast*forecast;
            tx+=Math.Max(-8,Math.Min(8,p.AccelX*t));ty+=Math.Max(-8,Math.Min(8,p.AccelY*t));
        }
        if(p.Confirm>0&&at-p.RecheckAt<=Math.Min(ContinuityMs,Math.Max(150,Tick*2))){
            tx=.4*tx+.6*p.AwaitX;ty=.4*ty+.6*p.AwaitY;
        }
        double x=(hit.X-tx)*Seed.Width/1000,y=(hit.Y-ty)*Seed.Height/1000;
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
        // With one track the alternative is just the second best blob or
        // the unmatched cost. Preserve ties as zero separation.
        if(n==1){
            double first=94,second=94;int index=-1;
            for(int j=0;j<m;j++){
                double score=cost[0,j];
                if(score<first){second=first;first=score;index=j;}
                else if(score<second)second=score;
            }
            separation=new[]{index<0?0.0:second-first};return new[]{index};
        }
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
    // A local image is never pasted into an older full frame. Only a single
    // read-only track may consume one, with coordinates in the seed grid.
    Probe followProbe;FastColors smallDetector;byte[] smallBytes;CurrentHit[] localHitsNow;
    int windowWidth,windowHeight,fullAt,runLocal,fullReads,smallReads,keptLocal,localFailures,refreshes,lateLocal,foundAgain;
    bool recovering,returningFromCrop;long areaRead;string lastSwitch;
    int recentLocalMs,refreshDiscards;
    int localRetry,fullChecksDue,fullHolds,clearedLocal;
    readonly System.Collections.Generic.Dictionary<string,int> localRejects=new System.Collections.Generic.Dictionary<string,int>();
    readonly System.Collections.Generic.Queue<object> framingHistory=new System.Collections.Generic.Queue<object>();
    internal void EnableFollow(){
        Need(Limit==0&&probes.Count==1&&groups.Count==1&&groups[0].Rows.Count==1&&Anchor==null&&
            Guard==null&&Veto.Length==0&&endCheck==null&&entryCheck==null&&links.Length==0&&
            Seed.Width==Seed.ClientWidth&&Seed.Height==Seed.ClientHeight,"follow-scope");
        followProbe=groups[0].Rows[0];var b=followProbe.Box;
        Need(b.Width>=96&&b.Height>=96,"follow-geometry");
        windowWidth=Math.Min(192,Math.Max(80,b.Width/3));windowHeight=Math.Min(160,Math.Max(80,b.Height/3));
        smallDetector=new FastColors(new[]{followProbe.Shade},new[]{followProbe.Shape},false,true,true,true);
        smallBytes=new byte[4*windowWidth*windowHeight];
    }
    void FramingChange(string mode,string why){
        if(lastSwitch==mode)return;lastSwitch=mode;
        if(framingHistory.Count==16)framingHistory.Dequeue();
        framingHistory.Enqueue(new{afterFrame=Frames,ms=Now,mode,why});
    }
    int ledWindows,maxLead,edgePreventions,edgeCandidates,emptySearches,motionRefreshes,nearbyRefreshes;
    CurrentHit[] lastCompleteView;int selectedInView=-1;
    // After leaving the small viewport, a pin may be far from the last real
    // observation. Only offer a nearby return as a new read-only segment.
    bool ReturnAtEdge(Probe p,CurrentHit h,int at){
        if(p!=followProbe||Limit!=0||localHitsNow!=null||p.Miss<1||!p.HasPin||
           p.Segment==0||at-p.LastHit<=480||at-p.LastHit>1500||p.Appearance==null)return false;
        double dx=(h.X-p.X)*Seed.Width/1000,dy=(h.Y-p.Y)*Seed.Height/1000;
        return dx*dx+dy*dy<=42*42&&AppearanceGap(p.Appearance,h.Signature)<=1.5&&
            Math.Abs(p.BaseW-h.W)+Math.Abs(p.BaseH-h.H)<=Math.Max(5,.18*(p.BaseW+p.BaseH));
    }
    // Lead only the read-only viewport. Keep the last observed blob and its
    // safety margin in frame even if the target immediately reverses.
    static int ViewLead(double velocity,int extent,int span,double size,int horizon){
        double room=Math.Max(0,Math.Min(span*.22,(span-size)*.5-12));
        return (int)Math.Round(Math.Max(-room,Math.Min(room,velocity*extent*horizon/1000000.0)));
    }
    internal Rectangle? NextCrop(){
        var p=followProbe;if(p==null)return null;Test();
        // Start a full check before the next crop is likely to run past
        // the refresh deadline. This is not an interruption of the track.
        if(fullChecksDue>0){fullHolds++;FramingChange("full","verify-area");return null;}
        bool refresh=runLocal>=6||Now-fullAt+Math.Min(120,recentLocalMs)>=240;
        if(!Locked(p)||p.LockStreak<2||p.Occluded||p.Miss>0||recovering||Now-p.LastHit>ContinuityMs||
           p.W+24>windowWidth||p.H+24>windowHeight||refresh){
            if(refresh&&runLocal>0)refreshes++;
            FramingChange("full",refresh?"refresh":"search");return null;
        }
        // During a turn, or when the next read could lose the observed box,
        // search the original authorized area immediately instead of paying
        // for a doomed local read and then a second full acquisition.
        double horizonMs=Math.Min(ContinuityMs,Math.Max(Tick,recentLocalMs)+Math.Max(0,Now-p.LastHit));
        double travelX=Math.Abs(p.Vx)*Seed.Width*horizonMs/1000000.0;
        double travelY=Math.Abs(p.Vy)*Seed.Height*horizonMs/1000000.0;
        if(p.DirectionHold>0||travelX+p.Jitter*2>(windowWidth-p.W)/2-6||travelY+p.Jitter*2>(windowHeight-p.H)/2-6){
            motionRefreshes++;FramingChange("full","motion-clearance");return null;
        }
        int cx=(int)Math.Round(p.X*Seed.Width/1000),cy=(int)Math.Round(p.Y*Seed.Height/1000);
        int lead=0;
        if(p.DirectionHold==0&&p.LockStreak>=3&&p.Jitter<9&&p.Confidence>=55&&p.Margin>=15){
            int horizon=Math.Min(55,Math.Max(8,recentLocalMs+Math.Max(0,Now-p.LastHit)));
            int u=ViewLead(p.Vx,Seed.Width,windowWidth,p.W,horizon);
            int v=ViewLead(p.Vy,Seed.Height,windowHeight,p.H,horizon);
            lead=Math.Max(Math.Abs(u),Math.Abs(v));cx+=u;cy+=v;
        }
        int x=Math.Max(p.Box.Left,Math.Min(p.Box.Right-windowWidth,cx-windowWidth/2));
        int y=Math.Max(p.Box.Top,Math.Min(p.Box.Bottom-windowHeight,cy-windowHeight/2));
        // A clamped crop can put the real edge behind the velocity estimate.
        // Keep the observed box as well as a short motion allowance inside.
        double px=p.X*Seed.Width/1000,py=p.Y*Seed.Height/1000;
        double padX=Math.Max(5,.04*windowWidth)+Math.Min(10,Math.Abs(p.Dx)*Seed.Width/1000);
        double padY=Math.Max(5,.04*windowHeight)+Math.Min(10,Math.Abs(p.Dy)*Seed.Height/1000);
        if(px-p.W/2-padX<x||px+p.W/2+padX>x+windowWidth||
           py-p.H/2-padY<y||py+p.H/2+padY>y+windowHeight){
            edgePreventions++;FramingChange("full","low-clearance");return null;
        }
        // A second observed blob inside the proposed crop would force a second
        // acquisition. Never use an old position to select a new target.
        if(lastCompleteView!=null&&selectedInView>=0){
            for(int j=0;j<lastCompleteView.Length;j++){
                if(j==selectedInView)continue;
                var b=lastCompleteView[j];double bx=b.X*Seed.Width/1000,by=b.Y*Seed.Height/1000;
                if(bx+b.W/2<=x||bx-b.W/2>=x+windowWidth||by+b.H/2<=y||by-b.H/2>=y+windowHeight)continue;
                nearbyRefreshes++;FramingChange("full","nearby-candidate");return null;
            }
        }
        if(lead>0){ledWindows++;maxLead=Math.Max(maxLead,lead);}
        FramingChange("local","locked");return new Rectangle(x,y,windowWidth,windowHeight);
    }
    internal void FullRead(){
        if(followProbe==null)return;
        // Sample enforces the program gap and StartAssociations breaks
        // continuity on a long interval. A crop is a different viewport.
        if(returningFromCrop)groups[0].Detector.ResumeArea(false);
        returningFromCrop=false;
        lastCompleteView=null;selectedInView=-1;
        if(fullChecksDue>0)fullChecksDue--;
        fullReads++;runLocal=0;fullAt=Now;localHitsNow=null;areaRead+=(long)Seed.Width*Seed.Height;
        FramingChange("full","search");
    }
    internal bool UseCrop(CanvasPixels local,Rectangle box){
        Test();var p=followProbe;
        Need(p!=null&&Limit==0&&p.Box.Contains(box)&&local.Width==windowWidth&&local.Height==windowHeight&&
             box.Size==new Size(local.ClientWidth,local.ClientHeight),"follow-geometry");
        returningFromCrop=true;smallReads++;areaRead+=(long)local.Width*local.Height;
        Buffer.BlockCopy(local.ColorData,0,smallBytes,0,smallBytes.Length);
        smallDetector.ResumeArea(true);
        FastColors.Item[] unused;var issue=smallDetector.Analyze(smallBytes,box.Width,box.Height,Now,out unused);scanCount++;
        var why=issue??(smallDetector.Boundary?"boundary":smallDetector.Overflow?"overflow":
            smallDetector.Blobs.Count==0?"missing":smallDetector.Blobs.Count>1?"ambiguous":null);
        int dt=Now-p.LastHit;recentLocalMs=Math.Max(1,Now-step);
        if(dt>ContinuityMs){lateLocal++;why="gap";}
        if(why==null){
            // Require clearance on every side before accepting a moving crop.
            var bounds=smallDetector.Blobs[0].box;
            if(bounds[0]<40||bounds[1]<40||bounds[2]>960||bounds[3]>960)why="edge";
        }
        if(why==null){
            var proposal=MapBlobs(smallDetector,box);
            if(Cost(p,proposal[0],Now,true)<65){
                if(Now-fullAt>=240){
                    // This sample is still continuous, but a global check is
                    // due. Discard it without changing identity or velocity.
                    refreshes++;refreshDiscards++;FramingChange("full","refresh");return false;
                }
                if(++clearedLocal>=4){localRetry=0;clearedLocal=0;}
                localHitsNow=proposal;keptLocal++;runLocal++;return true;
            }
            why="mismatch";
        }
        // Do not signal absence, dispatch handlers or satisfy a wait until a
        // fresh full search has run. Break velocity continuity across the gap.
        localFailures++;recovering=true;FramingChange("full",why);
        int count;localRejects.TryGetValue(why,out count);localRejects[why]=count+1;
        clearedLocal=0;localRetry=Math.Min(3,localRetry+1);fullChecksDue=1<<localRetry;
        p.Occluded=true;p.Confirm=0;p.RecheckSignature=null;
        p.Vx=p.Vy=p.AccelX=p.AccelY=p.Dx=p.Dy=0;
        p.DirectionHold=0;
        return false;
    }
    internal object FramingReport(){
        if(followProbe==null)return null;
        return new{mode="follow",readOnly=true,fullReads,smallReads,keptLocal,localFailures,refreshes,refreshDiscards,lateLocal,foundAgain,
            ledWindows,maxLead,edgePreventions,edgeCandidates,emptySearches,motionRefreshes,nearbyRefreshes,fullHolds,fullChecksDue,localRejects,areaRead,wholeEquivalent=(long)(fullReads+smallReads)*Seed.Width*Seed.Height,
            lastScope=localHitsNow==null?"full":"local",history=framingHistory.ToArray()};
    }
    CurrentHit[] MapBlobs(FastColors detector,Rectangle r){
        return detector.Blobs.Select(b=>new CurrentHit{
            X=(r.Left*1000.0+(b.box[0]+b.box[2])*.5*r.Width)/Seed.Width,
            Y=(r.Top*1000.0+(b.box[1]+b.box[3])*.5*r.Height)/Seed.Height,
            W=(b.box[2]-b.box[0])*r.Width/1000.0,H=(b.box[3]-b.box[1])*r.Height/1000.0,Signature=b.detail+b.shade}).ToArray();
    }
    void StartAssociations(int at){
        foreach(var g in groups){
            Test();var r=g.Rows[0].Box;var data=g.Pixels;FastColors.Item[] unused;
            var candidates=localHitsNow;var detector=candidates==null?g.Detector:smallDetector;
            if(candidates==null){
                for(int j=0;j<r.Height;j++)Buffer.BlockCopy(image.ColorData,4*((j+r.Top)*Seed.Width+r.Left),data,4*j*r.Width,4*r.Width);
                string issue=detector.Analyze(data,r.Width,r.Height,at,out unused);scanCount++;
                if(issue!=null)throw new Fault("track-"+issue);
                candidates=MapBlobs(detector,r);
            }
            // A stalled source may skip an entire crossing. Never carry an
            // actionable lock or velocity through a blind interval.
            foreach(var p in g.Rows)if(p.Segment>0&&p.Miss==0&&at-p.LastHit>ContinuityMs){
                p.LongGaps++;p.Occluded=true;p.Confirm=0;p.RecheckSignature=null;p.DirectionHold=0;
                p.Vx=p.Vy=p.AccelX=p.AccelY=p.Dx=p.Dy=0;
            }
            int n=g.Rows.Count,m=candidates.Length;
            if(m==0){
                emptySearches++;
                foreach(var row in g.Rows){row.Count=0;Miss(row,detector.Overflow?"overflow":detector.Boundary?"boundary":"missing");}
                continue;
            }
            var costs=new double[n,m];
            for(int i=0;i<n;i++)for(int j=0;j<m;j++)costs[i,j]=Cost(g.Rows[i],candidates[j],at,m==1);
            if(followProbe!=null&&n==1&&Limit==0&&localHitsNow==null&&!detector.Boundary&&!detector.Overflow){
                int near=-1,inside=0;
                for(int j=0;j<m;j++){
                    if(costs[0,j]<94)inside++;
                    if(ReturnAtEdge(followProbe,candidates[j],at))near=near==-1?j:-2;
                }
                if(near>=0&&inside==0){
                    costs[0,near]=58;followProbe.Occluded=true;edgeCandidates++;
                }
            }
            double[] margins;var match=Assign(costs,out margins);
            for(int i=0;i<n;i++){
                var p=g.Rows[i];p.Count=m;p.Found=false;p.Margin=0;int k=match[i];
                if(detector.Overflow||m==0||detector.Boundary&&(followProbe!=null||!p.HasPin&&p.Segment==0||Limit>0)){
                    Miss(p,detector.Overflow?"overflow":detector.Boundary?"boundary":"missing");continue;
                }
                if(k<0){
                    // Distinguish an empty pin neighbourhood from a contested
                    // assignment. Never substitute a blob from outside the gate.
                    if(p.Segment==0&&p.HasPin){
                        bool inRange=false;
                        for(int j=0;j<m;j++)if(costs[i,j]<94){inRange=true;break;}
                        if(!inRange){p.OutsidePin++;Miss(p,"ambiguous");continue;}
                    }
                    Miss(p,"ambiguous");continue;
                }
                var h=candidates[k];double score=costs[i,k],margin=p.Margin=margins[i];
                // A merged blob must not inherit either identity solely by row order.
                if(m<n)for(int j=0;j<n;j++)if(j!=i&&costs[j,k]<72&&costs[j,k]-score<25)margin=0;
                // Even a globally unique assignment can be locally ambiguous
                // when near-identical candidates touch during a crossing.
                if(p.Segment!=0)for(int j=0;j<m;j++){
                    if(j==k||costs[i,j]>=10000||costs[i,j]-score>=14)continue;
                    var other=candidates[j];
                    if(Math.Abs(other.X-h.X)*Seed.Width/1000<=.6*(h.W+other.W)&&
                       Math.Abs(other.Y-h.Y)*Seed.Height/1000<=.6*(h.H+other.H)&&
                       AppearanceGap(h.Signature,other.Signature)<=2){margin=0;p.TwinBlocks++;break;}
                }
                if(margin<(p.Occluded?15:9)){Miss(p,"ambiguous");continue;}p.Margin=margin;
                if(p.Segment!=0&&(p.Miss>0||p.Occluded)){
                    double shift=Math.Abs(p.AwaitX-h.X)*Seed.Width/1000+Math.Abs(p.AwaitY-h.Y)*Seed.Height/1000;
                    p.RecoveryNeed=p.Occluded||at-p.LastHit>350?3:2;
                    int elapsed=at-p.RecheckAt;
                    double step=Math.Max(24,Math.Min(76,elapsed*.75));
                    // A clean sole match can travel farther between two reads of
                    // a fast source. Never widen the search or resolve a tie here.
                    if(p.Confirm>0&&!p.Occluded&&m==1&&n==1&&margin>=24&&p.Jitter<6&&p.Appearance!=null&&h.Signature!=null&&
                        AppearanceGap(p.Appearance,h.Signature)<=1&&Math.Abs(p.BaseW-h.W)+Math.Abs(p.BaseH-h.H)<=6){
                        double speed=(Math.Abs(p.Vx)*Seed.Width+Math.Abs(p.Vy)*Seed.Height)/1000000.0;
                        step=Math.Max(step,Math.Min(76,speed*elapsed+Math.Max(5,p.Jitter*2)));
                    }
                    // A chain of individually plausible hits must still describe
                    // a single object over a bounded span, not an alternating pair.
                    bool changed=Math.Abs(p.RecheckW-h.W)+Math.Abs(p.RecheckH-h.H)>Math.Max(6,.28*(p.RecheckW+p.RecheckH));
                    // The first two real hits define a provisional motion only.
                    // Reject a jump back to a same-colour neighbour before relock.
                    bool switched=false;
                    if(p.Confirm>=2&&elapsed>0){
                        double dx=(h.X-p.AwaitX)*Seed.Width/1000,dy=(h.Y-p.AwaitY)*Seed.Height/1000;
                        double dot=dx*p.RecheckDx+dy*p.RecheckDy;
                        switched=dot<0&&-dot>Math.Pow(Math.Max(5,Math.Min(h.W,h.H)*.35),2);
                        if(switched)p.MotionRestarts++;
                    }
                    if(p.Confirm==0||elapsed<=0||elapsed>ContinuityMs||at-p.RecheckStart>2*ContinuityMs||
                        shift>step||switched||changed||AppearanceGap(p.RecheckSignature,h.Signature)>3){
                        if(p.Confirm>0)p.RecheckResets++;
                        p.Confirm=1;p.RecheckStart=at;p.RecheckW=h.W;p.RecheckH=h.H;
                    }else{
                        p.Confirm++;p.RecheckDx=(h.X-p.AwaitX)*Seed.Width/1000;p.RecheckDy=(h.Y-p.AwaitY)*Seed.Height/1000;
                    }
                    p.RecheckAt=at;p.RecheckSignature=h.Signature;
                    p.AwaitX=h.X;p.AwaitY=h.Y;
                    if(p.Confirm<p.RecoveryNeed){p.Rechecks++;p.Why="rechecking";continue;}
                }
                p.NextW=h.W;p.NextH=h.H;p.NextSignature=h.Signature;
                p.Confidence=Math.Max(1,Math.Min(100,100-.67*score-Math.Max(0,24-margin)));
                if(p.Miss>0||p.State<0)p.Confidence=Math.Min(60,p.Confidence);
                p.Confirm=0;p.RecheckSignature=null;p.Why=null;
                p.Found=true;p.CandidateX=h.X;p.CandidateY=h.Y;
                if(p==followProbe&&localHitsNow==null&&Limit==0&&m>1){lastCompleteView=candidates;selectedInView=k;}
            }
        }
    }
    void CheckAssociations(){
        var tracks=probes.Values.Where(t=>t.Kind=="track"&&t.Found).ToArray();
        for(int i=0;i<tracks.Length;i++)for(int j=0;j<i;j++){
            var a=tracks[i];var b=tracks[j];if(a.Shade!=b.Shade)continue;
            double x=(a.CandidateX-b.CandidateX)*Seed.Width/1000,y=(a.CandidateY-b.CandidateY)*Seed.Height/1000;
            double dx=a.State==1&&b.State==1?x-(a.X-b.X)*Seed.Width/1000:0;
            double dy=a.State==1&&b.State==1?y-(a.Y-b.Y)*Seed.Height/1000:0;
            double t=Math.Max(0,Math.Min(1,(x*dx+y*dy)/Math.Max(1,dx*dx+dy*dy)));
            if(Math.Abs(x-dx*t)<Math.Max(5,.38*(a.NextW+b.NextW))&&Math.Abs(y-dy*t)<Math.Max(5,.38*(a.NextH+b.NextH))){
                Miss(a,"crossing");Miss(b,"crossing");a.Crossings++;b.Crossings++;
            }
        }
        foreach(var p in tracks)if(p.Found){
            if(p.Miss>0&&p.Segment!=0)p.ReturnCandidates++;
            if(p.Miss>0||p.Segment==0){
                p.Segment++;p.Jitter=0;p.Continued=1;p.LockStreak=0;
                p.Appearance=p.NextSignature;p.BaseW=p.NextW;p.BaseH=p.NextH;
            }else{
                p.Continued++;double dt=Math.Min(.13,Math.Max(0,Now-p.LastHit)/1000.0);
                double rx=(p.CandidateX-p.X-p.Vx*dt)*Seed.Width/1000;
                double ry=(p.CandidateY-p.Y-p.Vy*dt)*Seed.Height/1000;
                p.Jitter=.75*p.Jitter+.25*Math.Min(64,Math.Sqrt(rx*rx+ry*ry));
                if(p.Jitter>6)p.Adjusted++;
            }
            p.Occluded=false;
            p.W=p.NextW;p.H=p.NextH;p.Signature=p.NextSignature;
        }
    }

}
