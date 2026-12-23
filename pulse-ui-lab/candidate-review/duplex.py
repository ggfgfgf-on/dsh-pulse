"""Calibrate only the last gap scores. The two neural models remain frozen."""
from pathlib import Path
import sys,itertools
sys.path.insert(0,str(Path(__file__).resolve().parent))
from metrics import base,root,cfg,np,read,save,sha,freeze,verify,paired,rnd
study=root/"pulse-duplex/study";sys.path.insert(0,str(study))
from validation import restore,play,genroll,synth
import torch
torch.set_num_threads(2)
plan=cfg["duplex"];lock=read(study/"locked.json")
models={};inputs=["duplex.py"]
for filename in ["locked.json","validation.py","refine.py","policy.py","model.py","tapes.py","plan.json"]:
    inputs.append("../../pulse-duplex/study/"+filename)
    if filename in lock["files"]:assert sha(study/filename)==lock["files"][filename]
for tag in ("dual1","dual2"):
    assert [row["seed"] for row in lock["selected"][tag]]==plan["seeds"]
    models[tag]=[]
    for entry in lock["selected"][tag]:
        filename=entry["path"];inputs.append("../../pulse-duplex/study/"+filename)
        assert sha(study/filename)==lock["files"][filename]
        models[tag].append(restore(tag,study/filename))

class GapShift:
    ab="hierarchical"
    def __init__(self,net,lag,scale):self.net=net;self.lag=lag;self.scale=scale
    def __call__(self,x):
        q,f,risk=self.net(x)
        left=(1-x[...,38])*63/((1-x[...,39])*12).round().clamp_min(1)
        motion=(8*(f-x[...,10:26]).abs().mean(-1)).clamp(max=1)
        gap=left+1-4*motion;bins=torch.arange(2,9,dtype=x.dtype)
        offset=gap[...,None]-bins
        adjusted=.55*(offset+self.lag).square()+self.scale*(q-.55*offset.square())
        return adjusted,f,risk

def dataset(name):
    seq=[];cases=[];groups=[]
    for i in range(plan["tapes"]):
        seed=plan["base"][name]+i
        row=synth(seed,i%4,"train" if name=="dev" else "test")
        if name=="second" or (name=="dev" and i%8>=4):
            rng=np.random.default_rng(seed+760000)
            for k in ("token","audio"):
                lag=int(rng.integers(3,10));row[k][lag:]=row[k][:-lag].copy();row[k][:lag]=0
            # Finish any read strictly before the earliest next allowed observation.
            row["work"]=np.minimum(31,row["work"]+rng.integers(3,16,64).astype(np.float32))
        seq.append(row);groups.extend([i]*len(row["events"]));cases.extend([i%4]*len(row["events"]))
    return genroll(seq),np.asarray(groups),np.asarray(cases)

def score_paths(paths,rows):
    # Reconstruct each event independently of the scheduler cost table.
    ans=[]
    for path,episode in zip(paths,rows,strict=True):
        assert path[0]==0 and path[-1]==63 and len(path)==13
        assert (np.diff(path)*16>episode["work"][path[:-1]]).all()
        for a,b in episode["events"]:
            tick=path[np.searchsorted(path,a)];arrive=tick*16+episode["work"][tick]
            ans.append(float(arrive-16*a) if arrive<b*16 else 300.)
    return ans

def trials(env,tag,lag=0,scale=1):
    costs=[];paths=[]
    for net in models[tag]:
        rule=net if (lag,scale)==(0,1) else GapShift(net,lag,scale)
        report,sums,miss,path=play(rule,env,details=True)
        values=score_paths(path,env[0]);assert abs(sum(values)-sums.sum())<.001
        assert values.count(300)==miss.sum()
        costs.append(values);paths.append(path)
    return np.array(costs),np.stack(paths)

def brief(d,cases):
    by=[rnd(d[:,cases==j].mean()) for j in range(4)]
    return dict(cost=rnd(np.mean(by)),miss=rnd((d==300).sum(axis=1).mean()),by=by,p95=rnd(np.percentile(d[d<300],95)))

@torch.inference_mode()
def fit():
    assert not (base/"duplex-lock.json").exists()
    env,groups,cases=dataset("dev");options=[]
    for lag,scale in itertools.product(plan["lags"],plan["scale"]):
        d,_=trials(env,"dual2",lag,scale);options.append(dict(lag=lag,scale=scale,**brief(d,cases)))
    ref=next(s for s in options if s["lag"]==0 and s["scale"]==1)
    select=min((s for s in options if s["miss"]<=ref["miss"]),key=lambda s:s["cost"])
    fixed={k:select[k] for k in ("lag","scale")}
    x=torch.randn((3,12,44),generator=torch.Generator().manual_seed(17131))
    other=x.clone();other[:,6:]*=-3;other[1:]=0
    for net in models["dual2"]:
        test=GapShift(net,**fixed)
        assert torch.allclose(test(x)[0][0,:6],test(other)[0][0,:6],atol=1e-5)
    save("duplex-dev.json",dict(chosen=fixed,baseline=ref,selected=select,options=options))
    freeze("duplex",[*inputs,"duplex-dev.json",*["../../pulse-duplex/study/voice/"+f"{i:02d}-{r}.wav" for i in (*range(12),*range(18,24)) for r in (3,6)]])
    print(ref,select,flush=True)

def test(name):
    seal=verify("duplex");chosen=read("duplex-dev.json")["chosen"]
    env,groups,cases=dataset(name);costs={};paths={};summary={}
    for k,tag,kw in [("dual1","dual1",{}),("dual2","dual2",{}),("tuned","dual2",chosen),("tunedSingle","dual1",chosen)]:
        d,r=trials(env,tag,**kw);costs[k]=d;paths[k]=r;summary[k]=brief(d,cases)
    comp={k:paired(costs["tuned"],costs[k],groups,cases) for k in ("dual1","dual2","tunedSingle")}
    comp["originalVsSingle"]=paired(costs["dual2"],costs["dual1"],groups,cases)
    dest=base/(name+"-duplex.npz");data={**costs,**{"route_"+k:v for k,v in paths.items()},"groups":groups,"strata":cases}
    if not dest.exists():
        with dest.open("xb") as f:np.savez_compressed(f,**data)
    else:
        with np.load(dest,allow_pickle=False) as f:
            for key,value in data.items():assert np.array_equal(f[key],value)
    save(name+"-duplex.json",dict(batch=name,seal=seal,events=len(groups),n=len(env[0]),raw=sha(dest),chosen=chosen,results=summary,contrasts=comp))
    print(name,summary,comp["dual1"],flush=True)

if __name__=="__main__":
    for name in sys.argv[1:]:
        if name=="fit":fit()
        elif name in ("first","second"):test(name)
        else:raise ValueError(name)
