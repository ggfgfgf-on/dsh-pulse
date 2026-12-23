"""Project motion with the deployed implementation, separate scoring from tool verification."""
import base64,hashlib,gzip,io,json,math,re,sys
from collections import Counter,defaultdict
from pathlib import Path
import numpy as np
from PIL import Image

root=Path(__file__).resolve().parent
sys.path.insert(0,str(root.parents[1]/"dsh-pulse/visual"))
from story_track import trace

def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def read(path):return json.loads(path.read_bytes())
def pct(values):
    if not values:return {"n":0}
    a=np.asarray(values)
    return dict(n=len(values),mean=round(float(a.mean()),4),p50=round(float(np.median(a)),4),
                p95=round(float(np.percentile(a,95)),4),max=round(float(a.max()),4))

def center(frame):
    # Independent colour mask: the estimator receives no access to this test-only reference.
    buf=base64.b64decode(frame["jpeg"],validate=True)
    rgb=np.asarray(Image.open(io.BytesIO(buf)).convert("RGB"),dtype=np.int16)
    r,g,b=rgb.transpose(2,0,1);ys,xs=np.where((g>=140)&(b>115)&(g-r>=47))
    if len(xs)<25 or xs.max()-xs.min()>52 or ys.max()-ys.min()>52:return None
    return [(xs.min()+xs.max()+1)*.5,(ys.min()+ys.max()+1)*.5]

def px(point):return np.array(point)*[.48,.27]
def mid(box):return (np.array(box[:2])+box[2:])/2

def audit_record(row,selection):
    frames=row["frames"];sheet=row["sheet"];track=row["track"];queries=row["queries"]
    kind=row["scenario"];count=sheet["count"]
    assert len(frames)==count<=125 and len(queries)==57 and not sheet["trimmed"]
    assert (sheet["width"],sheet["height"])==(480,270)
    assert all(f["atMs"]<=f["readyMs"] for f in frames)
    assert all(a["readyMs"]<=b["atMs"] for a,b in zip(frames,frames[1:]))
    tr=trace(frames,(480,270),selection);boxes=tr["boxes"]
    assert tr["reason"]==track["reason"] and len(boxes)==track["matched"]
    assert len(boxes)>0 and track["identityVerified"] is False
    assert [(v["atMs"],v["horizonMs"]) for v in queries]==[(t,h) for t in range(320,1761,80) for h in (48,80,160)]
    at=np.array([f["atMs"] for f in frames]);ready=np.array([f["readyMs"] for f in frames])
    samples=np.array([px(mid(b)) for b in boxes]);cut=ready[len(boxes)] if len(boxes)<count else float("inf")
    risk=next((q["at"] for q in row["facts"] if q["risk"]),float("inf")) if kind in ("twin","occlusion") else float("inf")
    truth={};result=[]
    def reference(i):
        if i not in truth:truth[i]=center(frames[i])
        return truth[i]
    for q in queries:
        s=q["state"];verify=q["verification"];t=q["atMs"];h=q["horizonMs"];end=t+h
        assert s["source"]==sheet["source"] and s["objectId"]==track["objectId"] and s["historical"]
        assert s["atMs"]==t and s["identityVerified"] is False and "verification" not in s
        assert not any(k in s for k in ("path","cells","attachment","audio"))
        j=int(ready.searchsorted(t,side="right"))-1;k=int(at.searchsorted(end,side="left"))
        reason=None
        if end>=risk:reason="risk"
        elif k>=count or at[k]>end+24:reason="noFutureFrame"
        elif at[k]>=risk:reason="risk"
        elif reference(k) is None:reason="noIndependentLabel"
        stats=dict(seed=row["seed"],kind=kind,at=t,h=h,ref=reason,issued=False,costMs=q["costMs"],
                   check=verify["status"],status=s["status"])
        if s["status"]!="observed":
            assert "observed" not in s and "forecast" not in s and verify["status"]=="no-forecast"
            if cut<=t:assert s["status"]=="interrupted"
            stats["skip"]=s["status"];result.append(stats);continue
        assert j>=0 and j<len(boxes) and t<cut
        o=s["observed"];f=s["forecast"]
        assert o["sample"]==j+1==o["samples"] and o["atMs"]==at[j] and o["readyMs"]==ready[j]
        assert o["region"]==boxes[j] and np.allclose(px(o["center"]),samples[j])
        assert f["kind"]=="estimate" and f["targetMs"]==end and f["horizonMs"]==h
        predict=f["status"]=="estimated"
        if predict:
            assert t-at[j]<=50 and f["method"] in ("still","stepped","drift")
            stats["issued"]=True;stats["method"]=f["method"]
            if k<len(boxes) and at[k]-end<=24:
                assert verify["status"]=="compared" and verify["sample"]==k+1
                assert verify["atMs"]==at[k] and verify["readyMs"]==ready[k]
                assert abs(float(np.linalg.norm(samples[k]-px(f["center"])))-verify["errorPx"])<=.00051
            else:assert verify["status"]=="unverified"
        else:
            assert "center" not in f and verify["status"]=="no-forecast";stats["skip"]=f["reason"]
        if t>=risk and predict:stats["afterRisk"]=True
        if reason is None:
            target=np.array(reference(k));window=np.flatnonzero((at[:j+1]>=at[j]-160))
            assert len(window)>1
            dt=end-at[j];time=at[window]-at[j]
            slope=np.linalg.lstsq(np.column_stack([time,np.ones_like(time)]),samples[window],rcond=None)[0][0]
            lastPair=(samples[j]-samples[j-1])/(at[j]-at[j-1])
            distance=lambda p:round(float(np.linalg.norm(p-target)),5)
            stats.update(hold=distance(samples[j]),linear=distance(samples[j]+slope*dt),pair=distance(samples[j]+lastPair*dt),
                         candidate=distance(px(f["center"])) if predict else None,skew=round(float(at[k]-end),3))
        result.append(stats)
    assert row["terminal"]["status"]==("interrupted" if len(boxes)<count else "observed")
    return result

def paired(rows,field):
    strata=defaultdict(lambda:defaultdict(list))
    for r in rows:
        gain=(r["candidate"] if r["issued"] else r["hold"])-r[field]
        strata[r["kind"]][r["seed"]].append(gain)
    rng=np.random.default_rng(5928171);sums=np.zeros(5000);counts=np.zeros(5000)
    for trials in strata.values():
        v=np.array([[sum(t),len(t)] for t in trials.values()]);n=len(v)
        draws=v[rng.integers(n,size=(5000,n))].sum(axis=1)
        sums+=draws[:,0];counts+=draws[:,1]
    return np.percentile(sums/counts,[2.5,97.5]).round(4).tolist()

def summarize(rows,bootstrap=False):
    same=[r for r in rows if r.get("hold") is not None]
    issued=[r for r in same if r["issued"]]
    errors={key:pct([r[key] for r in same]) for key in ("hold","linear","pair")}
    fallback=pct([r["candidate"] if r["issued"] else r["hold"] for r in same])
    given={key:pct([r[key] for r in issued]) for key in ("candidate","hold","linear","pair")}
    out=dict(checkpoints=len(rows),issued=sum(r["issued"] for r in rows),reasons=Counter(r.get("skip") for r in rows if "skip" in r),
             excluded=Counter(r["ref"] for r in rows if r["ref"]),forecastThenRisk=sum(r["issued"] and r["ref"]=="risk" for r in rows),
             afterRisk=sum(r.get("afterRisk",False) for r in rows),check=Counter(r["check"] for r in rows),
             methods=Counter(r["method"] for r in rows if r["issued"]),common=len(same),validIssued=len(issued),
             labelOffset=pct([r["skew"] for r in same]),fallback=fallback,base=errors,conditional=given,
             validWithoutTrack=sum(r["ref"] is None and "hold" not in r for r in rows))
    if bootstrap:out["ci95DiffPx"]={k:paired(same,k) for k in ("hold","linear")}
    return out

def run(name):
    assert re.fullmatch("[a-z]+[0-9]+",name)
    src=root/(name+".json.gz");d=json.loads(gzip.decompress(src.read_bytes()))
    old=read(root/"batch01-source.json") if name=="batch01" else {}
    for key,h in d["locked"].items():
        p=(root/key).resolve();assert p.is_relative_to(root.parents[1])
        content=("\n".join(old[key])+"\n").encode() if key in old else p.read_bytes()
        assert hashlib.sha256(content).hexdigest()==h,key
    assert len(d["log"])==32 and len({r["seed"] for r in d["log"]})==32
    kinds=sorted({r["scenario"] for r in d["log"]});assert len(kinds)==8
    assert all(sum(r["scenario"]==k for r in d["log"])==4 for k in kinds)
    results=[q for r in d["log"] for q in audit_record(r,d["region"])]
    scorer=hashlib.sha256(("\n".join(old["score.py"])+"\n").encode()).hexdigest() if old else sha(Path(__file__))
    out=dict(source=sha(src),scorer=scorer,n=len(results),latency=pct([q["costMs"] for q in results]),
             movingCost=pct([r["trackMs"] for r in d["log"]]),
             endStatus=Counter(r["terminal"]["status"] for r in d["log"]),
             reasons=Counter(r["track"]["reason"] for r in d["log"]),
             horizons={str(h):summarize([r for r in results if r["h"]==h],True) for h in (48,80,160)},
             byMotion={k:summarize([r for r in results if r["h"]==80 and r["kind"]==k]) for k in kinds},points=results)
    dest=root/(name+"-score.json")
    if dest.exists():assert read(dest)==out
    else:
        with dest.open("x") as f:json.dump(out,f,indent=2,allow_nan=False)
    print(name,json.dumps({"reasons":out["reasons"],"check":out["horizons"]["80"]}))

if __name__=="__main__":run(sys.argv[1])
