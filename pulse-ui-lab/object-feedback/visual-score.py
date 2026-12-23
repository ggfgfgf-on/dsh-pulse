"""Replay coarse and high-resolution comparisons independently, against the child display clock."""
import sys,json,gzip,hashlib,base64,collections
from pathlib import Path
import numpy as np
base=Path(__file__).resolve().parent;plan=json.loads((base/"plan.json").read_bytes())
def digest(name):return hashlib.sha256((base/name).read_bytes()).hexdigest()
def read(name):return json.loads((base/name).read_bytes())

def normalized(x):
    t=x.astype(float)-x.mean(-1,keepdims=True);d=np.linalg.norm(t,axis=-1,keepdims=True)
    return np.divide(t,d,out=np.zeros_like(t),where=d>=10*x.shape[-1]**.5)

def independent(run):
    frames=run["frames"];truth=run["truth"];n=len(frames)
    assert run["count"]==n and 1<=n<=125 and run["revoked"]
    assert all(0<=r["atMs"]<=r["readyMs"]<=2000 for r in frames)
    assert all(r["atMs"]<q["atMs"] for r,q in zip(frames,frames[1:]))
    raw=np.zeros((n,16,36,48),np.uint8)
    for i,r in enumerate(frames):
        if r["texture"] is not None:raw[i]=np.frombuffer(base64.b64decode(r["texture"],validate=True),np.uint8).reshape(16,36,48)
    coarse=normalized(raw.reshape(n,16,6,6,8,6).mean(axis=(3,5)).reshape(n,16,-1))
    fine=normalized(raw.reshape(n,16,-1))
    records={}
    for name in ["coarse","manual","discovered"]:
        report=run[name]
        if report is None:records[name]=dict(state="no-anchor",safe=False,full=False,late=False,incorrect=False);continue
        offset=next((j for j,r in enumerate(frames) if r["atMs"]==report["fromMs"]),None)
        if offset is None:
            assert report["matched"]==0 and report["lastCell"] is None
            records[name]=dict(state=report["reason"],safe=False,full=False,late=False,incorrect=False);continue
        start=truth["first"] if name=="coarse" else report["initialCell"]
        assert name!="manual" or offset==0
        reference=start-1;low=np.einsum("ijk,k->ij",coarse,coarse[offset,reference])
        score=low if name=="coarse" else np.einsum("ijk,k->ij",fine,fine[offset,reference])
        allowed=(low>=.81)&(score>=.94);ok=allowed.sum(1)==1;path=[];reason="end"
        for j in range(offset,n):
            r=frames[j]
            if r["readyMs"]-r["atMs"]>90 or (j>offset and r["atMs"]-frames[j-1]["atMs"]>90):reason="gap";break
            if r["texture"] is None:reason="missing-detail";break
            if not ok[j]:reason="ambiguous" if allowed[j].any() else "appearance";break
            path.append(int(allowed[j].argmax())+1)
        assert len(path)==report["matched"],(name,len(path),report)
        if report["reason"] not in ("short","incomplete"):assert report["reason"]==reason
        if reason!="end":assert report["lastCell"] is None and report["breakMs"]==frames[j]["atMs"]
        if name!="coarse":assert not report["identityVerified"] and not report["actionable"]
        initial=report["fromMs"]<truth["trigger"] and start==truth["first"]
        complete=report["state"]=="consistent";hazard=truth["style"]>=3
        expected=truth["last"] if truth["style"]==1 else truth["first"]
        # A late seed cannot claim to have covered the transition, even if the later patch matches.
        correct=initial and complete and not hazard and report["lastCell"]==expected
        interrupted=initial and hazard and report["state"]=="interrupted" and report["breakMs"] is not None
        delay=None if not interrupted else report["breakMs"]-truth["trigger"]
        timely=interrupted and -40<=delay<=90
        records[name]=dict(state=report["reason"],safe=bool(timely),full=bool(correct),late=not initial,
            incorrect=bool(initial and complete and (hazard or report["lastCell"]!=expected)),matched=len(path),
            offset=offset,first=start,until=report["untilMs"],stop=report["breakMs"],delay=round(delay,2) if delay!=None else None)
    return dict(seed=run["seed"],mode=run["style"],count=n,trigger=round(truth["trigger"],2),
                first=truth["first"],last=truth["last"] if truth["style"]==1 else truth["first"],records=records,
                bytes=sum(r["texture"] is not None for r in frames)*27648,elapsed=run["elapsedMs"],maxGap=run["maxGapMs"])

def summarize(examples,key):
    methods=[r["records"][key] for r in examples]
    return dict(n=len(methods),**{k:sum(int(v[k]) for v in methods) for k in ["safe","full","late","incorrect"]},
        noAnchor=sum(r["state"]=="no-anchor" for r in methods),reasons=collections.Counter(r["state"] for r in methods))
for part in sys.argv[1:]:
    rows=read(part+"-visual.json");items=[]
    if part!="pilot":
        assert len(rows)==plan["visual"]["n"]
        for name,h in read("capture-lock.json").items():assert digest(name)==h,name
    for r in rows:
        assert digest(r["file"])==r["hash"]
        x=json.loads(gzip.decompress((base/r["file"]).read_bytes()));assert x["seed"]==r["seed"]
        assert x["seal"]==(None if part=="pilot" else digest("capture-lock.json"))
        assert x["truth"]["seed"]==x["seed"] and plan["visual"]["cases"][x["truth"]["style"]]==x["style"]
        items.append(independent(x))
    methods=["coarse","manual","discovered"];totals={k:summarize(items,k) for k in methods}
    groups={s:{k:summarize([r for r in items if r["mode"]==s],k) for k in methods} for s in plan["visual"]["cases"]}
    out=dict(part=part,summary=totals,groups=groups,examples=items,frames=sum(i["count"] for i in items),
       appearanceMs=np.percentile([i["elapsed"] for i in items if i["records"]["discovered"]["state"]!="no-anchor"],[50,95]).round(3).tolist())
    path=base/(part+"-results.json")
    if path.exists():assert json.loads(path.read_bytes())==out
    else:
        with path.open("x") as f:json.dump(out,f,indent=2,allow_nan=False)
    print(part,out["frames"],totals,out["appearanceMs"])
