"""Decision at tick t reads the latest completed frame only. Hidden signals stay with the scorer."""
import sys,os,gzip,json,base64,itertools
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from metrics import root,base,cfg,sha,read,save,freeze,verify,paired,summary,rnd,np
os.chdir(root/"pulse-dynamics");sys.path.insert(0,str(Path.cwd()))
import clock as c
import torch
torch.set_num_threads(1)
plan=cfg["window"];lock=c.read("locked.json")
for f in ("clock.py","corpus.py","model.py","dual.py"):
    if f in lock["hashes"]:assert c.sha(f)==lock["hashes"][f]
paths=[lock["choices"][str(s)]["residual"] for s in c.P["seedList"]]
nets=[]
for name in paths:
    assert c.sha(name)==lock["hashes"][name]
    net=c.Forecaster();net.load_state_dict(torch.load(name,map_location="cpu",weights_only=True));nets.append(net.eval())

def observed(split):
    blob=base/(split+"-window.json.gz");data=json.loads(gzip.decompress(blob.read_bytes()))
    assert data["split"]==split and data["source"]==sha("../../pulse-dynamics/Dynamics.cs")
    if split!="pilot":assert data["seal"]==verify("window")
    obs=[];events=[];modes=[];groups=[];frames=0;ages=[]
    for i,(stimulus,group) in enumerate(zip(data["inputs"],data["groups"],strict=True)):
        frames+=len(group["frames"]);stamp=np.array([r[:2] for r in group["frames"]])
        assert np.all(np.diff(stamp[:,1])>0)
        # Convert irregular native captures into a causal index with a separate hidden readback flag.
        ticks=np.arange(64)*16;ix=np.searchsorted(stamp[:,1],ticks,side="right")-1;ok=ix>=0
        assert (stamp[ix[ok],1]<=ticks[ok]).all()
        start=stamp[ix,0];age=ticks-start;age[~ok]=-1;work=stamp[ix,1]-start;work[~ok]=0;ages.extend(age[ok])
        raw=np.stack([np.frombuffer(base64.b64decode(v,validate=True),np.uint8).reshape(4,17) for _,_,v in group["frames"]])
        for k,row in enumerate(stimulus):
            gray=raw[ix,k,:16].astype(np.float32)/255.;gray[~ok]=.12
            obs.append(dict(visual=gray,work=work.copy(),age=age.copy(),token=np.zeros((64,10),np.float32),audio=np.zeros((64,8),np.float32)))
            lane=[]
            for a,b in group["events"][k]:
                if a>1008:continue
                visible=ok&(start>=a)&(ticks<b)&(raw[ix,k,16]==1)
                lane.append(dict(at=a,end=b,visible=visible));modes.append(row[0]);groups.append(i)
            events.append(lane)
    return {k:np.stack([o[k] for o in obs]) for k in obs[0]},c.flatten(events),np.array(groups),np.array(modes),frames,sha(blob),rnd(np.median(ages))

@torch.inference_mode()
def route(sensor,net,lag,begin=0,shift="both"):
    assert set(sensor)=={"visual","token","audio","work","age"}
    n=len(sensor["age"]);idx=np.arange(n);t=np.zeros(n,int);prev=t;trace=[t];h=c.initialize(n);updates=0
    past=np.zeros((n,12,32),np.float32)
    for j in range(12):
        past[:,j],_,due,_=c.advance(sensor,idx,t,j,prev,h)
        remaining=(63-t)/(12-j);ok=c.legal(t,j)
        gap=c.disc(c.nextgap(due,remaining,lag) if j else remaining,ok)
        if net is not None and j>=max(1,begin):
            hint,_=c.forecast_gap(net,past[:,:j+1],remaining,"cpu")
            move=np.clip(c.disc(hint,ok)-gap,0 if shift=="late" else -1,0 if shift=="early" else 1)
            updates+=int(np.count_nonzero(move));gap=gap+move
        assert ok[idx,gap-2].all();prev=t;t=t+gap;trace.append(t)
    path=np.stack(trace,1);assert np.all(path[:,-1]==63) and path.shape==(n,13)
    return path,updates

def compute(data,args):
    sensor,targets=data[:2];trajectories=[];changes=[]
    for model in (nets if len(args)>1 else [None]):
        path,count=route(sensor,model,*args);trajectories.append(path);changes.append(count)
    scores=np.stack([c.measure(p,targets)[0] for p in trajectories])
    return scores,np.stack(trajectories),rnd(np.mean(changes))

def tune():
    assert not (base/"window-lock.json").exists()
    options=[[lag] for lag in plan["lags"]]+[list(q) for q in itertools.product(plan["lags"],plan["steps"],plan["shifts"])]
    old=[plan["oldLag"],0,"both"];trials=[]
    for split in ["train","val"]:
        sensor,events,_=c.load(split);target=c.flatten(events);data=sensor,target
        if split=="val":
            for model in nets:
                expected=c.route(sensor,"residual",22,model)["path"]
                assert np.array_equal(expected,route(sensor,model,*old)[0])
        for args in options:
            scores,_,updates=compute(data,args);trials.append(dict(split=split,args=args,updates=updates,**summary(scores)))
        if split=="train":
            best=sorted((t for t in trials if len(t["args"])>1 and t["updates"]>0),key=lambda t:t["cost"])[:10]
            options=[[lag] for lag in plan["lags"]]+[t["args"] for t in best]
            if old not in options:options.append(old)
    val=[t for t in trials if t["split"]=="val"];bestPLL=min((t for t in val if len(t["args"])==1),key=lambda t:t["cost"])
    anchor=next(t for t in val if t["args"]==old)
    candidates=[t for t in val if len(t["args"])>1 and t["updates"]>0 and t["miss"]<=anchor["miss"]]
    chosen=min(candidates,key=lambda r:r["cost"]) if candidates else anchor
    methods=dict(pll=[22],tunedPLL=bestPLL["args"],original=old,tuned=chosen["args"])
    save("window-dev.json",dict(methods=methods,search=trials));print(methods,anchor,chosen,flush=True)
    freeze("window",["window.py","capture.py","window-dev.json",*["../../pulse-dynamics/"+n for n in ["Dynamics.cs","clock.py","model.py","corpus.py","dual.py","locked.json","data/train.gz","data/val.gz",*paths]]])

def score(split):
    data=observed(split);sensor,target,groups,modes,frames,digest,age=data
    options=read("window-dev.json")["methods"] if split!="pilot" else dict(pll=[22],original=[22,0,"both"],tuned=[18,3,"both"])
    scores={};routes={};brief={}
    for name,args in options.items():
        d,trace,changes=compute(data,args);scores[name]=d;routes[name]=trace
        brief[name]=dict(**summary(d),changes=changes)
    archive=base/(split+"-decisions.npz")
    if archive.exists():
        with np.load(archive,allow_pickle=False) as f:
            for k,x in routes.items():assert np.array_equal(f[k],x)
    else:
        with archive.open("xb") as f:np.savez_compressed(f,**routes)
    comparison={name:paired(scores["tuned"],v,groups) for name,v in scores.items() if name!="tuned"}
    by={mode:{n:summary(x[:,modes==j]) for n,x in scores.items()} for j,mode in enumerate(c.P["modes"])}
    out=dict(split=split,seal=verify("window") if split!="pilot" else None,source=digest,decisions=sha(archive),groups=len(np.unique(groups)),
        frames=frames,ageMedianMs=age,events=len(groups),methods=options,results=brief,paired=comparison,by=by)
    save(split+"-clock.json",out);print(split,brief,comparison["pll"],flush=True)

if __name__=="__main__":
    for mode in sys.argv[1:]:
        assert mode in ("pilot","fit","first","second")
        if mode=="fit":tune()
        else:score(mode)
