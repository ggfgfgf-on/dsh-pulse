"""Post-hoc information-flow and phase diagnostics. No fitting or changes to primary scoring."""
from clock import *
import torch, hashlib, numpy as np
cfg=read("locked.json");res=read("results.json")
for name,expected in cfg["hashes"].items():assert sha(name)==expected
torch.set_num_threads(1)
x,y,_=load("train");e=examples(x,y,5001);reverse=examples(x,y[::-1],5001)
assert np.array_equal(e[0],reverse[0]) and not np.array_equal(e[1],reverse[1])
out=dict(identicalTrainingInputs=True,inputs=list(e[0].shape),differentTargets=int((e[1]!=reverse[1]).sum()),
    xDigest=hashlib.sha256(e[0].tobytes()).hexdigest(),reverseDigest=hashlib.sha256(reverse[0].tobytes()).hexdigest())
x,y,meta=load("test");idx=np.arange(len(meta));fixed=route(x,"uniform");path=fixed["path"]
saved=np.load("paths.npz");n=0;checked=0;err=0;balance=[];mse=[]
with torch.inference_mode():
    for seed in P["seedList"]:
        m=Forecaster().eval();m.load_state_dict(torch.load(cfg["choices"][str(seed)]["residual"],weights_only=True,map_location="cpu"))
        r=route(x,"residual",cfg["calibration"]["pll"]["margin"],m);assert np.array_equal(r["path"],saved[f"residual_{seed}_path"])
        for j in range(L):
            at=r["path"][:,j];visible=np.arange(T)[None,:]<=at[:,None]
            cut={k:np.where(visible if v.ndim==2 else visible[...,None],v,0.) for k,v in x.items()}
            z=route(cut,"residual",cfg["calibration"]["pll"]["margin"],m)
            assert np.array_equal(r["path"][:,:j+2],z["path"][:,:j+2]);assert np.array_equal(r["x"][:,:j+1],z["x"][:,:j+1])
            err=max(err,float(np.abs(r["probs"][:,:j+1]-z["probs"][:,:j+1]).max()));checked+=len(at)
        a=initialize(len(idx));features=[];records=[]
        for j in range(L):
            t=path[:,j];features.append(advance(x,idx,t,j,path[:,max(0,j-1)],a)[0])
            records.append((a["phi"].copy(),a["freq"].copy(),a["captured"].copy(),a["have"].copy()))
        q=m(torch.from_numpy(np.stack(features,axis=1)))[1].numpy();pred=np.arctan2(q[...,0],q[...,1])/(np.pi*2)
        row={}
        for dt in [1,4,8,16]:
            predErrors=[];pllErrors=[];holdErrors=[]
            for j,(ph,hz,ts,have) in enumerate(records):
                t=path[:,j];end=t+dt;mask=(end<64)&have
                current=phase(x["visual"][idx,t]);tar=phase(x["visual"][idx,end.clip(max=63)])
                def diff(v):return np.abs((v-tar+.5)%1-.5)[mask].tolist()
                predErrors+=diff(pred[:,j,dt-1]);pllErrors+=diff(ph+hz*(end*16-ts));holdErrors+=diff(current)
            row[str(dt*16)]=dict(n=len(predErrors),learned=float(np.mean(predErrors)),pll=float(np.mean(pllErrors)),hold=float(np.mean(holdErrors)))
        mse.append(row);n+=1
assert checked==8640 and err<1e-5
out.update(prefixCount=checked,prefixMaxError=err,phaseCycles={k:{field:float(np.mean([v[k][field] for v in mse])) for field in mse[0][k]} for k in mse[0]})
cmp=res["comparisons"]["residual vs pll"]["all"];delta=cmp["cost"]["diff"];rate=cmp["missPct"]["diff"]/100
out.update(missPenaltyBreakEven=300-delta/rate,scoredEvents=res["events"])
dump("diagnostics.json",out);print(json.dumps(out))
