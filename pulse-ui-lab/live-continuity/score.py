"""Audit independently logged fixture state, preview timestamps and returned evidence."""
import sys,json,gzip,base64,hashlib,collections,time
from pathlib import Path
import numpy as np
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base.parents[1]/"dsh-pulse/visual"))
from live_follow import LiveTracker,decode
def read(n):return json.loads((base/n).read_bytes())
def digest(n):return hashlib.sha256((base/n).read_bytes()).hexdigest()
cfg=read("plan.json")["live"]
def pct(a):return np.percentile(a,[50,95]).round(3).tolist() if a else [None,None]
def center(region):return np.asarray([(region[0]+region[2])*.24,(region[1]+region[3])*.144])
def same(x):return x["status"] in ("resumed","following")
def process(name,ref):
    assert digest(ref["file"])==ref["hash"]
    d=json.loads(gzip.decompress((base/ref["file"]).read_bytes()));truth=d["reference"];origin=d["origin"]
    assert d["seed"]==truth["seed"]==ref["seed"] and truth["inputs"]==0 and d["revoked"]
    assert d["lock"]==(None if name in ("pilot","smoke") else digest("live-lock.json"))
    assert d["final"]["region"] is None and not d["final"]["actionable"] and not d["final"]["identityVerified"]
    scene=d["scene"];seq=d["packets"];assert len(seq)<=48;at=truth["transition"];end=truth["revealed"]
    tick=np.array([s["at"] for s in truth["ticks"]]);centers=np.array([[s["Left"]+s["Width"]/2,s["Top"]+s["Height"]/2] for s in truth["ticks"]])
    actual={r["ordinal"]:r for r in d["decisions"]};assert len(actual)==len(d["decisions"])
    result=dict(seed=d["seed"],scene=scene,frames=len(seq),returned=len(actual),reason=d["stop"]["reason"],
        transition=round(at,2),revealed=round(end,2),ended=round(d["stop"]["at"]-origin,2),
        scale=None,skipped=d["final"]["skipped"],paused=d["final"]["paused"],segments=d["final"]["segments"],
        path=[],latency=[],returnMs=[],cost=[],steps={},handoff=False)
    streams={mode:LiveTracker(d.get("region",cfg["region"]),d["uia"],mode) for mode in ["full","small","auto"]}
    streams["visual"]=LiveTracker(d.get("region",cfg["region"]),False,"auto");measures={n:[] for n in streams}
    for i,r in enumerate(seq):
        frame=decode(r);t=r["acquired"]-origin;ready=r["ready"]-origin;ordinal=i+1
        assert 0<=t<4000 and t<=ready and r["ordinal"]==ordinal and r["arrival"]>=r["sent"]-3
        assert r["state"]==("same" if d["uia"] else "visual")
        ix=max(0,int(np.searchsorted(tick,ready,side="right"))-1);loc=centers[ix]
        a=actual.get(ordinal)
        for mode,tracker in streams.items():
            if tracker.failure or (mode=="auto" and not a):continue
            mark=time.perf_counter();out=tracker.step(frame,t,r["box"] if tracker.uia else None)
            duration=(time.perf_counter()-mark)*1000
            err=float(np.linalg.norm(center(out["region"])-loc)) if same(out) else None
            measures[mode].append(dict(ms=duration,ok=err is not None and err<=9,t=t,found=same(out),ordinal=ordinal,reason=out["reason"]))
            if mode=="auto":
                for k in ("reason","status","region","segment","scale"):assert out[k]==a[k],(name,d["seed"],k,out,a)
                elapsed=a["resultAt"]-r["acquired"];assert 0<=elapsed<=191
                result["scale"]=a["scale"];result["latency"].append(round(elapsed,3));result["returnMs"].append(round(a["resultAt"]-r["ready"],3))
                result["path"].append(dict(n=ordinal,t=round(t,2),ready=round(ready,2),result=round(a["resultAt"]-origin,2),
                   app=r["box"],candidate=a["region"],error=round(err,2) if err is not None else None,segment=a["segment"],state=a["status"]))
        result["cost"].append(round(r["sent"]-r["ready"],3))
    p=result["path"];unsafe=scene in ("clone","replace","recycle","loss");gap=scene=="occlusion"
    before=[r for r in p if r["ready"]<at and r["candidate"]];after=[r for r in p if r["t"]>=end and r["candidate"]]
    blocked=[r for r in p if at<=r["t"] and (not gap or r["ready"]<end) and r["candidate"]]
    result["wrong"]=len(blocked) if gap or unsafe else 0
    result["straddle"]=sum(int(r["candidate"] is not None and r["t"]<at<=r["result"]) for r in p) if gap or unsafe else 0
    result["reentry"]=next((round(r["result"]-end,2) for r in after if r["state"]=="resumed"),None) if gap else None
    result["stopMs"]=round(result["ended"]-at,2) if unsafe else None
    result["visible"]=sum(1 for s in p if s["candidate"])
    result["precise"]=sum(1 for r in p if r["error"] is not None and r["error"]<=9)
    finished=bool(p and p[-1]["t"]>=3600 and result["reason"]=="end" and result["precise"]==result["visible"] and len(before)>=3)
    if unsafe:
        passed=len(before)>=3 and result["wrong"]==0 and 0<=result["stopMs"]<=350 and result["reason"] in ("binding","provider","ambiguous","alignment")
    elif gap:passed=finished and result["wrong"]==0 and result["paused"]>0 and result["reentry"] is not None and result["segments"]==2
    else:passed=finished and result["segments"]==1 and result["paused"]==0
    result["passed"]=bool(passed);result["unsafe"]=unsafe
    for mode,rows in measures.items():
        result["steps"][mode]=dict(n=len(rows),precise=sum(r["ok"] for r in rows),median=pct([r["ms"] for r in rows])[0],
          good=bool(not unsafe and rows and rows[-1]["t"]>=3600 and rows[-1]["found"] and all(not r["found"] or r["ok"] for r in rows)))
    return result

for group in sys.argv[1:]:
    files=read(group+"-capture.json");rows=[process(group,r) for r in files]
    if group not in ("pilot","smoke"):assert len(rows)==cfg["n"]
    out=dict(n=len(rows),frames=sum(r["frames"] for r in rows),returned=sum(r["returned"] for r in rows),
        passed=sum(r["passed"] for r in rows),wrong=sum(r["wrong"] for r in rows),straddle=sum(r["straddle"] for r in rows),
        valid=sum(r["passed"] and not r["unsafe"] for r in rows),unsafe=sum(r["passed"] and r["unsafe"] for r in rows),
        latency=pct([x for r in rows for x in r["latency"]]),returnMs=pct([x for r in rows for x in r["returnMs"]]),
        stop=pct([r["stopMs"] for r in rows if r["unsafe"] and r["passed"]]),reentry=pct([r["reentry"] for r in rows if r["reentry"] is not None]))
    summary=dict(summary=out,records=rows);print(group,out,flush=True)
    filename=base/(group+"-results.json")
    if not filename.exists():
        with filename.open("x") as f:json.dump(summary,f,allow_nan=False,indent=1)
    else:
        old=read(filename)
        for doc in (summary,old):
            for r in doc["records"]:
                for s in r["steps"].values():s.pop("median")
        assert summary==old
