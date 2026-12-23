"""Hard scheduling loop. All controllers receive the same 13 observations, including the endpoints."""
import numpy as np, torch
from tapes import *
from model import Duplex,losses

def baseline(mode,x,ema,remain):
    if mode=="fixed":return remain
    if mode=="ewma":
        motion=x[:,36].clip(0,1);ema[:]=.65*ema+.35*motion
        return remain+1-3.5*ema-1.4*motion
    raise KeyError(mode)

def choose(m,x,ok,remain,ema,device):
    if isinstance(m,str):
        want=baseline(m,x[:,-1],ema,remain)
    else:
        q,f,r=m(torch.from_numpy(x).to(device))
        if m.ab!="predict":return np.where(ok,q[:,-1].cpu().numpy(),1e6).argmin(1)
        # Predictor-only has no trained delay readout. Convert predicted frame change to a gap deterministically.
        change=np.abs(f[:,-1].cpu().numpy()-x[:,-1,10:26]).mean(1)*8
        want=remain+1-4*np.minimum(change,1)
    return np.argmin(np.where(ok,np.abs(G-want[:,None]),1e6),1)

def genroll(rows):
    table,missing=cost_table(rows)
    return rows,contexts(pack(rows)),table,missing

@torch.no_grad()
def play(controller,context,device="cpu",details=False):
    rows,a,table,missing=context;n=len(rows);idx=np.arange(n);t=np.zeros(n,dtype=int);prev=t.copy();ema=np.zeros(n)
    cost=np.zeros(n);miss=np.zeros(n);path=[t.copy()];stack=np.zeros((n,L,44),np.float32)
    for j in range(L):
        stack[:,j]=feature(a,idx,t,prev,j);ok=legal(t,L-j)
        g=choose(controller,stack[:,:j+1].copy(),ok,(T-1-t)/(L-j),ema,device)
        assert np.all(ok[idx,g])
        cost+=table[idx,t,g];miss+=missing[idx,t,g];prev=t;t=prev+G[g];path.append(t.copy())
    assert (t==T-1).all()
    path=np.stack(path,1);cases=np.array([r["case"] for r in rows]);events=np.array([len(r["events"]) for r in rows])
    assert events.min()>0 and np.all(np.diff(path,axis=1)>=2)
    def group(mask):return float(cost[mask].sum()/events[mask].sum())
    bycase={name:group(cases==c) for c,name in enumerate(NAMES) if np.any(cases==c)}
    result=dict(score=float(np.mean(list(bycase.values()))),bycase=bycase,missed=int(miss.sum()),events=int(events.sum()))
    if details:
        total=0;delays=[];failed=0
        for i,r in enumerate(rows):
            for s,e in r["events"]:
                k=path[i,np.searchsorted(path[i],s)];end=r["ms"][e] if e<T else r["ms"][-1]+16*(e-T+1)
                received=r["ms"][k]+r["work"][k]
                if k>=e or received>=end:failed+=1;total+=300
                else:delays.append(float(received-r["ms"][s]));total+=delays[-1]
        assert failed==result["missed"] and abs(total-cost.sum())<.01
        result.update(p50=float(np.percentile(delays,50)) if delays else None,p95=float(np.percentile(delays,95)) if delays else None)
        return result,cost,miss,path
    return result
