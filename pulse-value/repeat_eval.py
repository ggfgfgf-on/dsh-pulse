from value import *
from collections import Counter
from pathlib import Path
from hashlib import sha256
cfg=read("replication.json")
class Once(nn.Module):
    def __init__(self,pair):super().__init__();self.step,self.sign=pair
    def forward(self,x):
        z=x.new_zeros((len(x),x.size(1),2))
        if x.size(1)==self.step+1:z[:,-1,int(self.sign==1)]=10
        return z
def inputs2():
    with gzip.open("data/second.jsonl.gz","rt") as file:src=[json.loads(line) for line in file]
    assert len(src)==120 and all(sorted(r["mode"] for r in b["rows"])==list(range(4)) for b in src)
    previous={r["speaker"] for g in streams("test") for r in g["rows"]};new={r["speaker"] for b in src for r in b["rows"]}
    assert len(new)==480 and len(previous)==576 and not new.intersection(previous)
    rows=[];rejected=[];starts=[];frames=0
    for j,b in enumerate(src):
        assert b["group"]==j and len(set(r["schedule"] for r in b["rows"]))==1;frames+=len(b["frames"])
        for k,r in enumerate(b["rows"]):
            assert r["vad"]<=r["request"]<=r["chunks"][0][0]<=r["action"]<=r["done"]
            start=r.get("B",1e6);end=r.get("E",1024);starts.append(r["request"])
            if start>1008:rejected.append([j,k])
            if r["mode"]<2:assert start>=r["action"]-.5
            x,c,d,begin=snapshots(b,k);tok,aud=tokens(r);hit=(d==1)&(begin>=start)&(grid<end)
            rows.append(dict(visual=x,work=c,token=tok,audio=aud,hit=hit,loss=np.where(hit,grid-start,300.),schedule=r["schedule"],mode=r["mode"],group=j,lane=k))
    a={k:np.stack([t[k] for t in rows]) for k in rows[0]};a["excluded"]=rejected
    a["request"]=np.array(starts);a["frames"]=frames;return a
def run():
    assert sha("routes.npz")==cfg["priorSha"]
    for p,h in read("sealed.json")["hashes"].items():assert sha(p)==h,p
    allMethods=["uniform","ewma","dual","residual","critic","uncertain","fixedStep"]
    seedlist=P["seeds"];val=load("validation");thresholds=read("chosen.json")["settings"];models=[]
    for s in seedlist:
        f=nets(s);nets1=load_nets(s)
        row=policy(clean(val),f,"residual",nets1,thresholds["residual"]["guard"])
        pair=Counter((int(j),int(d)) for j,d in zip(row["first"],row["delta"]) if j>=0).most_common(1)[0][0]
        assert list(pair)==cfg["modal"][str(s)];models.append((f,nets1,pair))
    a=inputs2();lane=a["mode"];g=a["group"];order=a["schedule"]
    names=["early","normal","late"];masks={"overall":g>=0,"linked":lane<2,"independent":lane>=2}
    masks.update({"time_"+k:order==k for k in names});masks.update({"mode_"+k:lane==j for j,k in enumerate(P["modes"])})
    rng=np.random.default_rng(61621);blocks={};req={}
    for tag in names:
        groups=np.unique(g[order==tag]);assert len(groups)==40
        blocks[tag]=rng.choice(groups,size=(cfg["boot"],40));req[tag]=pct(a["request"][order==tag])
    draw=np.hstack(list(blocks.values()));archive={"lane":a["lane"],"mode":lane,"group":g,"schedule":order}
    results={};compare={};losses={};misses={}
    for m in allMethods:
        d0=[];m0=[];p0=[]
        for s,(f,learners,pair) in zip(seedlist,models):
            if m=="fixedStep":state=policy(clean(a),f,"residual",[Once(pair)],1)
            elif m in METHODS:state=policy(clean(a),f,m,learners,thresholds[m]["guard"])
            elif m=="dual":state=policy(clean(a),f)
            else:state=route(a,f,m)
            stats,d,bad=assess(a,state);d0.append(d);m0.append(bad);p0.append(stats["all"]["p50p95"][1])
            tag=f"{m}_{s}";archive[tag+"_path"]=state["path"].astype(np.int8);archive[tag+"_cost"]=d;archive[tag+"_miss"]=bad
            if "first" in state:archive[tag+"_first"]=state["first"];archive[tag+"_base"]=state["base"]
        losses[m]=np.mean(d0,axis=0);misses[m]=np.mean(m0,axis=0);results[m]={}
        for k,mask in masks.items():
            results[m][k]=dict(n=int(mask.sum()),cost=float(losses[m][mask].mean()),miss=float(misses[m][mask].sum()),seedcost=[float(x[mask].mean()) for x in d0])
        results[m]["p95"]=float(np.mean(p0));print(m,round(losses[m].mean(),3),round(misses[m].sum(),2))
    for m,ref in [("fixedStep","dual"),("fixedStep","residual"),("residual","dual"),("critic","dual")]:
        out={}
        for key,mask in masks.items():
            subset=blocks[key[5:]] if key.startswith("time_") else draw
            scores={}
            for t,source in [("cost",losses),("missRate",misses)]:
                d=source[m]-source[ref];per=np.zeros(120)
                for j in np.unique(g[mask]):per[j]=d[mask&(g==j)].mean()
                scores[t]=dict(delta=float(d[mask].mean()),ci=np.percentile(per[subset].mean(1),[2.5,97.5]).tolist())
            out[key]=scores
        compare[m+" vs "+ref]=out
    np.savez_compressed("second-routes.npz",**archive)
    dump("replicated.json",dict(scores=results,paired=compare,censored=a["excluded"],frames=a["frames"],requestMs=req,source=sha("data/second.jsonl.gz"),pathHash=sha("second-routes.npz")))
if __name__=="__main__":run()
