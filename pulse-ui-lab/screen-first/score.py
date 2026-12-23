"""Frame-level scoring on actual delivered coordinates, with no UIA or ground truth passed to tracking."""
from pathlib import Path
import sys,json,gzip,hashlib,time
import numpy as np
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base.parents[1]/"dsh-pulse/visual"))
from live_follow import decode,LiveTracker
from pixel_follow import PixelFollow
def read(n):return json.loads((base/n).read_bytes())
def sha(n):return hashlib.sha256((base/n).read_bytes()).hexdigest()
def pct(x):return np.percentile(x,[50,95,100]).round(3).tolist() if x else [None]*3
def save(name,doc):
    path=base/name
    if path.exists():assert read(name)==doc,name
    else:
        with path.open("x") as f:json.dump(doc,f,indent=1,allow_nan=False)
cfg=read("plan.json")["live"]
def pose(box):return np.array([(box[0]+box[2])*.24,(box[1]+box[3])*.144])
def assess(item,split):
    assert item["hash"]==sha(item["file"])
    data=json.loads(gzip.decompress((base/item["file"]).read_bytes()));ref=data["reference"];packets=data["packets"];origin=data["origin"]
    assert data["lock"]==(None if split in ("pilot","smoke") else sha("live-lock.json"))
    assert data["seed"]==item["seed"]==ref["seed"] and data["uia"]==ref["controls"]==ref["inputs"]==0 and data["revoked"]
    assert data["final"]["region"] is None and all(not m.get("identityVerified") and not m.get("actionable") for m in data["readouts"]+[data["final"]])
    marks=ref["marks"];clock=np.asarray([s["at"] for s in marks]);assert np.all(np.diff(clock)>0)
    def state(stamp):return marks[max(0,int(np.searchsorted(clock,stamp,side="right"))-1)]
    def event(s):return s["hidden"] or s["duplicate"] or s["changed"] or s["far"]
    transitions=[s["at"] for i,s in enumerate(marks) if event(s) and (i==0 or not event(marks[i-1]))]
    reveals=[s["at"] for i,s in enumerate(marks) if i and not event(s) and event(marks[i-1])]
    engines={k:PixelFollow(data["region"],k) for k in ("adaptive","full","small")};engines["strict"]=LiveTracker(data["region"],False)
    outcomes={key:[] for key in engines};actual={s["ordinal"]:s for s in data["decisions"]};path=[];latencies=[];switches=0
    assert len(actual)==len(data["decisions"])==data["final"]["frames"] and len(packets)<=12*data["seconds"]
    for j,s in enumerate(packets,1):
        start=s["acquired"]-origin;ready=s["ready"]-origin;assert s["state"]=="visual" and s["box"] is None and s["ordinal"]==j
        assert 0<=start<=ready and start<data["seconds"]*1000;image=decode(s);a=actual.get(j)
        t=state(ready);loc=np.array([t["x"]+t["w"]/2,t["y"]+t["h"]/2]);danger=event(state(start)) and event(t)
        for key,tracker in engines.items():
            if getattr(tracker,"failed",None) or getattr(tracker,"failure",None):continue
            if key=="adaptive" and a is None:continue
            try:out=tracker.step(image,start,None)
            except ValueError:out={"status":"stopped","reason":"size","region":None};tracker.failed="size"
            box=out["region"];err=float(np.linalg.norm(pose(box)-loc)) if box is not None else None
            good=err is not None and err<=cfg["maxCenterPx"] and not danger
            outcomes[key].append(dict(good=good,unsafe=danger and box is not None,resumed=out["status"]=="candidate",t=start,shown=box is not None))
            if key!="adaptive":continue
            for k in ("reason","status","region","segment","scale","switches"):assert a[k]==out[k],(item["seed"],j,k,a[k],out[k])
            at=a["resultAt"]-origin;assert ready<=at<start+121;latencies.append(round(at-start,3));switches=a["switches"]
            crossing=bool(box and any(start<when<=at for when in transitions))
            path.append(dict(frame=j,start=round(start,3),ready=round(ready,3),at=round(at,3),segment=a["segment"],
                 status=a["status"],reason=a["reason"],box=box,error=None if err is None else round(err,3),cross=crossing,
                 hidden=t["hidden"],changed=t["changed"],duplicate=t["duplicate"],far=t["far"],swapped=t["swapped"],scale=a["scale"]))
    scene=data["scene"];unsafe=scene in ("clone","replacement","far");blind=scene=="same"
    reason=data["stop"]["reason"];ended=round(data["stop"]["at"]-origin,3);guarded=outcomes["adaptive"]
    error=sum(bool(x["unsafe"]) for x in guarded);visible=sum(r["shown"] for r in guarded);correct=sum(r["good"] for r in guarded)
    arrivals=[s["at"] for s in path if s["status"]=="candidate"]
    gaps=[round(x-y,3) for x,y in zip(arrivals,reveals)];matched=len(arrivals)==len(reveals) and all(0<=x<=650 for x in gaps)
    if blind:passed=None
    elif unsafe:passed=bool(len(path)>=3 and error==0 and not arrivals and reason in ["jump","ambiguous","timeout","alignment"] and transitions[0]-25<=ended<=transitions[0]+1580)
    else:passed=bool(path and reason=="end" and path[-1]["start"]>=data["seconds"]*1000-620 and path[-1]["box"] and visible==correct and error==0 and matched)
    methods={}
    for k,steps in outcomes.items():
        methods[k]=dict(visible=sum(s["shown"] for s in steps),good=sum(s["good"] for s in steps),wrong=sum(s["unsafe"] for s in steps),
           segments=sum(s["resumed"] for s in steps),through=bool(steps and steps[-1]["shown"] and steps[-1]["t"]>=data["seconds"]*1000-620))
    return dict(seed=item["seed"],scene=scene,seconds=data["seconds"],pick=data["pick"],inputs=len(packets),output=len(path),
          correct=correct,visible=visible,wrong=error,cross=sum(int(p["cross"]) for p in path),unknown=sum(1 for p in path if p["swapped"] and p["box"]),
          switches=switches,reason=reason,passed=passed,unsafe=unsafe,blind=blind,latency=latencies,ended=ended,
          lost=[round(v,2) for v in transitions],returned=[round(v,2) for v in reveals],reentry=gaps,methods=methods,path=path,
          uiaCalls=data["uia"],targetControls=ref["controls"],inputsSent=ref["inputs"],queries=data["queries"])

for group in sys.argv[1:]:
    index=read(group+"-capture.json");rows=[assess(x,group) for x in index]
    totals={k:sum(r[k] for r in rows) for k in ["inputs","output","correct","visible","wrong","cross","unknown","switches","uiaCalls","targetControls","inputsSent"]}
    totals.update(n=len(rows),passed=sum(r["passed"] is True for r in rows),untestable=sum(r["blind"] for r in rows),
       latency=pct([m for r in rows for m in r["latency"]]),gaps=sum(len(r["returned"]) for r in rows),
       found=sum(len(r["reentry"]) for r in rows),delay=pct([v for r in rows for v in r["reentry"]]))
    save(group+"-results.json",dict(summary=totals,records=rows));print(group,totals,flush=True)
