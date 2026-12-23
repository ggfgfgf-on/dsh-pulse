"""Paired analysis of action effects, calibration, refusals and outcome ranking."""
import hashlib,json,sys
from pathlib import Path
from collections import Counter
import numpy as np

root=Path(__file__).resolve().parent
def read(name):return json.loads((root/name).read_bytes())
def digest(name):return hashlib.sha256((root/name).read_bytes()).hexdigest()
plan=read("plan.json");actions=plan["actions"];times=plan["times"]
def put(path,content):
    if path.exists():assert json.loads(path.read_bytes())==content,path
    else:
        with path.open("x",encoding="utf-8") as f:json.dump(content,f,allow_nan=False,indent=2)

def stats(array):
    a=np.asarray(array,dtype=float)
    if not a.size:return {"n":0}
    return {"n":int(a.size),"mean":round(float(a.mean()),5),**dict(zip(("p50","p95","p99"),np.percentile(a,[50,95,99]).round(5).tolist()))}

def interval(delta):
    # Only independent snapshots are resampled, never the paired action rows.
    rng=np.random.default_rng(plan["bootstrapSeed"])
    means=delta[rng.integers(0,len(delta),size=(plan["draws"],len(delta)))].mean(axis=1)
    return np.percentile(means,[2.5,97.5]).round(5).tolist()

def evaluate(name):
    assert name in ("hold","repeat","guard")
    seal=read("seal.json");model=read("model.json")
    for key,h in seal["files"].items():assert digest(key)==h,key
    stream=read(name+"-predictions.json");labels=read(name+"-truth.json");states=read(name+"-states.json")
    assert stream["snapshot"]==dict(states=digest(name+"-states.json"),model=digest("model.json"),
        predictor=digest("predict.mjs"),seal=digest("seal.json"))
    assert len(labels)==len(states)==len(stream["results"])==plan["groups"][name]
    out=dict(split=name,groups=len(states),seal=digest("seal.json"),source=digest(name+".json.gz"),
             readback=digest(name+"-truth.json"),predictions=digest(name+"-predictions.json"),probeMs=stats(stream["costs"]))
    if name=="guard":
        for s,l,r in zip(states,labels,stream["results"]):
            assert s["status"]=="abstain" and r=={"kind":"abstain","reason":"no-stable-observation"}
        out["guard"]=dict(Counter(l["guard"] for l in labels));out["reasons"]=dict(Counter(s["reason"] for s in states))
        return out
    assert all(l["layout"]==plan["holdingLayout" if name=="hold" else "repeatLayout"] for l in labels)
    ok=[];abstain=[]
    for i,(s,l,p) in enumerate(zip(states,labels,stream["results"])):
        if p["kind"]=="abstain":abstain.append([i,p["reason"]]);continue
        assert s["status"]=="ready" and p["verified"] is False and p["historical"]
        assert [step["action"] for step in p["branches"]]==actions
        assert all([v["afterMs"] for v in b["steps"]]==times for b in p["branches"])
        for j,b in enumerate(p["branches"]):assert [v["radiusPx"] for v in b["steps"]]==model["radius"][j]
        ok.append(i)
    assert ok
    out.update(valid=len(ok),abstained=abstain,allFaults=dict(Counter(r["fault"] for r in labels)),
               maxPixelError=max(l["pixelError"] for l in labels),orders=len(set(tuple(l["order"]) for l in labels)))
    x=np.array([states[i]["x"] for i in ok]);v=np.array([states[i]["v"] for i in ok]);t=np.array(times)*.001
    ref=np.array([[labels[i]["paths"][a] for a in actions] for i in ok])
    target=np.array([labels[i]["goal"] for i in ok]);fault=np.array([labels[i]["fault"] for i in ok])
    raw=np.array([[[v["x"] for v in b["steps"]] for b in stream["results"][i]["branches"]] for i in ok])
    start=x[:,None,None];rate=v[:,None,None]
    phi=np.column_stack([np.ones(len(x)),v/160,v*abs(v)/(160**2)])
    known=start+np.einsum("nf,afh->nah",phi,model["weights"])
    assert np.max(abs(known-raw))<.000051
    broadcast=lambda a:np.broadcast_to(a,ref.shape)
    instant=start+rate*np.stack([t,np.zeros_like(t),np.minimum(.1,t),-t])[None,:,:]
    preds=dict(model=raw,hold=broadcast(start),velocity=broadcast(start+rate*t),instant=instant,
               actionBlind=broadcast(start+(phi@model["actionBlind"])[:,None,:]),
               actionOnly=start+np.asarray(model["actionOnly"])[None,:,:])
    # A strong low-capacity comparator: learn only elapsed-time multipliers.
    # Same prefixes and train groups; no knowledge of the hidden queue/receipt.
    training=read("train-states.json");targets=read("train-truth.json")
    valid=[(s,tgt) for s,tgt in zip(training,targets,strict=True) if s["status"]=="ready"]
    sv=np.array([s["v"] for s,_ in valid])
    dy=np.array([[tgt["paths"][a] for a in actions] for _,tgt in valid])-np.array([s["x"] for s,_ in valid])[:,None,None]
    coefficients=np.einsum("n,nah->ah",sv,dy)/(sv@sv)
    preds["oneSlope"]=start+rate*coefficients[None,:,:]
    # Pairing a prediction with a different action is a negative control.
    preds["rotated"]=np.roll(raw,1,axis=1)
    err={k:np.abs(y-ref) for k,y in preds.items()}
    end={k:e[:,:,-1] for k,e in err.items()}
    out["horizons"]={str(ms):{k:stats(e[:,:,h]) for k,e in err.items()} for h,ms in enumerate(times)}
    out["paired95"]={k:interval((end["model"]-e).mean(axis=1)) for k,e in end.items() if k!="model"}
    out["action"]={a:{k:stats(e[:,j]) for k,e in end.items()} for j,a in enumerate(actions)}
    out["effect"]={k:stats(abs((y[:,1:,-1]-y[:,0:1,-1])-(ref[:,1:,-1]-ref[:,0:1,-1]))) for k,y in preds.items()}
    cover=err["model"]<=np.asarray(model["radius"])[None,:,:]
    out["coverage"]={str(ms):dict(n=int(cover[:,:,h].size),hits=int(cover[:,:,h].sum()),
        byAction=cover[:,:,h].sum(axis=0).tolist()) for h,ms in enumerate(times)}
    out["faults"]={k:dict(n=int((fault==k).sum()),coverage=float(cover[fault==k,1:,-1].mean()),
        actual=stats(end["model"][fault==k,1:]),instant=stats(end["instant"][fault==k,1:])) for k in sorted(set(fault))}
    goalDiff=abs(ref[:,:,-1]-target[:,None]);best=goalDiff.min(axis=1)
    out["ranking"]={}
    for k,y in preds.items():
        chosen=abs(y[:,:,-1]-target[:,None]).argmin(axis=1)
        regret=goalDiff[np.arange(len(ok)),chosen]-best
        out["ranking"][k]=dict(optimal=int((regret==0).sum()),regret=stats(regret),
            nonRefusedOptimal=int(((regret==0)&(fault!="reject")).sum()),nonRefused=int((fault!="reject").sum()))
    out["pass"]=len(ok)==len(states) and all(out["paired95"][k][1]<0 for k in ("velocity","instant")) and float(cover[:,:,-1].mean())>=.75
    out["examples"]={}
    for k in ("ok","reject","missing"):
        j=next(j for j,f in enumerate(fault) if f==k)
        out["examples"][k]=dict(row=ok[j],x=float(x[j]),v=float(v[j]),target=int(target[j]),
            prediction=raw[j,:,-1].tolist(),truth=ref[j,:,-1].tolist())
    return out

if __name__=="__main__":
    for name in sys.argv[1:]:
        out=evaluate(name);put(root/(name+"-score.json"),out)
        if name=="guard":print(out)
        else:print(name,out["valid"],out["pass"],out["coverage"]["300"],out["paired95"],out["horizons"]["300"])
