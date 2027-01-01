using System;
using System.Linq;
using System.Drawing;
using System.Diagnostics;
using System.Collections.Generic;

sealed partial class ProgramMachine {
    // Retain bounded elapsed times, not pixels or per-frame text. The final
    // report distinguishes acquisition, local decision and observed feedback.
    internal sealed class Durations {
        const int Window=4096;
        readonly List<int> samples=new List<int>();int count,peak;
        internal void Note(int n){
            n=Math.Max(0,n);peak=Math.Max(peak,n);
            if(samples.Count<Window)samples.Add(n);else samples[count%Window]=n;
            count++;
        }
        internal object Describe(){
            if(samples.Count==0)return null;var a=samples.ToArray();Array.Sort(a);
            Func<int,int> q=p=>a[(int)Math.Ceiling(a.Length*p/100.0)-1];
            if(count>a.Length)return new{n=count,recent=a.Length,p50=q(50),p95=q(95),p99=q(99),max=peak};
            return new{n=count,p50=q(50),p95=q(95),p99=q(99),max=peak};
        }
    }
    readonly Durations acquire=new Durations(),decision=new Durations(),feedback=new Durations(),spacingStats=new Durations();
    readonly Durations verifyFrame=new Durations(),delivery=new Durations(),decisionUs=new Durations();
    int repeatedFrames,probeReuses,receiptFrame=-1,reusedReceipts;
    int peakFrame,peakAcquire,peakBefore,peakSpacing,peakSent;string peakPurpose;
    int over100,over200,priorGC0=GC.CollectionCount(0),priorGC2=GC.CollectionCount(2);
    readonly Queue<object> slowIntervals=new Queue<object>();
    readonly Queue<object> responseTail=new Queue<object>();
    int responseReview,responseDelivery,requestedPress;
    void NoteFeedback(int from,int hold){
        int now=Now;feedback.Note(now-actionAt);
        if(responseTail.Count==12)responseTail.Dequeue();
        // Keep the start of the successful streak, not an earlier transient hit.
        responseTail.Enqueue(new{serial=Seen,inputFrame=lastActionFrame,feedbackFrame=Frames,
            reviewMs=responseReview,deliveryMs=responseDelivery,firstMatchMs=from-actionAt,
            requestedPressMs=requestedPress,receiverDurationVerified=false,
            requiredHoldMs=hold,stableMs=now-from,feedbackMs=now-actionAt});
    }
    void NoteInterval(int gap,int read){
        if(Frames==0){priorGC0=GC.CollectionCount(0);priorGC2=GC.CollectionCount(2);return;}
        spacingStats.Note(gap);
        int gc0=GC.CollectionCount(0),gc2=GC.CollectionCount(2);
        if(gap>100){
            over100++;if(gap>200)over200++;
            if(slowIntervals.Count==12)slowIntervals.Dequeue();
            slowIntervals.Enqueue(new{frame=Frames+1,gapMs=gap,purpose=Purpose,sent=Sent,
                beforeRequestMs=step-lastFrame,acquireMs=read-step,source=SourceInterval(),gen0=gc0-priorGC0,gen2=gc2-priorGC2});
        }
        priorGC0=gc0;priorGC2=gc2;
        if(peakFrame!=0&&gap<=gapMax)return;
        peakFrame=Frames+1;peakAcquire=read-step;peakBefore=step-lastFrame;
        peakSpacing=spacing;peakSent=Sent;peakPurpose=Purpose;
    }
    object PeakInterval(){
        if(peakFrame==0)return null;
        return new{frame=peakFrame,gapMs=gapMax,beforeRequestMs=peakBefore,acquireMs=peakAcquire,
            spacingMs=peakSpacing,purpose=peakPurpose,sent=peakSent};
    }
    int actionAt,lastActionFrame=-1,highLoad,backoff,peakMiB,currentMiB;long cpuAt=-1,cpuMs=-1;string failedProbe;
    internal object Metrics(){return new{acquireMs=acquire.Describe(),decisionMs=decision.Describe(),feedbackMs=feedback.Describe(),gapMs=spacingStats.Describe(),peakInterval=PeakInterval(),
        slowIntervals=new{over100,over200,recent=slowIntervals.ToArray()},
        mission=MissionReport(),link=LinkReport(),recovery=new{attempts=refreshAttempts,reads=reacquireReads,repositioned=refreshed,searchAttempts,searchSuccess,searchMisses},
        observations=new{windows=observationWindows,frames=observationFrames,episodes=observationHits,uncertain=observationUncertain},
        focus=FocusInfo(),branches=new{choices,timedOutChoices,lastChoice,debouncedChoices,choiceResets,choiceReviews,choiceReviewUsed,choiceRechecks,
            adaptive=new{clear=choiceFast,normal=choiceNormal,cautious=choiceCautious,lateResets=choiceLate,escalations=choiceUnstable,localEcho=choiceLocalChecks,
                spanMs=choiceSpan.Describe(),reads=choiceReads.Describe()}},pacing=PaceReport(),source=new{mode=SourceName,note=SourceNote,graphics=GraphicsReads,direct=OwnedReads,standard=PrintReads,skipped=Discarded,switches=SourceSwitches,capture=CaptureDetail()},
        responses=responseTail.ToArray(),reviewMs=verifyFrame.Describe(),deliveryMs=delivery.Describe(),decisionUs=decisionUs.Describe(),
        colorGroups=new{uniformReads,uniformSignals,mixedReads},
        sameFrames=repeatedFrames,cachedProbes=probeReuses,reusedReceipts,control=ControlReport(),
        cpuMs=cpuMs<0?(long?)null:cpuMs,peakSampledMiB=peakMiB,backoffFrames=highLoad,scans=scanCount};}
    void NoteLoad(){
        try{using(var p=Process.GetCurrentProcess()){
            long at=(long)p.TotalProcessorTime.TotalMilliseconds;if(cpuAt<0)cpuAt=at;cpuMs=at-cpuAt;
            currentMiB=(int)(p.WorkingSet64/1048576);peakMiB=Math.Max(peakMiB,currentMiB);
        }}catch(InvalidOperationException){}catch(System.ComponentModel.Win32Exception){}
    }
    internal int ProofCount,ProofSpacing,ProofReads;int proofAt;
    // Diagnostic only: an unchanged positive signal may predate the action.
    // Sampled from existing frames; it never gates ack, dispatch or handoff.
    void NoteGoalBaseline(bool newAction=false){
        foreach(var g in goals){
            var p=probes[g.Key];
            if(newAction)p.InactiveForAction=false;
            if(g.Value==1&&p.State==0&&p.Why==null)p.InactiveForAction=p.InactiveDuringRun=true;
        }
    }
    internal object Outcome(){
        var claims=goals.Select(g=>new{signal=g.Key,expected=g.Value,actual=probes[g.Key].State,
            appearedDuringRun=Sent>0&&g.Value==1&&probes[g.Key].InactiveDuringRun&&probes[g.Key].State==1&&probes[g.Key].Why==null,
            appearedAfterLastInput=Sent>0&&g.Value==1&&probes[g.Key].InactiveForAction&&probes[g.Key].State==1&&probes[g.Key].Why==null,
            observed=probes[g.Key].Why==null&&probes[g.Key].State==g.Value}).ToArray();
        return new{configured=claims.Length>0,claims,requested=ProofCount,verified=ProofReads,lastMs=proofAt,
            visual=Reason=="complete"&&!Pending&&claims.Length>0&&ProofReads==ProofCount&&claims.All(x=>x.observed),businessConfirmed=false};
    }
    void ConfirmOutcome(){
        for(int i=0;i<ProofCount;i++){
            Location="proof";Sample(ProofSpacing,false);Need(GoalsSatisfied(),"outcome-changed");
            ProofReads++;proofAt=Now;
        }
    }
    internal object Audit(Func<CanvasPixels> capture,Func<bool> live){
        Need(endCheck!=null&&Decibels==0&&Reason=="ready","audit");
        Capture=capture;Live=live;clock.Start();
        try{
            Location="audit";Sample(0,false);bool first=GoalsSatisfied();
            long boundary=System.Diagnostics.Stopwatch.GetTimestamp();
            Sample(45,false);Need(image.Taken>=boundary,"stale");bool second=GoalsSatisfied();
            Reason=first&&second?"complete":"outcome-changed";return new{consistent=first&&second,first,second,frames=Frames,elapsedMs=Now,signals=Outcome(),businessConfirmed=false};
        }finally{clock.Stop();}
    }
    bool GoalsSatisfied(){
        foreach(var g in goals)if(Value(g.Key)!=g.Value||probes[g.Key].Why!=null){failedProbe=g.Key;return false;}
        failedProbe=null;return true;
    }
    void CheckRules(){
        if(linkReads>0||Location=="compare")CompareLinks(null,System.Drawing.Point.Empty);
        foreach(var k in Veto)if(Value(k)!=0){failedProbe=k;throw new Fault("veto");}
        if(Guard!=null&&Value(Guard)!=1){failedProbe=Guard;throw new Fault("guard");}
    }
    internal bool Outgoing;
    void VerifyHandoff(){
        Need(!Pending&&endCheck!=null,"handoff-changed");
        // A final independent read must still agree before a window switch.
        // Do not run user callbacks or mutate the saved resume point twice.
        Location="handoff";int start=Now;
        try{Sample(0,false);Need(GoalsSatisfied(),"handoff-changed");}
        finally{handoffReadMs=Now-start;}
    }
    // A subimage is valid only at 1:1 scale. Verify all regions at one instant.
    internal Rectangle ReviewBounds(Input input){
        var image=input.Image;var full=new Rectangle(0,0,image.ClientWidth,image.ClientHeight);
        if(referencedTargets.Length>0||image.Width!=full.Width||image.Height!=full.Height||Anchor==null||routeSignal!=null)return full;
        var area=Rectangle.Union(Zones[Anchor],input.Box);
        if(ChoiceTap(input))foreach(var key in choiceSignals)area=Rectangle.Union(area,probes[key].Box);
        if(!input.Observed.IsEmpty)area=Rectangle.Union(area,input.Observed);
        if(Sent==0)foreach(var link in links)area=Rectangle.Union(area,probes[link.Here].Box);
        if(input.Focus!=null){
            var p=probes[input.Focus];if(p.Kind=="find")return full;
            area=Rectangle.Union(area,p.Box);
        }
        foreach(var k in Veto.Concat(Guard==null?new string[0]:new[]{Guard})){
            var p=probes[k];if(p.Kind!="sound")area=Rectangle.Union(area,p.Box);
        }
        area.Inflate(4,4);area.Intersect(full);
        if(area.Width<20||area.Height<20||area.Width*area.Height*4>=full.Width*full.Height*3)return full;
        return area;
    }
    internal void ReviewLive(CanvasPixels fresh,Input input){
        Test();CheckImage(fresh);ReviewObserved(fresh,input,System.Drawing.Point.Empty);fullChecks++;
    }
    internal void ReviewPatch(CanvasPixels fresh,Input input,Rectangle bounds){
        Test();Need(bounds==ReviewBounds(input)&&fresh.Width==bounds.Width&&fresh.Height==bounds.Height&&
            fresh.Width==fresh.ClientWidth&&fresh.Height==fresh.ClientHeight&&Anchor!=null,"resize");
        Need(Seed.ChangeAt(fresh,Zones[Anchor],bounds.Location)<=.015,"anchor-changed");
        ReviewObserved(fresh,input,bounds.Location);fullChecks++;
    }
    double ReviewColor(CanvasPixels fresh,Probe p,Point origin){
        int hits=0;var b=p.Box;
        if(!new Rectangle(origin,new Size(fresh.Width,fresh.Height)).Contains(b))throw new Fault("crop");
        for(int y=b.Top;y<b.Bottom;y++){
            if((y&31)==0)Test();int start=(y-origin.Y)*fresh.Width+b.Left-origin.X;
            for(int i=start;i<start+b.Width;i++)if(CanvasPixels.Gap(fresh.ColorData[i],p.Rgb)<=p.Tolerance)hits++;
        }
        return 1000.0*hits/(b.Width*b.Height);
    }
    void ReviewObserved(CanvasPixels fresh,Input input,Point origin,bool paired=false){
        // A second option may appear while the original target stays unchanged.
        // Overlapped samples already ran all probes in Choose; fresh crops must too.
        if(!ReferenceEquals(fresh,image)&&ChoiceTap(input)){
            for(int i=0;i<choiceSignals.Length;i++){
                var p=probes[choiceSignals[i]];
                bool active=ReviewColor(fresh,p,origin)>=p.Threshold*10;
                if(active!=(i==lastChoice-1)){
                    failedProbe=choiceSignals[i];throw new Fault(active?"choice-conflict":"target-changed");
                }
            }
            choiceRechecks++;
        }
        foreach(var reference in referencedTargets){
            Need(!paired&&origin.IsEmpty&&fresh.SameSize(Seed),"landmark-review");
            Rectangle found;CanvasRegions.Relocate(Seed,fresh,reference.Box,Current,out found,focusIndex,reference.Located);
            Need(!found.IsEmpty&&found==reference.Located&&HasLandmark(reference,fresh,found),"landmark-changed");
            var cue=reference.Landmark;cue.Offset(found.X-reference.Box.X,found.Y-reference.Box.Y);
            Need(input.Image.Change(fresh,cue)<=.02&&input.Image.Change(fresh,found)<=.08,"landmark-changed");
        }
        if(input.Focus!=null){
            var focus=probes[input.Focus];var area=focus.Kind=="find"?focus.Located:focus.Box;
            if(input.Image.ChangeAt(fresh,area,origin)>.08)throw new Fault("target-changed");
            if(focus.Kind=="color"){
                double ratio=ReviewColor(fresh,focus,origin);
                int center=(area.Top+area.Height/2-origin.Y)*fresh.Width+area.Left+area.Width/2-origin.X;
                Need(ratio>=focus.Threshold*10&&Math.Abs(ratio-focus.Ratio)<=30&&
                    CanvasPixels.Gap(fresh.ColorData[center],focus.Rgb)<=focus.Tolerance,"target-changed");
            }else if(!paired&&focus.Landmark.IsEmpty){
                // Pair observations already ran global disambiguation independently.
                Rectangle hit;CanvasRegions.Relocate(Seed,fresh,focus.Box,Current,out hit,focusIndex,area);
                Need(hit==area,"target-changed");
            }
        }
        CompareLinks(fresh,origin);
        if(input.Gesture!="move"&&input.Image.ChangeAt(fresh,input.Box,origin)>.025)throw new Fault("target-changed");
        foreach(var k in Veto.Concat(Guard==null?new string[0]:new[]{Guard})){
            var p=probes[k];if(p.Kind=="sound")continue;
            bool changed;
            if(p.Kind=="color")changed=(ReviewColor(fresh,p,origin)>=p.Threshold*10)!=(k==Guard);
            else changed=input.Image.ChangeAt(fresh,p.Box,origin)>.005;
            if(changed){failedProbe=k;throw new Fault("guard-changed");}
        }
        CheckRoute(fresh,origin);
        if(!input.Observed.IsEmpty&&input.Image.ChangeAt(fresh,input.Observed,origin)>.32)throw new Fault("track-changed");
        Test();
    }
    object ExplainFailure(){
        if(Reason=="complete"||Reason=="running"||Reason=="ready")return null;
        return new{signal=failedProbe,frame=Frames,where=Location,attempted=Sent,feedback=Seen,
            unresolved=Pending,lastInputFrame=lastActionFrame,remainingMs=Math.Max(0,ActiveMillis-Now)};
    }
}
