using System;
using System.Linq;
using System.Collections.Generic;

sealed partial class ProgramMachine {
    internal string FirstSignal,SecondSignal;internal int PairWindow;
    internal double AudioAt=-1;internal int AudioBlocks,AudioGaps;
    readonly Queue<object> timeline=new Queue<object>();
    int pairCount,unpaired,clockSkips,quietFrames,bursts,reductions,resourceHold;
    double firstAt=-1,secondAt=-1,cpuRatio;int budgetAt;long budgetCpu;
    bool accelerated;int recoverySamples,loadSamples,nearGaps,lastWork;
    double captureAverage,judgeAverage;
    int spikeDebt,lowRateFrames,pressureWindows,peakGapRecent;
    readonly int[] recentGaps=new int[32];int gapCursor;
    internal bool PrefetchSafe {get{return Pending||spikeDebt==0&&resourceHold<32;}}
    void ObserveCost(int readMs,int judgeMs,int gap){
        double weight=Frames<8?1.0/Frames:.125;
        captureAverage+=(readMs-captureAverage)*weight;judgeAverage+=(judgeMs-judgeAverage)*weight;
        recentGaps[gapCursor++%recentGaps.Length]=gap;
        if(gap>Gap*.75){nearGaps++;spikeDebt=12;}
        else if(spikeDebt>0&&gap<Gap/2)spikeDebt--;
        if((Frames&7)==0)peakGapRecent=recentGaps.Max();
        lastWork=Math.Max(readMs+judgeMs,(int)Math.Ceiling(captureAverage+judgeAverage));
    }
    void RecordEdge(string name,Probe p,int observed){
        if(Value(name+".rise")==0)return;
        double at=p.Kind=="sound"?AudioAt:observed;
        if(at<0||at>Now+5||Now-at>Math.Min(Gap,200)){clockSkips++;return;}
        if(timeline.Count==24)timeline.Dequeue();
        timeline.Enqueue(new{signal=name,kind=p.Kind,ms=(int)at,frame=Frames,lagMs=(int)Math.Max(0,Now-at)});
        if(name==FirstSignal)firstAt=at;if(name==SecondSignal)secondAt=at;
    }
    internal void BreakTimeline(){firstAt=secondAt=-1;clockSkips++;}
    void Align(int at){
        if(PairWindow==0)return;
        values["coincide"]=0;values["skew"]=0;
        if(firstAt>=0&&at-firstAt>PairWindow){firstAt=-1;unpaired++;}
        if(secondAt>=0&&at-secondAt>PairWindow){secondAt=-1;unpaired++;}
        if(firstAt<0||secondAt<0)return;
        double skew=secondAt-firstAt;
        if(Math.Abs(skew)<=PairWindow){
            values["coincide"]=1;values["skew"]=Math.Round(skew);pairCount++;firstAt=secondAt=-1;
        }
    }
    internal object TimeEvidence(){return new{events=timeline.ToArray(),first=FirstSignal,second=SecondSignal,windowMs=PairWindow,
        pairs=pairCount,expired=unpaired,clockSkips,audioBlocks=AudioBlocks,audioGaps=AudioGaps,causal=false};}
    // Use a bounded, local pressure signal; a pending receipt must not slow down.
    void Pressure(){
        if((Profile!="auto"&&Strategy!="monitor"&&Strategy!="track")||cpuMs<0||Now-budgetAt<450)return;
        int at=Now;cpuRatio=(double)Math.Max(0,cpuMs-budgetCpu)/Math.Max(1,at-budgetAt);
        budgetAt=at;budgetCpu=cpuMs;
        loadSamples++;
        if(cpuRatio>.78||currentMiB>380||judgeAverage>Math.Max(16,Tick*1.5)){
            pressureWindows++;resourceHold=Math.Min(48,resourceHold+8);recoverySamples=0;
        }else if(cpuRatio<.62&&currentMiB<330&&++recoverySamples>=2){
            resourceHold=Math.Max(0,resourceHold-8);recoverySamples=0;
        }else if(cpuRatio>=.62||currentMiB>=330)recoverySamples=0;
    }
    void Pace(){
        if(Strategy=="strict"){spacing=Math.Max(Tick,Math.Min(cost+8,Gap/3));return;}
        if(Pending||Strategy=="react"||Profile=="fast"&&Strategy!="monitor"){spacing=Tick;return;}
        if(spikeDebt>0){spacing=Tick;lowRateFrames++;return;}
        bool urgent=probes.Values.Any(p=>p.Kind=="track"&&p.State==1||p.Stable<3);
        if(Profile=="auto"||Strategy=="track"||Strategy=="monitor"){
            bool moving=probes.Values.Any(p=>p.State==1&&(p.Kind=="motion"||p.Kind=="diff"||p.Kind=="find"&&(p.Stable<3||Math.Abs(p.Dx)+Math.Abs(p.Dy)>0)));
            bool active=urgent||Decibels!=0||moving||Strategy=="track"&&probes.Values.Any(p=>p.Kind=="track"&&p.MissMs<220);
            if(active){if(!accelerated)bursts++;accelerated=true;quietFrames=0;}
            else {quietFrames=Math.Min(1000,quietFrames+1);if(quietFrames>=6)accelerated=false;}
            int cap=Math.Max(Tick,Math.Min(Strategy=="monitor"?600:Strategy=="track"?64:125,Gap/3));
            int floor=accelerated?Tick:Math.Min(cap,Tick+quietFrames*(Strategy=="monitor"?15:2));
            // Leave room for a slower next acquisition, especially on quiet screens.
            cap=Math.Max(Tick,Math.Min(cap,Gap-lastWork*2));
            int delay=accelerated?Math.Min(8,resourceHold):resourceHold;
            spacing=Math.Max(Tick,Math.Min(cap,floor+delay));
            if(delay>0)highLoad++;if(spacing>Tick)reductions++;return;
        }
        int rest=Profile=="quiet"?Math.Min(110,Math.Max(25,cost)):Math.Min(40,cost/5);
        if(urgent&&Profile!="quiet")rest=Math.Min(5,rest);
        backoff=!urgent&&cost>=Math.Max(28,Tick*2)?Math.Min(64,backoff+4):Math.Max(0,backoff-(urgent?16:3));
        if(backoff>0)highLoad++;
        int maximum=probes.Values.Any(p=>p.Kind=="track")?Math.Min(Gap/2,180):Gap/2;
        int target=Math.Max(Tick,Math.Min(maximum,cost+rest+backoff));
        spacing=Frames==1?target:Math.Max(Tick,(3*spacing+target)/4);
    }
    internal object PaceReport(){return new{profile=Profile,strategy=Strategy,bursts,reductions,intervalMs=spacing,pressureMs=resourceHold,
        loadSamples,currentMiB,nearGaps,quietFrames,pressureWindows,deadlineRecoveries=lowRateFrames,peakGapRecent,captureAverageMs=Math.Round(captureAverage,2),
        decisionAverageMs=Math.Round(judgeAverage,2),cpuPerCore=budgetAt>0?(double?)Math.Round(cpuRatio,3):null};}
}
