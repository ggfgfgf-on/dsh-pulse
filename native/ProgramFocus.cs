using System;
using System.Drawing;
using System.Linq;

sealed partial class ProgramMachine {
    internal string Strategy;internal bool PairedAllowed,NeedsIndependent;
    int pairUses,fullChecks,focusResets,lookups,localStarts,localHits,globalStarts;
    readonly CanvasRegions.SearchIndex focusIndex=new CanvasRegions.SearchIndex();
    internal string StrategyLabel {get{
        switch(Strategy){
            case "strict":return "严格复核 · 每次重新读取";
            case "react":return "快速反应 · 当前窗口仍单独复核";
            case "track":return "动态跟随 · 实见位置";
            case "monitor":return "低频监控 · 只读";
            case "standard":return "常规交互 · 每次重新读取";
            default:return "动态调度 · 保留操作复核";
        }
    }}
    internal object FocusInfo(){return new{strategy=Strategy,paired=pairUses,separate=fullChecks,resets=focusResets,
        searches=lookups,localStarts,localHits,globalStarts,edgeMaps=focusIndex.Maps,localUpdates=focusIndex.Updates,
        pixelsScanned=focusIndex.Scanned,pixelsAvoided=focusIndex.Avoided};}
    // Count stable agreement only across distinct observations, never a projected point.
    void ObserveFocus(string name,Probe p,Rectangle prior,bool yes,bool same,double oldRatio){
        if(!p.WatchFocus)return;
        var area=p.Kind=="find"?p.Located:p.Box;
        bool ok=yes&&same&&previous!=null&&Frames-lastActionFrame>=2&&!area.IsEmpty;
        if(p.Kind=="find")ok=ok&&prior==area;
        else {
            int center=(area.Y+area.Height/2)*image.Width+area.X+area.Width/2;
            ok=ok&&Math.Abs(oldRatio-p.Ratio)<=30&&CanvasPixels.Gap(image.ColorData[center],p.Rgb)<=p.Tolerance&&
                CanvasPixels.Gap(previous.ColorData[center],p.Rgb)<=p.Tolerance;
        }
        if(ok){
            var core=Around(area.Left+area.Width/2,area.Top+area.Height/2);
            ok=area.Contains(core)&&image.Change(previous,core)==0&&image.Change(previous,area)<=.08;
        }
        if(!ok&&p.Settled>0)focusResets++;
        p.Settled=!yes?0:ok?p.Settled+1:1;
        values[name+".settled"]=p.Settled;
    }
    Rectangle FocusBox(Node n,Rectangle zone){
        var p=probes[n.Focus];
        Need(p.State==1&&p.Why==null&&p.Settled>=2&&Frames-lastActionFrame>=2,"focus-unstable");
        var area=p.Kind=="find"?p.Located:p.Box;
        var point=Around(area.X+area.Width/2,area.Y+area.Height/2);
        Need(area.Contains(point)&&zone.Contains(point),"out-of-zone");
        return point;
    }
    // Only the browser owner can opt in. Both observations independently ran
    // all sensors, guards and anchor checks, including global ambiguity checks.
    internal bool ReviewPair(Input input){
        if(referencedTargets.Length>0||!PairedAllowed||Strategy!="react"||input.Focus==null||input.Hold!=0||input.Gesture!="tap"||
            previous==null||Frames-lastActionFrame<2||!ReferenceEquals(input.Image,image)||
            Decibels!=0||ProofCount>0||Guard!=null&&probes[Guard].Kind!="color"||
            Veto.Any(k=>probes[k].Kind!="color")||Now-step>65||image.Age>65||previous.Age>130)return false;
        Test();CheckRules();CheckImage(previous);CheckImage(image);
        var target=probes[input.Focus];
        if(target.Settled<2||target.State!=1||target.Why!=null||previous.Change(image,input.Box)!=0)return false;
        var prior=new Input{Gesture=input.Gesture,Image=previous,Box=input.Box,Observed=input.Observed,Focus=input.Focus};
        ReviewObserved(image,prior,System.Drawing.Point.Empty,true);pairUses++;return true;
    }
    Probe[] focusChecks;bool fixedTargets;
    Probe[] referencedTargets;
    void PlanFocusChecks(){
        referencedTargets=probes.Values.Where(p=>!p.Landmark.IsEmpty).ToArray();
        if(Limit>0)foreach(var p in referencedTargets)p.WatchFocus=true;
        focusChecks=probes.Values.Where(p=>p.WatchFocus).ToArray();
        fixedTargets=Limit>0&&!probes.Values.Any(p=>p.Kind=="find"||p.Kind=="track");
    }
    void ScheduleNext(int delay,bool events,string purpose){
        Purpose=purpose;
        bool interactive=Strategy=="react"||Strategy=="track"||Strategy=="auto"&&(Profile=="fast"||Profile=="auto");
        CanUseAhead=interactive&&events&&delay==0&&purpose!="read"&&Tick<=32;
        // Overlapping frames can help find the first candidate, but a
        // potential confirming observation must start after that one arrived.
        NeedsIndependent=false;
        if(PairedAllowed&&Strategy=="react")foreach(var p in focusChecks){
            if(p.Settled>0){NeedsIndependent=true;break;}
        }
        // Fixed-zone inputs usually cost less to recheck as a crop.
        bool cheap=fixedTargets;
        // An ack already lies beyond the input fence. A full independent
        // successor can cover the next moving-target search without a gap.
        bool receiptAhead=purpose=="ack"&&!cheap&&Frames>0&&lastWork<=Math.Min(55,Gap/4);
        AllowAhead=CanUseAhead&&PrefetchSafe&&!NeedsIndependent&&(purpose!="ack"||receiptAhead)&&spacing<=32&&
            (!cheap||Strategy=="react"||purpose=="wait"&&!Pending);
    }
}
