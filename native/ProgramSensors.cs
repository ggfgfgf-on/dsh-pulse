using System;
using System.Drawing;
using PixelPoint=System.Drawing.Point;
using System.Collections.Generic;
using System.Linq;
using System.Globalization;
using System.Text.RegularExpressions;
#if WAKE_CAPTURE
using Windows.Storage.Streams;
using Windows.Foundation;
using System.Threading;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;
#endif

sealed partial class ProgramMachine {
    sealed class Probe {
        internal string Kind,Text,Zone,Shade,Shape;internal Rectangle Box;internal ColorRun SharedColor;
        internal bool InactiveDuringRun,InactiveForAction;
        internal int Threshold,Tolerance,Rgb,Since,Stable,State=-1,Count,Segment,Miss,LastHit;
        internal int OutsidePin,ReturnCandidates,MotionRestarts,LockedFrames,LockedAt=-1,LongestLock,LockedMs,SearchAt=-1,RecheckMs,MaxRecheckMs;
        internal void LockTiming(bool locked,int at){
            if(locked){
                LockedFrames++;
                if(LockStreak==0||LockedAt<0){LockedAt=at;LockedMs=0;}
                LockedMs=at-LockedAt;LongestLock=Math.Max(LongestLock,LockedMs);
                if(SearchAt>=0){
                    Reacquired++;
                    RecheckMs=at-SearchAt;MaxRecheckMs=Math.Max(MaxRecheckMs,RecheckMs);
                    MaxSearchMs=Math.Max(MaxSearchMs,RecheckMs);SearchAt=-1;SearchMs=0;
                }
            }else{
                if(LockedAt>=0&&SearchAt<0)SearchAt=at;
                if(SearchAt>=0){SearchMs=Math.Max(0,at-SearchAt);MaxSearchMs=Math.Max(MaxSearchMs,SearchMs);}
                if(Why=="missing")MissingFrames++;
                else if(Why=="ambiguous"||Why=="crossing")AmbiguousFrames++;
                else if(Why=="boundary"||Why=="overflow")BoundaryFrames++;
                else if(Why=="rechecking")VerifyFrames++;
                else OtherUncertain++;
                LockedAt=-1;LockedMs=0;
            }
        }
        internal int LockStreak,PeakLock,Interruptions,LongGaps;
        internal int DirectionHold,DirectionResets,SearchMs,MaxSearchMs;
        internal int MissingFrames,AmbiguousFrames,BoundaryFrames,VerifyFrames,OtherUncertain;
        internal int RecheckResets,RecheckStart,TwinBlocks;internal double RecheckW,RecheckH,RecheckDx,RecheckDy;
        internal int RecentMask,Recent,Transitions,VisibleSince=-1,LastSeenAt=-1;internal bool LastVisible,MissingOnly;
        internal double AccelX,AccelY;internal int Reversals,RecheckAt,Continued;internal string RecheckSignature;
        internal double Jitter,BaseW,BaseH;internal string Appearance;internal int DriftBlocks,Adjusted;
        internal Rectangle Located;internal bool WatchStill,WatchFocus;internal int Still,Settled;
        internal Rectangle Landmark;internal int LandmarkBlocks;
        internal double X=-1,Y=-1,Dx,Dy,Ratio;internal bool HasPin;internal int PinX,PinY;
        internal bool Occluded;internal int Reacquired,RecoveryNeed;internal string Why,Signature,NextSignature;internal double NextW,NextH,Margin;internal int Crossings;
        internal double CandidateX,CandidateY;internal bool Found;internal int Rechecks,Blocked,Matched;
        internal double Vx,Vy,Confidence,W,H,AwaitX,AwaitY;internal int Confirm,MissMs;
        internal object Summary(){return new{value=State,frames=Stable,recent=Recent,changes=Transitions,jitter=Math.Round(Jitter,2),driftBlocks=DriftBlocks,adjusted=Adjusted,reversals=Reversals,continued=Continued,still=Still,settled=Settled,count=Count,segment=Segment,issue=Why,confidence=(int)Confidence,missMs=MissMs,rechecks=Rechecks,recheckResets=RecheckResets,twinBlocks=TwinBlocks,withheld=Blocked,matched=Matched,crossings=Crossings,reacquired=Reacquired,locked=Kind=="track"&&Locked(this),tracking=Kind!="track"?null:(object)new{directionHold=DirectionHold,directionResets=DirectionResets,returnCandidates=ReturnCandidates,motionRestarts=MotionRestarts,unmatchedPin=OutsidePin,lockedFrames=LockedFrames,lockedMs=LockedMs,longestMs=LongestLock,searching=SearchAt>=0,searchMs=SearchMs,maxSearchMs=MaxSearchMs,unlocked=new{missing=MissingFrames,ambiguous=AmbiguousFrames,boundary=BoundaryFrames,rechecking=VerifyFrames,other=OtherUncertain},lastRecoveryMs=RecheckMs,maxRecoveryMs=MaxRecheckMs},streak=LockStreak,peakStreak=PeakLock,interruptions=Interruptions,longGaps=LongGaps,assignmentGap=(int)Margin,landmarkBlocks=LandmarkBlocks};}
    }
    Probe ReadProbe(string name,object[] a){
        Need(a.Length>=2&&a[0] is string,"sensor");var p=new Probe{Kind=(string)a[0]};
        if(p.Kind=="sound"){
            Need(Decibels==0&&a.Length==2,"sound");Decibels=Int(a[1],-50,-8);
            Sensors[name]="应用声音 ≥ "+Decibels+" dBFS";return p;
        }
        p.Zone=Zone(a[1]);p.Box=Zones[p.Zone];int w=p.Box.Width,h=p.Box.Height;
        switch(p.Kind){
            case "color":
                Need((a.Length==4||a.Length==5)&&a[2] is string&&Regex.IsMatch((string)a[2],@"\A#[0-9a-fA-F]{6}\z"),"color");
                p.Rgb=Int32.Parse(((string)a[2]).Substring(1),NumberStyles.HexNumber);p.Threshold=Int(a[3],1,100);
                p.Tolerance=a.Length==5?Int(a[4],0,96):32;break;
            case "pixel":Need(a.Length==2);break;
            case "motion":case "diff":case "change":Need(a.Length==3);p.Threshold=Int(a[2],1,1000);break;
            case "find":
                Need((a.Length==2||a.Length==3)&&w>=12&&h>=12&&w<=300&&h<=240&&probes.Values.Count(t=>t.Kind=="find")<3,"pattern");
                if(a.Length==3){
                    var cue=Zones[Zone(a[2])];
                    Need(cue.Width>=12&&cue.Height>=12&&cue.Width<=300&&cue.Height<=240&&!cue.IntersectsWith(p.Box),"landmark-region");
                    Need(LandmarkDetail(Seed,cue,PixelPoint.Empty),"landmark-detail");p.Landmark=cue;
                }
                break;
            case "text":
                p.Text=a.Length==3?a[2] as string:null;
                Need(!String.IsNullOrWhiteSpace(p.Text)&&p.Text.Length<=48&&!p.Text.Any(Char.IsControl)&&w*h<=240000&&!probes.Values.Any(t=>t.Kind=="text"),"text");break;
            case "track":
                Need((a.Length==4||a.Length==6)&&w>=20&&h>=20&&w<=640&&h<=400&&probes.Values.Count(t=>t.Kind=="track")<8,"track");
                p.Shade=Id(a[2]);p.Shape=Id(a[3]);AttachTrack(p);
                if(a.Length==6){p.HasPin=true;p.PinX=Int(a[4],0,999);p.PinY=Int(a[5],0,999);Need(p.Box.Contains(p.PinX*Seed.Width/1000,p.PinY*Seed.Height/1000),"pin");}break;
            default:throw new Fault("sensor");
        }
        Sensors[name]=String.Join(" · ",a.Select(x=>Convert.ToString(x,CultureInfo.InvariantCulture)));return p;
    }
    byte[] Crop(Rectangle r){
        var data=new byte[4*r.Width*r.Height];
        for(int y=0;y<r.Height;y++)System.Buffer.BlockCopy(image.ColorData,4*((y+r.Top)*image.Width+r.Left),data,4*y*r.Width,4*r.Width);
        return data;
    }
    bool ContainsText(Probe p){
#if WAKE_CAPTURE
        var engine=OcrEngine.TryCreateFromUserProfileLanguages();Need(engine!=null,"ocr-unavailable");
        IBuffer bytes;using(var writer=new DataWriter()){writer.WriteBytes(Crop(p.Box));bytes=writer.DetachBuffer();}
        using(var bitmap=SoftwareBitmap.CreateCopyFromBuffer(bytes,BitmapPixelFormat.Bgra8,p.Box.Width,p.Box.Height,BitmapAlphaMode.Ignore)){
            var work=engine.RecognizeAsync(bitmap);int deadline=Now+1200;
            try{
                while(work.Status==AsyncStatus.Started){
                    if(!Current()||Now>=deadline){work.Cancel();throw new Fault("ocr-timeout");}Thread.Sleep(5);
                }
                Need(work.Status==AsyncStatus.Completed,"ocr-unavailable");
                return work.GetResults().Text.IndexOf(p.Text,StringComparison.OrdinalIgnoreCase)>=0;
            }finally{if(work.Status!=AsyncStatus.Started)work.Close();}
        }
#else
        throw new Fault("ocr-unavailable");
#endif
    }

    // Several fixed signals often use the same panel, with different colours.
    // Only a complete pass proving every RGB value equal permits a shortcut.
    sealed class ColorRun {internal int Frame=-1,Rgb;internal bool Uniform;}
    int uniformReads,uniformSignals,mixedReads;
    void GroupColorProbes(){
        foreach(var group in probes.Values.Where(p=>p.Kind=="color").GroupBy(p=>p.Box)){
            if(group.Count()<2||group.Key.Width*group.Key.Height<64)continue;
            var shared=new ColorRun();foreach(var p in group)p.SharedColor=shared;
        }
    }
    bool TryUniform(Probe probe,out bool result){
        result=false;var cache=probe.SharedColor;if(cache==null)return false;
        if(cache.Frame!=Frames){
            var box=probe.Box;var pixels=image.ColorData;int width=image.Width;
            int first=pixels[box.Top*width+box.Left];bool uniform=true;
            for(int y=box.Top;y<box.Bottom&&uniform;y++){
                if((y&31)==0)Test();int end=y*width+box.Right;
                for(int i=y*width+box.Left;i<end;i++){
                    if(((pixels[i]^first)&0xffffff)!=0){uniform=false;break;}
                }
            }
            cache.Frame=Frames;cache.Uniform=uniform;cache.Rgb=first;
            if(uniform)uniformReads++;else mixedReads++;
        }
        if(!cache.Uniform)return false;
        uniformSignals++;result=CanvasPixels.Gap(cache.Rgb,probe.Rgb)<=probe.Tolerance;
        probe.Ratio=result?1000.0:0.0;return true;
    }

    // Check the original landmark at exactly the observed translation. Empty
    // background cannot support a match, even if most pixels are unchanged.
    bool LandmarkDetail(CanvasPixels frame,Rectangle cue,PixelPoint offset){
        int edges=0,changed=0;
        for(int y=cue.Top+1;y<cue.Bottom;y++){
            if(!ReferenceEquals(frame,Seed)&&(y&15)==0)Test();
            for(int x=cue.Left+1;x<cue.Right;x++){
                int i=y*Seed.Width+x,rgb=Seed.ColorData[i];
                if(CanvasPixels.Gap(rgb,Seed.ColorData[i-1])<36&&CanvasPixels.Gap(rgb,Seed.ColorData[i-Seed.Width])<36)continue;
                edges++;int j=(y+offset.Y)*frame.Width+x+offset.X;
                if(CanvasPixels.Gap(rgb,frame.ColorData[j])>=26)changed++;
            }
        }
        return edges>=Math.Max(12,cue.Width*cue.Height/200)&&changed*10<=edges;
    }
    bool HasLandmark(Probe p,CanvasPixels frame,Rectangle hit){
        if(p.Landmark.IsEmpty)return true;
        if(hit.IsEmpty||!frame.SameSize(Seed))return false;
        var offset=new PixelPoint(hit.X-p.Box.X,hit.Y-p.Box.Y);
        var area=p.Landmark;area.Offset(offset);
        return new Rectangle(0,0,frame.Width,frame.Height).Contains(area)&&
            frame.ChangeAt(Seed,area,offset)<=.04&&LandmarkDetail(frame,p.Landmark,offset);
    }
    void Measure(string name,Probe p,int at){
        string priorIssue=p.Why;
        bool yes=false;double x=-1,y=-1;int rgb=0;var r=p.Box;if(p.Kind!="track"){p.Count=0;p.Why=null;}int lastHit=p.LastHit;
        bool unchanged=previous!=null&&ReferenceEquals(image.ColorData,previous.ColorData);
        Rectangle priorBox=p.Located;double oldRatio=p.Ratio;
        switch(p.Kind){
            case "color":{
                if(unchanged){yes=p.State==1;probeReuses++;break;}
                if(TryUniform(p,out yes))break;
                int hits=0;for(int j=r.Top;j<r.Bottom;j++){
                    if((j&31)==0)Test();int end=j*image.Width+r.Right;
                    for(int i=j*image.Width+r.Left;i<end;i++)if(CanvasPixels.Gap(image.ColorData[i],p.Rgb)<=p.Tolerance)hits++;
                }
                p.Ratio=1000.0*hits/(r.Width*r.Height);yes=p.Ratio>=p.Threshold*10;break;
            }
            case "pixel":rgb=image.ColorData[(r.Top+r.Height/2)*image.Width+r.Left+r.Width/2];yes=true;break;
            case "diff":case "motion":case "change":{
                var source=p.Kind=="diff"?before:p.Kind=="motion"?previous:Seed;
                p.Ratio=source==null?0:1000*image.Change(source,r);yes=p.Ratio>=p.Threshold;break;
            }
            case "find":{
                if(unchanged){
                    yes=p.State==1;if(yes){x=p.X;y=p.Y;}else p.Why=priorIssue??(p.MissingOnly?"missing":"not-unique");
                    probeReuses++;break;
                }
                lookups++;Rectangle hint=priorBox;
                if(!hint.IsEmpty){
                    int dx=(int)Math.Round(p.Dx*image.Width/1000.0),dy=(int)Math.Round(p.Dy*image.Height/1000.0);
                    hint.Offset(Math.Max(-16,Math.Min(16,dx)),Math.Max(-16,Math.Min(16,dy)));
                    if(!new Rectangle(0,0,image.Width,image.Height).Contains(hint))hint=priorBox;
                    localStarts++;
                }else globalStarts++;
                Rectangle hit;CanvasRegions.Relocate(Seed,image,r,Current,out hit,focusIndex,hint);
                p.MissingOnly=focusIndex.MissingOnly;
                if(!hit.IsEmpty){
                    try{var patch=new CanvasPatch(image,"candidate",hit,hit);Rectangle precise;
                        yes=patch.Find(image,Current,out precise)=="candidate"&&precise==hit;
                        if(yes){x=1000.0*(hit.Left+hit.Width/2)/image.Width;y=1000.0*(hit.Top+hit.Height/2)/image.Height;}
                    }catch(ArgumentException){yes=false;}
                }
                if(yes&&!HasLandmark(p,image,hit)){
                    p.LandmarkBlocks++;p.MissingOnly=false;yes=false;x=y=-1;p.Why="landmark-changed";
                }
                if(yes&&!hint.IsEmpty&&Math.Abs(hit.X-hint.X)<=5&&Math.Abs(hit.Y-hint.Y)<=5)localHits++;
                p.Located=yes?hit:Rectangle.Empty;
                if(!yes&&p.Why==null)p.Why=p.MissingOnly?"missing":"not-unique";break;
            }
            case "track":
                yes=p.Found;if(yes){x=p.CandidateX;y=p.CandidateY;p.Matched++;}else p.Blocked++;break;
            case "sound":Need(AudioEdge!=null,"sound");yes=AudioEdge();break;
            case "text":yes=ContainsText(p);break;
        }
        int state=yes?1:0;bool moving=p.Kind=="track"||p.Kind=="find";
        bool same=state==p.State&&(!yes||p.Kind!="find"||Math.Abs(x-p.X)+Math.Abs(y-p.Y)<3);
        if(p.Kind=="find"&&yes&&(!same||p.Located!=priorBox))p.Segment++;
        ObserveFocus(name,p,priorBox,yes,same,oldRatio);
        if(p.WatchStill){
            var area=p.Kind=="find"?p.Located:r;
            bool steady=previous!=null&&same&&!area.IsEmpty&&(p.Kind!="find"||priorBox==area)&&image.Change(previous,area)==0;
            p.Still=area.IsEmpty?0:steady?p.Still+1:1;values[name+".still"]=p.Still;
        }
        if(!same){p.Since=at;p.Stable=0;}p.Stable++;
        p.Dx=p.Dy=0;
        if(moving&&yes){
            if(p.State==1){
                p.Dx=x-p.X;p.Dy=y-p.Y;double t=Math.Max(1,at-lastHit);
                double vx=p.Dx*1000/t,vy=p.Dy*1000/t;
                bool turn=p.Vx*vx+p.Vy*vy<0&&Math.Abs(p.Dx)+Math.Abs(p.Dy)>2;
                double gain=turn ? .85 : Math.Max(.35,Math.Min(.8,t/(t+16)));
                if(turn){
                    p.Reversals++;
                    if(p.Kind=="track"){p.DirectionHold=2;p.DirectionResets++;}
                }else if(p.DirectionHold>0)p.DirectionHold--;
                p.AccelX=turn?0:.6*p.AccelX+.4*(vx-p.Vx)*1000/t;
                p.AccelY=turn?0:.6*p.AccelY+.4*(vy-p.Vy)*1000/t;
                p.Vx+=gain*(vx-p.Vx);p.Vy+=gain*(vy-p.Vy);
            }else{p.Vx=p.Vy=p.AccelX=p.AccelY=0;p.DirectionHold=0;}
            p.LastHit=at;p.MissMs=0;
            p.X=x;p.Y=y;p.Miss=0;
        }else if(moving){p.Miss++;p.MissMs=at-p.LastHit;p.Confidence=0;}
        bool locked=p.Kind=="track"&&Locked(p);
        if(p.Kind=="track"){
            p.LockTiming(locked,at);
            if(!locked&&p.LockStreak>0)p.Interruptions++;
            p.LockStreak=locked?p.LockStreak+1:0;p.PeakLock=Math.Max(p.PeakLock,p.LockStreak);
            values[name+".streak"]=p.LockStreak;
        }
        values[name+".locked"]=locked?1:0;values[name+".margin"]=yes?p.Margin:0;
        values[name+".reacquired"]=p.Reacquired;
        values[name+".vx"]=yes?p.Vx:0;values[name+".vy"]=yes?p.Vy:0;values[name+".missMs"]=p.MissMs;values[name+".confidence"]=p.Confidence;
        values[name]=state;values[name+".rise"]=yes&&p.State==0?1:0;values[name+".fall"]=!yes&&p.State==1?1:0;
        values[name+".stable"]=p.Stable;values[name+".age"]=at-p.Since;values[name+".ratio"]=p.Ratio;
        values[name+".count"]=p.Count;values[name+".segment"]=p.Segment;values[name+".lost"]=p.Miss;
        values[name+".x"]=yes?x:-1;values[name+".y"]=yes?y:-1;values[name+".dx"]=p.Dx;values[name+".dy"]=p.Dy;
        values[name+".r"]=(rgb>>16)&255;values[name+".g"]=(rgb>>8)&255;values[name+".b"]=rgb&255;
        Remember(name,p,yes,at);p.State=state;
    }
}
