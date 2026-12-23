"""Secondary diagnostics: raw pixel scoring, matched interventions and attributable timing changes."""
import sys,base64,gzip,json
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from metrics import base,np,save,read,verify,paired,summary,rnd,sha
import window as study

def rawscore(name):
    original=read(name+"-clock.json");verify("window")
    file=base/(name+"-window.json.gz");raw=json.loads(gzip.decompress(file.read_bytes()))
    assert sha(file)==original["source"]
    route=base/(name+"-decisions.npz");assert sha(route)==original["decisions"]
    with np.load(route,allow_pickle=False) as z:paths={k:z[k] for k in z.files}
    costs={key:[] for key in paths}
    for g,group in enumerate(raw["groups"]):
        frames=[(s,r,base64.b64decode(p,validate=True)) for s,r,p in group["frames"]]
        for lane,events in enumerate(group["events"]):
            for start,stop in events:
                if start>1008:continue
                for key,trajectories in paths.items():
                    values=[]
                    for path in trajectories[:,4*g+lane]:
                        assert len(path)==13 and path[0]==0 and path[-1]==63 and np.isin(np.diff(path),np.arange(2,9)).all()
                        d=300.
                        for step in path:
                            now=16*int(step)
                            if now<start or now>=stop:continue
                            frame=next((row for row in reversed(frames) if row[1]<=now),None)
                            if frame is not None and start<=frame[0] and frame[2][lane*17+16]==1:d=now-start;break
                        values.append(d)
                    costs[key].append(values)
    costs={k:np.asarray(x).T for k,x in costs.items()}
    for key,x in costs.items():
        for field,value in summary(x).items():assert original["results"][key][field]==value,(key,field)
    return costs,paths

def explain(split):
    costs,paths=rawscore(split);data=study.observed(split);sensor,target,groups,modes=data[:4]
    variants={"fixed14":[14],"both14":[14,0,"both"],"late22":[22,0,"late"],"early22":[22,0,"early"]}
    for name,args in variants.items():costs[name],paths[name],_=study.compute(data,args)
    assert np.array_equal(paths["pll"],paths["tunedPLL"])
    for key,args in read("window-dev.json")["methods"].items():
        r,trace,_=study.compute(data,args);assert np.array_equal(trace,paths[key]) and np.allclose(costs[key],r)
    # Strict prefix check: changing every sensor after a decision may not move that decision.
    count=0;args=read("window-dev.json")["methods"]["tuned"]
    for seed,net in enumerate(study.nets):
        sample={k:v[:12] for k,v in sensor.items()};reference=paths["tuned"][seed,:12]
        for j in range(12):
            cut=np.arange(64)[None,:]>reference[:,j,None]
            future={k:np.where(cut[...,None] if v.ndim==3 else cut,0,v) for k,v in sample.items()}
            after=study.route(future,net,*args)[0]
            assert np.array_equal(reference[:,:j+2],after[:,:j+2]);count+=len(reference)
    rows={k:summary(v) for k,v in costs.items()}
    diagnostics={k:paired(costs["tuned"],costs[k],groups) for k in costs if k!="tuned"}
    lots={}
    for name in ("pll","original","tuned"):
        d=costs[name];lots[name]=[summary(k) for k in d]
    return dict(checked=int(sum(x.size for k,x in costs.items() if k not in variants)),prefix=count,results=rows,
                contrasts=diagnostics,bySeed=lots,variants=variants)

if __name__=="__main__":
    for split in ("first","second"):
        result=explain(split);save(split+"-ablation.json",result)
        print(split,result["checked"],result["prefix"],{k:round(v["cost"],3) for k,v in result["results"].items()},flush=True)
