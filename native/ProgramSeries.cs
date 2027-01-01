using System;
using System.Collections.Generic;
using System.Linq;
using Map = System.Collections.Generic.Dictionary<string,object>;

// Single-use, pre-reviewed stages. The caller supplies transport and window
// checks only. A stage cannot grant the next stage more time or more input.
sealed class ProgramSeries {
    internal readonly ProgramMachine[] Parts;readonly string[][] carry;
    internal readonly int Millis,Limit;internal int Index;
    internal string[] Imported(int i){return carry[i].ToArray();}
    internal int Sent {get{return priorSent+Current.Sent;}}
    internal int Seen {get{return priorSeen+Current.Seen;}}
    internal int Frames {get{return priorFrames+Current.Frames;}}
    internal ProgramMachine Current {get{return Parts[Index];}}
    internal bool Pending {get{return Sent!=Seen;}}
    readonly List<object> history=new List<object>();
    int priorSent,priorSeen,priorFrames,priorMs,priorGap;bool used;
    internal ProgramSeries(ProgramMachine[] parts,string[][] imports){
        if(parts.Length<1||imports.Length!=parts.Length)throw new ProgramMachine.Fault("stages");
        Parts=parts;carry=imports;
        long ms=parts.Sum(p=>(long)p.ApprovedMillis),inputs=parts.Sum(p=>(long)p.Limit);
        if(ms>ProgramMachine.ProgramNumber||inputs>ProgramMachine.ProgramNumber)throw new ProgramMachine.Fault("budget");
        Millis=(int)ms;Limit=(int)inputs;
        for(int i=0;i<parts.Length;i++){
            parts[i].ValidateLink(i==0?null:parts[i-1]);
            if(i<parts.Length-1&&parts[i].Settle<40)throw new ProgramMachine.Fault("finish");
            if(imports[i].Length>16||i==0&&imports[i].Length!=0||imports[i].Distinct().Count()!=imports[i].Length)throw new ProgramMachine.Fault("carry");
        }
    }
    internal object Status(bool final){return Current.Status(final,Index+1,Parts.Length,priorSent,priorSeen,priorFrames,priorMs,priorGap,history.ToArray());}
    internal void Run(Func<bool> live,Action<int,ProgramMachine> execute,Action<object> progress){
        if(used)throw new ProgramMachine.Fault("used");used=true;
        while(true){
            var machine=Current;machine.Outgoing=Index+1<Parts.Length;
            if(!live())throw new OperationCanceledException();
            if(Index!=0)machine.BindLink(Parts[Index-1]);
            if(Index!=0&&carry[Index].Length>0)machine.Import(Parts[Index-1].Transfer(carry[Index]));
            machine.Progress=p=>progress(Status(false));
            execute(Index,machine);
            if(machine.Reason!="complete"||machine.Pending||Index+1>=Parts.Length)return;
            if(!live())throw new OperationCanceledException();
            history.Add(new{stage=Index+1,reason=machine.Reason,frames=machine.Frames,sent=machine.Sent,seen=machine.Seen,elapsedMs=machine.Elapsed,finish=machine.FinishLabel,outcome=machine.Outcome(),metrics=machine.Metrics()});
            priorSent=Sent;priorSeen=Seen;priorFrames=Frames;priorMs+=machine.Elapsed;priorGap=Math.Max(priorGap,machine.LongestGap);Index++;
        }
    }
}

sealed partial class FlowDesk {
    sealed class ProgramJob {
        internal ProgramWindow[] Windows;internal ProgramSeries Run;internal string Request,Prior,Title,Lease,Cadence;internal int Revision;internal string[] ResumeKeys;internal string LastInputWindow;
        internal string Route {get{return String.Join(" → ",Windows.Select(w=>w.Slot));}}
        internal string RouteLabel {get{return Windows.Length<=6?Route:Windows.Length+" 段，按列表顺序核对";}}
    }
    void OfferProgram(SharedScene scope,Map packet,string request,int rev,Func<bool> live,bool checkOnly){
        var canvas=scope.Canvas;string lease=scope.Id;int at=0;
        Action<string> reject=why=>emit(new{kind="flow-scene-reply",lease,id=request,status="blocked",reason=why});
        if(canvas.SystemMode||canvas.Timeline||canvas.Other!=null||held||hasTail){reject("scope");return;}
        var title=SceneText(packet,"title");var machines=new List<ProgramMachine>();var windows=new List<ProgramWindow>();var imports=new List<string[]>();
        try{
            if(String.IsNullOrWhiteSpace(title)||title.Length>100||title.Any(Char.IsControl))throw new ArgumentException();
            foreach(var entry in ((System.Collections.IEnumerable)packet["parts"]).Cast<Map>()){
                at++;
                var view=ProgramView(canvas,SceneText(entry,"view"));
                if(view==null||SceneText(entry,"tag")!=view.Tag||WindowTag(view.App)!=view.Tag){reject("scope");return;}
                var seed=view.Last;
                if(seed==null||seed.Id==view.Offered||seed.Id!=SceneText(entry,"frame")||seed.Age>=60000){reject("stale");return;}
                var memory=at==1&&packet.ContainsKey("memory")?(Map)packet["memory"]:null;
                var m=new ProgramMachine(seed,(Map)entry["program"],memory);
                var carry=entry.ContainsKey("carry")?((System.Collections.IEnumerable)entry["carry"]).Cast<string>().ToArray():new string[0];
                machines.Add(m);imports.Add(carry);windows.Add(view);
            }
            var series=new ProgramSeries(machines.ToArray(),imports.ToArray());
            var job=new ProgramJob{Run=series,Windows=windows.ToArray(),Request=request,Title=title,Lease=lease,Revision=rev,ResumeKeys=packet.ContainsKey("memory")?((Map)packet["memory"]).Keys.ToArray():new string[0]};
            if(packet.ContainsKey("cadence")){
                var note=packet["cadence"] as Map;
                if(note==null||machines.Count!=1||series.Limit!=0||series.Current.Strategy!="monitor"||
                   !(note["prior"] is int)||!(note["samples"] is int))throw new ProgramMachine.Fault("cadence");
                int old=(int)note["prior"],count=(int)note["samples"];
                if(old<8||old>=series.Current.Tick||series.Current.Tick>old*2||count<2||count>8)throw new ProgramMachine.Fault("cadence");
                job.Cadence="参考近期 "+count+" 次只读观察，间隔 "+old+" → "+series.Current.Tick+" 毫秒";
            }
            long remaining=scope.Until-clock.ElapsedMilliseconds;
            if(series.Millis+500L*at>remaining){reject(remaining<=0?"scene-expired":"lease-short");return;}
            if(checkOnly){
                if(!live()){reject("stale");return;}
                emit(new{kind="flow-scene-reply",lease,id=request,status="ok",picture=new{ok=true,route=job.Route,maxMs=series.Millis,limit=series.Limit,remainingMs=scope.Until-clock.ElapsedMilliseconds,
                    stages=machines.Select((m,i)=>new{view=windows[i].Slot,ms=m.ApprovedMillis,triggerMs=m.Millis,limit=m.Limit,compare=m.LinkLabel,rights=m.Rights.ToArray(),routes=m.RouteInfo,carry=i==0?job.ResumeKeys:series.Imported(i),guard=m.Guard,veto=m.Veto,entry=m.EntryLabel,finish=m.FinishLabel,sensors=m.Sensors.Count,profile=m.Profile,strategy=m.Strategy,capture=m.CaptureMode}).ToArray()}});return;
            }
            using(FlowStore.Lock()){
                var last=FlowStore.Previous();job.Prior=FlowStore.Ref(last);
                if(FlowStore.HasRemainder(last)||FlowStore.WaitingBusiness(last)||last!=null&&last.Unresolved){reject("busy");return;}
            }
            if(!live()){reject("stale");return;}
            foreach(var v in windows){v.Offered=v.Last.Id;if(canvas.Pool==null)canvas.OfferedFrame=v.Offered;}
            canvasReview=request;emit(new{kind="flow-scene-reply",lease,id=request,status="ok"});
            BeginInvoke(new Action(()=>ReviewProgram(scope,job)));
        }catch(Exception ex){
            var failure=ex as ProgramMachine.Fault;string code=failure==null?"invalid":failure.Code;
            if(checkOnly)emit(new{kind="flow-scene-reply",lease,id=request,status="ok",picture=new{ok=false,stage=at,reason=code}});
            else reject("program-"+code);
        }
    }
}
