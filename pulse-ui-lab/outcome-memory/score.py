"""Score only prefixes with no reported disposition. Do not reward reading an explicit reply."""
import hashlib,json,sys
from pathlib import Path
from collections import Counter
import numpy as np

root=Path(__file__).resolve().parent
def read(n):return json.loads((root/(n+".json")).read_bytes())
def sha(n):return hashlib.sha256((root/n).read_bytes()).hexdigest()
plan=read("plan");params=read("development");model=read("model")
methods=["clock","current","raw","calibrated"]

def category(f,t):
    if f["when"]>t:return 0
    if f["ledger"]=="not_applied":return 3
    assert f["changes"]==1 and f["ledger"]=="verified"
    return 2 if f["arrival"] is None or f["arrival"]>500 else 1

def metrics(rows,key):
    truth=np.array([r["label"] for r in rows]);p=np.array([r[key] for r in rows])
    assert np.all(p>0) and np.allclose(p.sum(axis=1),1,rtol=0,atol=1e-6)
    y=np.eye(4)[truth];brier=((p-y)**2).sum(axis=1);nll=-np.log((p*y).sum(axis=1))
    right=p.argmax(axis=1)==truth;confidence=p.max(axis=1);binId=np.minimum(9,(confidence*10).astype(int))
    calibration=[];ece=0.
    for i in range(10):
        mask=binId==i
        if not mask.any():continue
        hit=float(right[mask].mean());avg=float(confidence[mask].mean())
        ece+=abs(hit-avg)*float(mask.mean())
        calibration.append(dict(bin=i,n=int(mask.sum()),top=round(avg,5),hit=round(hit,5)))
    return dict(n=len(rows),brier=round(float(brier.mean()),6),nll=round(float(nll.mean()),6),
                ece=round(ece,6),accuracy=round(float(right.mean()),6),bins=calibration)

def pair(rows,key,baseline):
    ids=sorted({r["group"] for r in rows});idx={k:i for i,k in enumerate(ids)}
    diff=np.zeros(len(ids));count=np.zeros(len(ids))
    for r in rows:
        y=np.eye(4)[r["label"]];i=idx[r["group"]]
        diff[i]+=np.sum((np.asarray(r[key])-y)**2)-np.sum((np.asarray(r[baseline])-y)**2);count[i]+=1
    samples=np.random.default_rng(plan["seedCI"]).integers(0,len(ids),size=(plan["draws"],len(ids)))
    draws=diff[samples].sum(axis=1)/count[samples].sum(axis=1)
    return dict(delta=round(float(diff.sum()/count.sum()),6),ci95=np.percentile(draws,[2.5,97.5]).round(6).tolist())

def score(name):
    assert name in ("pilot","first","second")
    features=read(name+"-inputs");labels=read(name+"-labels");results=read(name+"-results")
    if name!="pilot":
        assert sha("seal.json")==results["stamp"]["seal"]==labels["seal"]
        for key,h in read("seal")["files"].items():assert sha(key)==h,key
    assert results["stamp"]["input"]==sha(name+"-inputs.json") and results["stamp"]["model"]==sha("model.json")
    assert features["source"]==sha(name+"-views.json.gz") and results["stamp"]["source"]==sha("belief.mjs")
    assert len(features["groups"])==plan["groups"][name]
    rows=[];counts=Counter();matched_pairs=0;late=0;endOnly=Counter();joint=Counter()
    for i,(group,truth,runs) in enumerate(zip(features["groups"],labels["records"],results["runs"],strict=True)):
        assert len(group)==len(truth)==len(runs)==8
        delayed=next(k for k,s in enumerate(truth) if s["case"]=="late")
        lost=next(k for k,s in enumerate(truth) if s["case"]=="lost")
        common=min(len(runs[delayed]["history"]),len(runs[lost]["history"]))
        assert common>=3 and runs[delayed]["history"][:common]==runs[lost]["history"][:common]
        assert truth[delayed]["arrival"] is not None and truth[lost]["arrival"] is None
        assert category(truth[delayed],280)==1 and category(truth[lost],280)==2
        matched_pairs+=1
        for j,(frames,t,result) in enumerate(zip(group,truth,runs,strict=True)):
            assert t["attempts"]==1 and t["receipts"]==int(t["when"]<=500)
            assert t["changes"]==int(t["when"]<=500 and t["success"])
            assert t["ledger"]==("uncertain" if t["when"]>500 else "verified" if t["success"] else "not_applied")
            channel=f"job-{j+1}";generation=1
            if name!="pilot":
                channel="req-"+hashlib.sha256(f"{name}/{i}/{channel}".encode()).hexdigest()[:20]
                generation=1+i+(1000 if name=="second" else 0)
            assert result["request"]==channel and result["target"]==f"slot-{j+1}" and result["generation"]==generation
            assert not result["verified"] and result["needsAudit"] and result["order"]==plan["classes"]
            assert len(frames)==4
            observations=result["history"];seen=0
            for k,tick in enumerate(plan["ticks"]):
                o=frames[k];assert o["seq"]==k+1 and o["at"]==tick
                ack=t["arrival"] is not None and t["arrival"]<=tick
                assert bool(o["receipt"])==ack
                if ack:
                    assert len(observations)==k and result["at"]==tick and result["status"]=="reported"
                    assert result["reported"]==("applied" if t["success"] else "refused")
                    counts[result["reported"]]+=1;break
                step=observations[k];assert step["at"]==tick and step["symbol"]==o["symbol"]
                cur=plan["symbols"].index(o["symbol"]);p=np.asarray(params["raw"][k][cur][seen])
                check=p**(1/model["temperature"]);check/=check.sum()
                assert np.allclose(check,step["p"],rtol=0,atol=.000000051)
                rows.append(dict(group=i,lane=j,at=tick,label=category(t,tick),clock=params["clock"][k],
                                 current=params["current"][k][cur],raw=p.tolist(),calibrated=step["p"],
                                 noSignal=cur==0,remembered=bool(seen)))
                seen=int(seen or cur==3)
            else:
                assert len(observations)==4 and result["status"]=="unresolved" and "reported" not in result
                counts["unresolved"]+=1;endOnly[t["ledger"]]+=1
                late+=int(t["arrival"] is not None and t["arrival"]<=500)
            joint[result["status"]+":"+t["ledger"]]+=1
    summ={k:metrics(rows,k) for k in methods}
    diff={k:pair(rows,"calibrated",k) for k in methods[:-1]}
    out=dict(split=name,groups=len(results["runs"]),inputs=sha(name+"-inputs.json"),truth=sha(name+"-labels.json"),
             results=sha(name+"-results.json"),scorer=sha("score-pilot.py" if name=="pilot" else "score.py"),reported=counts,reconciled=joint,
             unresolvedAudit=endOnly,lateAfterReview=late,pairs=matched_pairs,classes=Counter(str(r["label"]) for r in rows),
             noReceipt=len(rows),metrics=summ,differences=diff,
             byTick={str(t):{k:metrics([r for r in rows if r["at"]==t],k) for k in methods} for t in plan["ticks"]},
             capture=features["stats"],toolMs=np.percentile(results["costs"],[50,95,99]).round(3).tolist())
    path=root/(name+"-score.json")
    if path.exists():assert read(name+"-score")==out
    else:
        with path.open("x") as f:json.dump(out,f,allow_nan=False,indent=2)
    print(name,len(rows),counts,endOnly,dict((k,m["brier"]) for k,m in summ.items()),diff)

if __name__=="__main__":
    for name in sys.argv[1:]:score(name)
