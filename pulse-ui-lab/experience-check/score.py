"""Independently reconstruct all five histories from earlier, delivered outcomes only."""
import gzip,json,sys,hashlib
from collections import Counter,defaultdict
from pathlib import Path
import numpy as np

root=Path(__file__).resolve().parent
def sha(n):return hashlib.sha256((root/n).read_bytes()).hexdigest()
def read(n):return json.loads((root/(n+".json")).read_bytes())
plan=read("plan");prior=read("prior");methods=plan["comparators"]

def bucket(v):
    labels=v["symbols"]
    return 2*prior["symbols"].index(labels[-1])+int("after" in labels[:-1])

def expected(past,v,t,mode):
    s=v["scope"];b=bucket(v);p=prior["rates"][b];pos=neg=0.
    if mode!="frozen":
        for item in past:
            f,arrive,y=item
            if arrive>t or y=="unknown" or bucket(f)!=b:continue
            other=f["scope"]
            if mode!="pooled" and s["app"]!=other["app"]:continue
            if mode in ("versioned","adaptive") and s["version"]!=other["version"]:continue
            weight=2**(-(t-arrive)/plan["halfLife"]) if mode in ("pooled","adaptive") else 1.
            if y=="applied":pos+=weight
            else:neg+=weight
    return (plan["priorStrength"]*p+pos)/(plan["priorStrength"]+pos+neg),pos,neg

def metrics(rows,method):
    p=np.array([r[method] for r in rows]);y=np.array([r["y"] for r in rows])
    assert np.all((p>0)&(p<1))
    brier=(p-y)**2
    loss=-np.where(y==1,np.log(p),np.log1p(-p))
    bins=(p*10).astype(int);ece=0;summary=[]
    for k in range(10):
        mask=bins==k
        if not mask.any():continue
        obs=y[mask].mean();pred=p[mask].mean();ece+=abs(obs-pred)*mask.mean()
        summary.append([k,int(mask.sum()),round(float(pred),5),round(float(obs),5)])
    return dict(n=len(p),brier=round(float(brier.mean()),6),nll=round(float(loss.mean()),6),ece=round(float(ece),6),
                actual=round(float(y.mean()),5),estimated=round(float(p.mean()),5),bins=summary)

def contrast(rows,method):
    groups=defaultdict(list)
    for r in rows:groups[r["series"]].append((r["adaptive"]-r["y"])**2-(r[method]-r["y"])**2)
    parts=np.array([(sum(g),len(g)) for g in groups.values()]);m=len(parts)
    draw=np.random.default_rng(plan["randomSeed"]).integers(0,m,(plan["bootstrap"],m))
    totals=parts[draw].sum(axis=1);delta=totals[:,0]/totals[:,1]
    return dict(delta=round(float(parts[:,0].sum()/parts[:,1].sum()),6),ci95=np.percentile(delta,[2.5,97.5]).round(6).tolist())

def summarize(rows):
    return {k:metrics(rows,k) for k in methods}

def score(split):
    assert split in plan["streams"]
    def get(n):return json.loads(gzip.decompress((root/(split+"-"+n+".json.gz")).read_bytes()))
    x=get("inputs");y=get("audit");z=get("replay")
    if split!="pilot":
        assert sha("seal.json")==x["seal"]==y["seal"]==z["meta"]["seal"]
        for name,h in read("seal")["files"].items():assert sha(name)==h,name
    assert z["stamp"]==sha("experience.mjs")
    assert z["meta"]["inputs"]==sha(split+"-inputs.json.gz") and z["meta"]["ledger"]==sha(split+"-audit.json.gz")
    rows=[];counts=Counter();weights=defaultdict(list);profiles=Counter()
    assert len(z["logs"])==plan["streams"][split]
    for i,(vs,ys,log) in enumerate(zip(x["records"],y["records"],z["logs"],strict=True)):
        past=[];seen=set();tally=Counter()
        assert len(vs)==len(ys)==len(log["timeline"])==plan["rounds"]
        for t,(items,proofs,r) in enumerate(zip(vs,ys,log["timeline"],strict=True)):
            assert r["experience"]["round"]==t and len(items)==len(proofs)==8
            assert len({v["request"] for v in items})==4
            assert len({(v["scope"]["app"],v["request"]) for v in items})==8
            for u,arrival,verdict in past:
                if arrival!=t:continue
                retired=u["scope"]["app"]=="form" and u["round"]<plan["change"]<=t
                tally["retired" if retired else "pending" if verdict=="unknown" else "accepted"]+=1
            for v,a,p in zip(items,proofs,r["results"],strict=True):
                s=v["scope"];service=s["app"];phase=int(t>=plan["change"])
                assert s["workspace"]==f"lab-{i}" and s["version"]==1+int(service=="form" and phase)
                assert s["operation"]==("fill" if service=="form" else "archive") and s["schema"]==1
                assert all(a[k]==v[k] for k in ("scope","request","target","round"))
                key=(service,v["request"]);assert key not in seen;seen.add(key)
                assert t==v["round"] and t<a["available"]<=t+3 and a["attempts"]==1
                assert a["writes"]==int(a["verdict"]=="applied") and p["verified"] is False
                counts["requests"]+=1;counts[a["verdict"]]+=1
                if v["notification"] is not None:
                    assert a["arrival"]<=380 and p["report"]==a["verdict"]==v["notification"] and p["status"]=="reported"
                    counts["early"]+=1;continue
                assert p["status"]=="unresolved" and p["needsAudit"] and p["bin"]==bucket(v)
                assert a["arrival"] is None or a["arrival"]>380
                counts["unconfirmed"]+=1;counts["audit_"+a["verdict"]]+=1
                if a["arrival"] is not None:counts["laterNotification"]+=1
                if a["available"]>=len(vs):counts["beyond"]+=1
                predictions={}
                for k in methods:
                    val,pos,neg=expected(past,v,t,k);predictions[k]=val
                    if k=="adaptive":
                        assert abs(val-p["probability"])<.000000051 and abs(pos+neg-p["weight"])<.0000051
                        profile=next(e for e in r["experience"]["profiles"] if e["scope"]==s)
                        assert profile["latest"]<t and np.allclose(profile["bins"][p["bin"]],[neg,pos],rtol=0,atol=1e-8)
                        if t==plan["change"] and service=="form":assert p["weight"]==0
                        weights[service+str(t)].append(p["weight"])
                if a["verdict"]!="unknown":
                    profiles[service]+=1
                    rows.append(dict(series=i,t=t,phase=phase,app=service,y=int(a["verdict"]=="applied"),**predictions))
            # Explicit barrier: the entire round has been predicted before these become candidates.
            for v,a in zip(items,proofs,strict=True):
                if v["notification"] is None:past.append((v,a["available"],a["verdict"]))
        assert all(tally[k]==n for k,n in log["tally"].items())
        counts.update({"updates_"+k:v for k,v in tally.items()})
    assert len(rows)==counts["audit_applied"]+counts["audit_refused"]
    assert counts["requests"]==counts["early"]+len(rows)+counts["audit_unknown"]
    assert counts["unconfirmed"]==counts["updates_accepted"]+counts["updates_pending"]+counts["updates_retired"]+counts["beyond"]
    byPhase={}
    for app in plan["apps"]:
        for phase in (0,1):
            selected=[r for r in rows if r["app"]==app and r["phase"]==phase]
            byPhase[app+str(phase)]=summarize(selected)
    diffs={k:contrast(rows,k) for k in methods[:-1]}
    gate=all(diffs[k]["ci95"][1]<0 for k in ("frozen","sticky"))
    timeline=[]
    for t in range(plan["rounds"]):
        for app in plan["apps"]:
            r=[s for s in rows if s["app"]==app and s["t"]==t]
            if not r:continue
            timeline.append(dict(t=t,app=app,n=len(r),truth=round(float(np.mean([s["y"] for s in r])),5),
                weight=round(float(np.mean(weights[app+str(t)])),4),
                **{k:round(float(np.mean([s[k] for s in r])),5) for k in methods}))
    out=dict(split=split,groups=len(z["logs"]),criterion=gate,counts=counts,n=len(rows),metrics=summarize(rows),
             differences=diffs,byPhase=byPhase,timeline=timeline,probeMs=np.percentile(z["latencies"],[50,95,99]).round(4).tolist(),
             seal=x["seal"],replay=sha(split+"-replay.json.gz"))
    dst=root/(split+"-score.json")
    if dst.exists():assert read(split+"-score")==out
    else:
        with dst.open("x") as f:json.dump(out,f,allow_nan=False,indent=2)
    print(split,gate,counts,{k:out["metrics"][k]["brier"] for k in methods},diffs)

if __name__=="__main__":
    for name in sys.argv[1:]:score(name)
