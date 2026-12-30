using System;
using System.Linq;
using Map=System.Collections.Generic.Dictionary<string,object>;

sealed partial class ProgramMachine {
    // A short history of actual observations. Never promote the previous
    // position or a projected point into an actionable observation.
    void Remember(string key,Probe p,bool visible,int at){
        bool seen=visible&&p.Why==null;RememberEdge(key,p,seen,at);
        if(p.State>=0&&seen!=p.LastVisible)p.Transitions++;
        p.LastVisible=seen;p.RecentMask=((p.RecentMask<<1)|(seen?1:0))&255;
        int bits=p.RecentMask,count=0;while(bits!=0){bits&=bits-1;count++;}
        p.Recent=count;
        if(seen){if(p.VisibleSince<0)p.VisibleSince=at;p.LastSeenAt=at;}else p.VisibleSince=-1;
        values[key+".recent"]=count;values[key+".changes"]=p.Transitions;
        values[key+".visibleMs"]=p.VisibleSince<0?0:at-p.VisibleSince;
        values[key+".sinceSeen"]=p.LastSeenAt<0?-1:at-p.LastSeenAt;
        values[key+".jitter"]=p.Kind=="track"&&seen?p.Jitter:0;
    }

    sealed class LinkPair {internal string From,Here;internal int Tolerance;internal double Baseline,Deviation;}
    LinkPair[] links=new LinkPair[0];int linkReads,maxLinkAge,requiredLinkReads=2;bool boundLink;
    long linkAge,sourceRequestedAt;
    internal string HereSignal {get{return links.Length==0?null:links[0].Here;}}
    internal string FailedPair {get{
        if(Reason!="handoff-mismatch")return null;
        var pair=links.FirstOrDefault(l=>l.Here==failedProbe);
        return pair==null?null:pair.From+" → "+pair.Here;
    }}
    internal string LinkLabel {get{return links.Length==0?null:String.Join("；",links.Select(l=>l.From+" → "+l.Here+" 差 ≤ "+l.Tolerance+"‰"))+
        " · 新图 "+requiredLinkReads+" 次"+(maxLinkAge>0?" · 来源限 "+maxLinkAge+" 毫秒":"");}}
    void ConfigureLinks(object raw){
        var spec=raw as Map;object[] rows;
        if(spec==null)rows=new[]{raw};
        else{
            Need((spec.Count==2||spec.Count==3&&spec.ContainsKey("reads"))&&spec.ContainsKey("pairs")&&spec.ContainsKey("maxAgeMs"),"handoff-spec");
            if(spec.ContainsKey("reads"))requiredLinkReads=Int(spec["reads"],2,5);
            maxLinkAge=Int(spec["maxAgeMs"],100,60000);rows=ListOf(spec["pairs"]);
            Need(maxLinkAge>(requiredLinkReads-1)*Tick,"handoff-budget");
        }
        Need(rows.Length>=1&&rows.Length<=6,"handoff-spec");
        links=rows.Select(row=>{
            var f=ListOf(row);Need(f.Length==3,"handoff-spec");
            var link=new LinkPair{From=Id(f[0]),Here=Id(f[1]),Tolerance=Int(f[2],0,1000)};
            Need(probes.ContainsKey(link.Here)&&probes[link.Here].Kind=="color","handoff-spec");return link;
        }).ToArray();
        Need(links.Select(l=>l.Here).Distinct().Count()==links.Length&&links.Select(l=>l.From).Distinct().Count()==links.Length,"handoff-spec");
    }
    internal void ValidateLink(ProgramMachine from){
        foreach(var l in links)Need(from!=null&&from.probes.ContainsKey(l.From)&&from.probes[l.From].Kind=="color"&&
            from.goals.ContainsKey(l.From)&&from.goals[l.From]==1,"handoff-spec");
    }
    internal void BindLink(ProgramMachine from){
        if(links.Length==0)return;ValidateLink(from);
        Need(!from.Pending&&from.Reason=="complete"&&from.Outgoing&&from.image!=null,"handoff-changed");
        foreach(var l in links){var p=from.probes[l.From];Need(p.State==1&&p.Why==null,"handoff-changed");l.Baseline=p.Ratio;}
        // Include capture, history serialization and the switch itself.
        // The prior machine stopwatch has already stopped at this point.
        sourceRequestedAt=Math.Min(from.requestedAt,from.image.Taken);boundLink=true;
    }
    void CheckLinkAge(){
        if(links.Length==0||Sent>0)return;Need(boundLink,"handoff-spec");
        linkAge=(System.Diagnostics.Stopwatch.GetTimestamp()-sourceRequestedAt)*1000/System.Diagnostics.Stopwatch.Frequency;
        Need(maxLinkAge==0||linkAge<=maxLinkAge,"handoff-expired");
    }
    void VerifyLink(){
        if(links.Length==0)return;CheckLinkAge();Location="compare";
        for(int i=0;i<requiredLinkReads;i++){
            long request=System.Diagnostics.Stopwatch.GetTimestamp();
            Sample(i==0?0:Math.Min(40,Tick),false);CheckLinkAge();
            Need(image.Taken>=request,"handoff-expired");linkReads++;
        }
    }
    void CompareLinks(CanvasPixels fresh,System.Drawing.Point origin){
        if(links.Length==0||Sent>0)return;CheckLinkAge();
        foreach(var l in links){
            var p=probes[l.Here];double ratio=fresh==null?p.Ratio:ReviewColor(fresh,p,origin);
            double deviation=Math.Abs(ratio-l.Baseline);l.Deviation=Math.Max(deviation,l.Deviation);
            if(ratio<p.Threshold*10||deviation>l.Tolerance){failedProbe=l.Here;throw new Fault("handoff-mismatch");}
        }
    }
    object LinkReport(){return links.Length==0?null:new {from=links[0].From,here=HereSignal,tolerance=links[0].Tolerance,
        pairs=links.Select(l=>new{from=l.From,here=l.Here,tolerance=l.Tolerance,largestDelta=Math.Round(l.Deviation,1)}).ToArray(),
        maxAgeMs=maxLinkAge,ageMs=linkAge,reads=linkReads,requiredReads=requiredLinkReads,verified=boundLink&&linkReads==requiredLinkReads&&Reason!="handoff-mismatch"&&Reason!="handoff-expired",businessConfirmed=false};}

    int recoveryUntil,reacquireReads,refreshAttempts,refreshed,searchAttempts,searchSuccess,searchMisses;
    internal string ComparisonText {get{return HereSignal==null?"本段未设置颜色对照。":
        Reason=="handoff-expired"?"来源证据已过期。":Reason=="handoff-mismatch"?"两段画面不一致。":linkReads==requiredLinkReads?"颜色对照通过，仅为画面证据。":"颜色对照未完成。";}}
    internal string ObservationText {get{
        string text=observationWindows>0?"稳定片段 "+observationHits+" 次，不确定 "+observationUncertain+" 帧。":"";
        if(refreshAttempts>0)text+="移动前重看 "+refreshAttempts+" 次，重新定位后派发 "+refreshed+" 次。";
        if(searchAttempts>0)text+="重新定位成功 "+searchSuccess+" / "+searchAttempts+" 次。";
        if(resolveCalls>0)text+="候选定位 "+resolveHits+" / "+resolveCalls+"，备用命中 "+alternativeHits+"，超时 "+(resolveCalls-resolveHits)+"。";
        if(routeLabels.Count>0)text+=routeActions==0?"没有尝试分支输入。":BranchResult+"。";
        if(HereSignal!=null)text+=ComparisonText;
        if(FinishLabel!=null)text+=Reason=="complete"?"已观察到结束条件。":"未完成结果核验。";
        return text;
    }}
    void Locate(Node n){
        Need(!Pending&&!lists.ContainsKey(n.Name),"locate");
        var p=probes[n.Other];int start=Now,firstFrame=Frames;searchAttempts++;
        do{
            Sample(0,true,"locate");if(Now-start>n.Time)break;
            int stable=p.Kind=="track"?(Locked(p)?p.Stable:0):p.Settled;
            if(p.State==1&&p.Why==null&&stable>=n.MinimumFrames&&Frames-firstFrame>=n.MinimumFrames){
                values[n.Name]=1;searchSuccess++;return;
            }
        }while(Now-start<n.Time);
        searchMisses++;values[n.Name]=0;lastActionFrame=Frames;receiptFrame=-1;
    }
    void Dispatch(Node n,Node ack){
        if(n.Relock==0){Send(n,ack);return;}
        Need(n.Follow!=null&&n.Name=="move"&&n.MaxStep>0&&n.Hold==0&&!Pending&&n.RetryIf!=null,"follow");
        var p=probes[n.Follow];int segment=p.Segment,issued=Sent,until=Now+n.Relock;
        Need(segment>0&&Locked(p)&&n.RetryIf()!=0,"track-uncertain");
        try{Send(n,ack);return;}catch(Fault f){
            if(f.Code!="track-changed"||Sent!=issued||Pending)throw;
        }
        // Only a pre-dispatch target change can trigger recovery. Never retry
        // an input, a lost identity, a guard failure or an unknown receipt.
        refreshAttempts++;int consecutive=0;
        while(Now<until){
            Test();Need(!Pending&&Sent==issued,"duplicate");
            Sample(0,true,"reacquire");reacquireReads++;
            Need(p.Found&&p.Segment==segment&&p.Why==null,"track-uncertain");
            if(Now>=until)break;
            if(!Locked(p)||n.RetryIf()==0){consecutive=0;continue;}
            if(++consecutive<Math.Max(2,n.MinimumFrames))continue;
            recoveryUntil=until;
            try{Send(n,ack);refreshed++;return;}finally{recoveryUntil=0;}
        }
        throw new Fault("reacquire-timeout");
    }
}
