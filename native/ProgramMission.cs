using System;
using System.Collections.Generic;
using System.Linq;
using System.Drawing;

sealed partial class ProgramMachine {
    // Automatic correction is confined to choosing a newly observed,
    // predeclared state. It does not bypass approval or repeat an input.
    int resolveCalls,resolveHits,resolveConflicts,alternativeHits;
    int routeReads,routeActions,routeWaits;string routeSignal;
    readonly List<string> routeTaken=new List<string>(),routeSeen=new List<string>(),routeAreas=new List<string>();
    internal string BranchResult {get{return String.Join("；",routeTaken.Select((key,i)=>
        key+" → "+routeAreas[i]+(i<routeSeen.Count?" 已见反馈":" 已尝试，反馈未决")));}}
    void MarkRoute(Input input){
        if(routeSignal==null)return;
        routeTaken.Add(routeSignal);routeAreas.Add(input.Zone);routeActions++;
    }
    readonly List<string> routeLabels=new List<string>();
    internal string RouteInfo {get{return String.Join(System.Environment.NewLine,routeLabels);}}
    object MissionReport(){return new{resolveCalls,resolveHits,resolveConflicts,alternativeHits,
        routeReads,routeActions,routeWaits,routeRechecks,taken=routeTaken.ToArray(),zones=routeAreas.ToArray(),confirmed=routeSeen.ToArray(),
        pending=routeTaken.Skip(routeSeen.Count).ToArray(),active=routeSignal};}

    int routeUntil,routeRechecks;string[] routeKeys;
    void PlanRoute(Node node,object[] rows,object time,object stable){
        Need(endCheck!=null&&Settle>=40&&goals.All(g=>probes[g.Key].Kind=="color")&&
            rows.Length>0&&rows.Length<=6&&rows.Length==functions.Count&&Limit>0,"route-spec");
        node.Time=Int(time,40,Millis);node.Hold=Int(stable,20,node.Time);
        var names=new List<string>();var actions=new List<string>();var centers=new HashSet<Point>();
        foreach(var row in rows){
            var pair=ListOf(row);Need(pair.Length==2,"route-spec");
            string key=Id(pair[0]),fn=Id(pair[1]);
            Need(!names.Contains(key)&&!actions.Contains(fn)&&probes.ContainsKey(key)&&probes[key].Kind=="color"&&
                functions.ContainsKey(fn),"route-spec");
            var body=functions[fn];
            Need(body.Length==2&&body[0].Op=="send"&&body[0].Name=="tap"&&body[0].Hold==0&&
                body[0].A==null&&body[0].Focus==null&&body[1].Op=="ack","route-spec");
            var box=Zones[body[0].Other];
            Need(centers.Add(Seed.ClientPoint(box.Left+box.Width/2,box.Top+box.Height/2)),"route-spec");
            PrepareChoice(key);names.Add(key);actions.Add(fn);
            routeLabels.Add(key+" 成立 → 点击 "+body[0].Other+"，核对 "+body[1].Name+" = "+body[1].Expected);
        }
        node.Choices=routeKeys=names.ToArray();node.Routes=actions.ToArray();
        routeLabels.Insert(0,"冲突时等待，唯一稳定后自动继续。分支选择限 "+node.Time+" 毫秒，稳定至少 "+node.Hold+" 毫秒。");
    }
    void CheckRoute(CanvasPixels fresh,Point origin){
        if(routeSignal==null)return;
        foreach(string key in routeKeys){
            var p=probes[key];bool yes=ReviewColor(fresh,p,origin)>=p.Threshold*10;
            Need(yes==(key==routeSignal),"route-changed");
        }
        bool done=true;foreach(var g in goals){
            var p=probes[g.Key];if((ReviewColor(fresh,p,origin)>=p.Threshold*10)!=(g.Value==1)){done=false;break;}
        }
        Need(!done,"route-changed");
    }
    void Pursue(Node n){
        int end=Now+n.Time,previousPick=-1,since=-1;
        while(Now<end){
            Location=n.At;Sample(0,true,"route");routeReads++;
            if(Now>=end)break;
            if(GoalsSatisfied()){lastActionFrame=Frames;return;}
            failedProbe=null;int pick=SingleCurrent(n.Choices);
            if(pick<0||routeTaken.Contains(n.Choices[pick])){
                if(pick==-2)resolveConflicts++;routeWaits++;previousPick=-1;continue;
            }
            if(previousPick!=pick){since=Now;previousPick=pick;continue;}
            if(Now-since<n.Hold||!StableChoice(n.Choices[pick],2))continue;
            var body=functions[n.Routes[pick]];int before=Sent;
            routeSignal=n.Choices[pick];routeUntil=end;
            try{
                Location=body[0].At;BoundStep();Send(body[0],body[1]);
                Need(routeTaken.Count==routeSeen.Count+1,"route-mark");
            }catch(Fault f){
                if(f.Code!="route-changed"||Sent!=before||Pending)throw;
                routeRechecks++;previousPick=-1;continue;
            }finally{routeSignal=null;routeUntil=0;}
            Location=body[1].At;BoundStep();Poll(body[1],true);routeSeen.Add(n.Choices[pick]);
            previousPick=-1;
        }
        throw new Fault("route-timeout");
    }

    void PrepareChoice(string key){
        Need(probes.ContainsKey(key),"resolve-spec");var p=probes[key];
        Need(p.Kind=="color"||p.Kind=="find"||p.Kind=="track","resolve-spec");
        if(p.Kind!="track"){Need(p.Box.Width>=5&&p.Box.Height>=5,"focus-size");p.WatchFocus=true;}
    }
    int SingleCurrent(string[] keys){
        int pick=-1;
        for(int i=0;i<keys.Length;i++){
            var p=probes[keys[i]];
            if(p.Why!=null&&p.Why!="missing")return -2;
            if(p.State!=1||p.Why!=null)continue;
            if(pick!=-1)return -2;pick=i;
        }
        return pick;
    }
    bool StableChoice(string key,int count){
        var p=probes[key];
        return p.Kind=="track"?Locked(p)&&p.Stable>=count:p.State==1&&p.Why==null&&p.Settled>=count;
    }
    void Resolve(Node n){
        Need(!Pending&&!lists.ContainsKey(n.Name),"resolve-spec");
        int start=Now,prior=-1,consecutive=0;resolveCalls++;
        do{
            Sample(0,true,"resolve");if(Now-start>n.Time)break;
            int k=SingleCurrent(n.Choices);
            if(k<0){if(k==-2)resolveConflicts++;prior=-1;consecutive=0;continue;}
            consecutive=prior==k?consecutive+1:1;prior=k;
            if(consecutive>=n.MinimumFrames&&StableChoice(n.Choices[k],n.MinimumFrames)){
                values[n.Name]=k+1;resolveHits++;if(k>0)alternativeHits++;return;
            }
        }while(Now-start<n.Time);
        values[n.Name]=0;lastActionFrame=Frames;receiptFrame=-1;
    }
}
