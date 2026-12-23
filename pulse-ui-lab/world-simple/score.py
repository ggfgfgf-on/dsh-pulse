"""Pair by complete snapshots. The estimator never loads this file or response labels."""
import hashlib,json,sys
from collections import Counter
from pathlib import Path
import numpy as np

root=Path(__file__).resolve().parent
def load(name):return json.loads((root/name).read_bytes())
def digest(name):return hashlib.sha256((root/name).read_bytes()).hexdigest()
plan=load("plan.json");model=load("model.json");base=load("baseline.json")
assert base["actions"]==plan["actions"]
keys=("prior12","single","lastTwo","receipt","visual","both")

def stats(values):
    if not values:return {"n":0}
    qs=np.percentile(values,[50,95,99]).round(4).tolist()
    return dict(n=len(values),mean=round(float(np.mean(values)),5),p50=qs[0],p95=qs[1],p99=qs[2])

def compare(rows,ref):
    # Keep correlated actions together under every bootstrap resample.
    rng=np.random.default_rng(plan["bootstrap"])
    ids=sorted({r["group"] for r in rows})
    delta=np.array([np.mean([r["both"]-r[ref] for r in rows if r["group"]==i]) for i in ids])
    ci=np.percentile(delta[rng.integers(0,len(ids),(plan["draws"],len(ids)))].mean(axis=1),[2.5,97.5])
    return dict(avg=round(float(delta.mean()),5),interval=ci.round(5).tolist())

def aggregate(rows):
    return dict(methods={k:stats([r[k] for r in rows]) for k in keys},
                statuses=dict(Counter(r["status"] for r in rows)),
                refusals=dict(Counter(r["why"] for r in rows if r["why"])),
                confirmed=sum(r["ack"] is not None for r in rows),
                returned=stats([r["both"] for r in rows if r["why"] is None]))

def score(name):
    assert name in plan["groups"]
    actual=load(name+"-truth.json");inp=load(name+"-inputs.json");data=load(name+"-predictions.json")
    signals=load(name+"-events.json");capture=load(name+"-summary.json")
    assert data["stamp"]["model"]==digest("model.json") and data["stamp"]["source"]==digest("simple.mjs")
    assert data["stamp"]["inputs"]==digest(name+"-inputs.json")
    if name in ("first","second"):
        assert digest("seal.json")==data["stamp"]["seal"]
        for f,h in load("seal.json")["files"].items():assert digest(f)==h,f
        assert all(sum(t["condition"]==m for t in actual)==20 for m in plan["modes"])
    assert capture["raw"]==digest(name+".json.gz")
    assert len(actual)==len(inp)==len(data["outputs"])==plan["groups"][name]
    rows=[];dropped=[]
    for group,(source,truth,queries,out) in enumerate(zip(signals,actual,inp,data["outputs"],strict=True)):
        assert len(queries)==12 and all(len(p)==12 for p in out.values())
        if queries[0]["state"]["status"]!="ready":
            assert all(p["status"]=="abstain" for p in out["both"]);dropped.append(group);continue
        for i,q in enumerate(queries):
            at=plan["cuts"][i//4];j=i%4;obs=source["entries"][j];label=truth["outcomes"][j]
            assert q["atMs"]==at and q["action"]==obs["action"]==label["action"]
            frames=[f for f in obs["frames"] if f["readyMs"]<=at]
            ack=obs["receipt"] if obs["receipt"] and obs["receipt"]["receivedMs"]<=at else None
            assert q["frames"]==frames and q["receipt"]==ack and q["key"]==obs["key"]
            assert all(f["atMs"]<=f["readyMs"]<=at<300 for f in frames)
            assert all(f["key"]==q["key"] for f in frames)
            if ack:assert ack["key"]==q["key"] and ack["value"]==label["receipt"]
            action=q["action"];a=plan["actions"].index(action);state=q["state"]
            x=state["x"];v=state["v"];target=label["x"]
            point=x+v*base["slopes"][a][2]
            start=100 if action=="wait100" else 0;change=[0,1,1,2][a]
            initial=x+v*(.3-change*(300-start-model["lagMs"])/1000)
            prior=out["both"][j];assert abs(prior["estimateX"]-initial)<=.00051
            coordinates=[(0,x)]+[(f["atMs"],f["x"]) for f in frames]
            if len(coordinates)>=2:
                (t0,p0),(t1,p1)=coordinates[-2:]
                extrap=p1+(300-t1)*(p1-p0)/(t1-t0)
            else:extrap=point
            est=out["both"][i];status=est["status"]
            if not ack:assert status not in ("reported-effect","reported-refusal")
            if status=="reported-refusal":assert ack["value"]=="refused" and not label["applied"]
            if status=="reported-effect":assert ack["value"]=="applied" and label["applied"]
            # Refusal to predict is charged the frozen prior error, never silently filtered out.
            pred={k:out[k][i].get("estimateX",point) for k in ("both","receipt","visual")}
            pred.update(prior12=point,single=initial,lastTwo=extrap)
            row=dict(group=group,at=at,action=action,scenario=truth["condition"],status=status,why=est.get("reason"),
                     ack=ack["value"] if ack else None,applied=label["applied"],observations=len(frames),
                     end=round(truth["end"],4),position=target,estimate=est.get("estimateX"))
            row.update({k:round(abs(z-target),6) for k,z in pred.items()});rows.append(row)
    active=[r for r in rows if r["action"]!="coast"]
    last=[r for r in active if r["at"]==200]
    paired={k:compare(last,k) for k in keys if k!="both"}
    good=not dropped and all(paired[k]["interval"][1]<0 for k in ("prior12","lastTwo"))
    summary=dict(name=name,groups=len(inp),lostPrefix=dropped,raw=capture["raw"],predictions=digest(name+"-predictions.json"),
        scoring=digest("score.py"),probeMs=stats(data["costs"]),paired=paired,accuracyGate=good,
        timeline={str(t):aggregate([r for r in active if r["at"]==t]) for t in plan["cuts"]},
        coast=aggregate([r for r in rows if r["at"]==200 and r["action"]=="coast"]),
        conditions={k:aggregate([r for r in last if r["scenario"]==k]) for k in plan["modes"]},
        byAction={k:aggregate([r for r in last if r["action"]==k]) for k in plan["actions"][1:]},
        **{"missingOrLate":aggregate([r for r in last if not r["ack"]])},points=rows)
    dest=root/(name+"-score.json")
    if dest.exists():assert json.loads(dest.read_bytes())==summary
    else:
        with dest.open("x") as f:json.dump(summary,f,indent=2,allow_nan=False)
    print(name,good,summary["lostPrefix"],summary["timeline"]["200"],paired)

if __name__=="__main__":
    for name in sys.argv[1:]:score(name)
