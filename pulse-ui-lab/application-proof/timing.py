"""Measure independent paint clocks and actual native acceptance; grade against the v42 oracle."""
from pathlib import Path
import hashlib,json,sys,gzip,numpy as np,collections,math
base=Path(__file__).resolve().parent;prev=base.parent/"temporal-events";sys.path.insert(0,str(prev))
import score
from score import sha,pct,oracle,evaluate_alerts,SceneBank,decode,cv2
def load(n):return json.loads((base/(n+".json")).read_bytes())
def save(n,out):
    target=base/(n+".json")
    if target.exists():assert load(n)==out,n
    else:
        with target.open("x",encoding="utf8") as f:json.dump(out,f,indent=1,allow_nan=False)
plan=load("plan");times=plan["timing"]
def verify(group,m):
    data=(base/m["file"]).read_bytes();assert sha(data)==m["hash"] and m["file"].startswith(group+"-")
    r=json.loads(gzip.decompress(data));arm=r["arm"];index=r["index"];seed=r["seed"];size=m["size"];assert (index,seed,arm)==(m["index"],m["seed"],m["arm"])
    key={"pilot":"pilot","timing":"timing","cold":"timing","aligned":"aligned","confirm":"aligned"}[group]
    assert r["lock"]==sha((base/(key+"-lock.json")).read_bytes());assert seed==({"pilot":43000,"aligned":43300,"confirm":43400}.get(group,times["base"]))+size
    assert not r["reference"]["inputs"] and not r["reference"]["controls"] and not r["afterStop"] and not r["audit"]["uia"]
    assert [r["reference"]["width"],r["reference"]["height"]]==times["sizes"][size]
    origin=r["origin"];req=r["request"];assert r["prep"]<=req<=origin and r["seconds"]==4
    assert r["last"]["reason"]=="end" and not r["final"].get("targets") and not r["final"]["scene"]["time"]["current"]
    for q in [*r["readouts"],r["final"]]:
        assert not q["identityVerified"] and not q["actionable"] and not q["uia"]
        assert bool(q.get("preheated"))==(arm=="ready") and (q.get("scenePace")=="even")== (arm!="legacy")
        if q.get("targets"):assert q["ageMs"]<=120 and q["scene"]["time"]["current"]==r["out"][q["frames"]-1]["temporal"]["snapshot"]
    paints=dict(r["paints"]);marks=r["reference"]["marks"];valid=oracle(marks,index);assert len(valid)=={0:1,4:1,7:2,19:1}.get(index,0)
    tracker=SceneBank(load(group+"-training")["views"],[1,1]);panel={v["acquired"]:v for v in r["receipts"]};render={v["acquired"]:v for v in r["rendered"]}
    prev=0;first=None;alarms=[];points=[];accepted=[];delay=[];errors=[];post=[];shown=[]
    assert len(panel)==len(r["receipts"]) and len(render)==len(r["rendered"]) and len(r["frames"])<=48
    for e in r["out"]:
        n=e["n"];s=e["at"];a=s-origin;f=r["frames"][n-1];assert 0<=a<4000 and f["acquired"]==s and f["ordinal"]==n>prev and s in r["updates"]
        assert f["box"] is None and f["state"]=="visual" and s<=f["ready"]<=f["sent"]<=f["arrival"]+.2 and f["arrival"]<=e["sent"]<=r["last"]["at"]+.15 and e["sent"]-s<120
        q=tracker.step(decode(f),a,None,n!=prev+1);assert q["targets"]==e["targets"],(m["file"],n);prev=n
        seq=paints[s];assert seq>=0 and marks[seq]["serial"]==seq;truth=marks[seq];assert truth["at"]<=e["sent"]-origin+2
        rec=panel.get(s);draw=render.get(s);ts=e["temporal"]["snapshot"];assert abs(ts["ms"]-a)<=.0051
        good=bool(rec and rec["status"]=="accepted");vis=[t for t in e["targets"] if t["region"]];post.append(e["sent"]-s)
        if draw:assert good and draw["count"]==len(vis) and draw["at"]>=rec["at"];shown.append(draw["at"]-s)
        if ts["matched"]:
            assert good and draw and rec["alert"] and ts["observedMs"]>=300;alarms.append(rec["at"]-origin)
        if good:
            accepted.append(s);delay.append(rec["at"]-s);assert rec["alert"]==bool(alarms)
            if len(vis)==2:
                by={v["slot"]:v for v in truth["actors"]}
                for v in vis:
                    actor=by[v["slot"]];x,y,u,b=v["region"];error=math.hypot(.32*(x+u)-actor["x"],.192*(y+b)-actor["y"])
                    errors.append(error);assert actor["original"] and not actor["partial"] and error<20
                if first is None:first=[s-req,e["sent"]-req,rec["at"]-req,draw["at"]-req,rec["at"]-r["prep"]]
        points.append([n,round(a,4),seq,len(vis),ts["observedMs"],int(ts["paused"]),int(ts["matched"]),round(rec["at"]-s,4) if good else None])
    assert first and len(accepted)>10;verdict=evaluate_alerts(valid,alarms);gaps=np.diff(accepted);assert np.min(gaps)>0
    return dict(seed=seed,index=index,group=group,arm=arm,size=size,observed=len(r["observed"]),inputs=len(r["frames"]),feedback=len(points),accepted=len(accepted),draws=len(shown),maxError=round(max(errors),4),
        cpu=r["audit"]["panelCpu"],working=r["audit"]["workingDelta"]/1048576,preheat=round(req-r["prep"],4),boot=round(origin-req,4),
        first=[round(v,4) for v in first],gaps=pct(gaps.tolist()),interruptions=int((gaps>120).sum()),events=len(valid),verdict=verdict,due=[v[1] for v in verdict["matched"]],
        publish=pct(post),panel=pct(delay),render=pct(shown),points=points)
def aggregate(group):
    at=sum([r["due"] for r in group],[]);gaps=[b[1]-a[1] for r in group for a,b in zip(r["points"],r["points"][1:]) if a[-1]!=None and b[-1]!=None]
    return dict(runs=len(group),**{k:sum(r[k] for r in group) for k in ("inputs","feedback","accepted","observed","draws","interruptions","events")},
        **{k:sum(r["verdict"][k] for r in group) for k in ("tp","miss","early","errors")},under100=sum(r["first"][2]<=100 for r in group),
        first=pct([r["first"][2] for r in group]),paint=pct([r["first"][3] for r in group]),inclusive=pct([r["first"][4] for r in group]),
        warmup=pct([r["preheat"] for r in group]),cpu=pct([r["cpu"] for r in group]),mem=pct([r["working"] for r in group]),
        gaps=pct(gaps),due=pct(at),panel=pct([q[-1] for r in group for q in r["points"] if q[-1]!=None]))
if __name__=="__main__":
    for group in sys.argv[1:] or ["timing","cold"]:
        data=[verify(group,m) for m in load(group+"-capture")]
        for k in sorted(set(q["arm"] for q in data)):print(group,k,aggregate([r for r in data if r["arm"]==k]))
        save(group+"-results",data)
