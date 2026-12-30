using System;
using System.Collections.Generic;
using System.Linq;

sealed partial class ProgramMachine {
    sealed class Relation {
        internal string A,B;internal Probe Left,Right;
        internal int Frame,LeftSegment,RightSegment,Pairs,Continuations,Joint,PeakJoint,Breaks,ReadAt;
        internal double Distance=-1,Approach;
        internal void Update(int frame,int w,int h,int at,int continuityMs){
            bool adjacent=Frame==frame-1&&Distance>=0&&LeftSegment==Left.Segment&&RightSegment==Right.Segment&&at-ReadAt<=continuityMs;
            ReadAt=at;
            Frame=frame;LeftSegment=Left.Segment;RightSegment=Right.Segment;Approach=0;
            bool both=CurrentObject(Left)&&CurrentObject(Right);
            if(Joint>0&&(!both||!adjacent))Breaks++;
            if(!both){Distance=-1;Joint=0;return;}
            Joint=adjacent?Joint+1:1;PeakJoint=Math.Max(PeakJoint,Joint);
            double dx=(Left.X-Right.X)*w/1000,dy=(Left.Y-Right.Y)*h/1000;
            double distance=Math.Sqrt(dx*dx+dy*dy);
            if(adjacent){Approach=Distance-distance;Continuations++;}
            Distance=distance;Pairs++;
        }
        internal object Report(){return new{a=A,b=B,observed=Pairs,continuous=Continuations,
            state=Joint>=2?"continuous":Joint==1?"first-pair":Breaks>0?"rechecking":"not-paired",
            trendAvailable=Joint>=2,joint=Joint,peakJoint=PeakJoint,breaks=Breaks,distancePx=Math.Round(Distance,2),closingPx=Math.Round(Approach,2),frame=Frame};}
    }
    readonly List<Relation> relations=new List<Relation>();
    readonly Queue<object> transitions=new Queue<object>();
    long environmentEdges;int relationsAt;
    static bool CurrentObject(Probe p){
        return p.State==1&&p.Why==null&&(p.Kind=="track"?Locked(p):p.Kind=="find"&&p.Stable>=2&&!p.Located.IsEmpty);
    }
    Func<double> RelationValue(string op,string a,string b){
        Need(a!=b&&probes.ContainsKey(a)&&probes.ContainsKey(b),"relation");
        foreach(string key in new[]{a,b})Need(probes[key].Kind=="find"||probes[key].Kind=="track","relation");
        var rel=relations.FirstOrDefault(x=>x.A==a&&x.B==b||x.A==b&&x.B==a);
        if(rel==null){
            Need(relations.Count<16,"relations");
            rel=new Relation{A=a,B=b,Left=probes[a],Right=probes[b]};relations.Add(rel);
        }
        return ()=>op=="distance"?rel.Distance:op=="joint"?rel.Joint:rel.Approach;
    }
    void UpdateEnvironment(){
        foreach(var r in relations)r.Update(Frames,image.Width,image.Height,lastFrame,ContinuityMs);
        relationsAt=Now;
    }
    void RememberEdge(string name,Probe p,bool visible,int at){
        if(visible==p.LastVisible&&p.State>=0)return;
        if(transitions.Count==32)transitions.Dequeue();
        transitions.Enqueue(new{signal=name,visible,frame=Frames,ms=at,segment=p.Segment,reason=p.Why});
        environmentEdges++;
    }
    object EnvironmentReport(){
        return new{atMs=relationsAt,edges=environmentEdges,omitted=environmentEdges-transitions.Count,
            recent=transitions.ToArray(),relations=relations.Select(r=>r.Report()).ToArray(),historical=true};
    }
}
