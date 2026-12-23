"""Timing-only replay, no user windows or device control."""
from refine import Hier
from policy import *
import time, gc
from scipy.stats import rankdata
def restore(name,file):
    model=Hier(int(name[-1])) if name.startswith("dual") else Duplex(name)
    model.load_state_dict(torch.load(file,map_location="cpu",weights_only=True));return model.eval()

def source_windows():
    assert digest("data/fixture.csv.gz")=="dd08400757b86da60c118d3cca877a62fc129d95a24f94e71fe8804c65728a6d"
    tapes=[]
    with gzip.open("data/fixture.csv.gz","rt",encoding="utf-8-sig") as src:
        for line in src:
            fields=line.rstrip().split(",");op=fields[0]
            if op=="T":
                tr=dict(id=int(fields[1]),ev=[],frames=[]);tapes.append(tr)
            elif op=="B":tr["ev"].append([int(fields[2]),0,int(fields[3])])
            elif op=="E":tr["ev"][int(fields[1])][1]=int(fields[2])
            elif op=="F":
                x=np.frombuffer(base64.b64decode(fields[4]),dtype=np.uint8).reshape(4,9,4,16).mean((1,3)).reshape(16)/255
                tr["frames"].append((int(fields[1]),int(fields[2]),int(fields[3]),x))
    assert len(tapes)==24 and sum(len(r["frames"]) for r in tapes)==7751
    clips=[]
    for tr in tapes:
        allframes=tr["frames"];starts=np.array([r[0] for r in allframes]);origin=starts[0]
        tr["range"]=(origin,origin+5*T*16)
        for seg in range(5):
            grid=origin+np.arange(T)*16+seg*T*16
            ix=np.searchsorted(starts,grid,side="right")-1;assert min(ix)>=0
            selected=[allframes[i] for i in ix];times=np.array([max(g,x[0]+x[1]) for x,g in zip(selected,grid)])
            clips.append(dict(token=np.zeros((T,10),np.float32),audio=np.zeros((T,8),np.float32),
                 visual=np.stack([x[3] for x in selected]).astype(np.float32),work=np.array([x[1] for x in selected],np.float32),
                 ms=grid.astype(np.float32),capture=starts[ix],ready=times,det=np.array([x[2] for x in selected])))
    return tapes,clips,contexts(pack(clips))

@torch.inference_mode()
def replay(m,data):
    tapes,clips,a=data;n=len(clips);prev=t=np.zeros(n,dtype=int);ema=np.zeros(n);idx=np.arange(n);stack=np.empty((n,L,44),np.float32);path=[t]
    for j in range(L):
        stack[:,j]=feature(a,idx,t,prev,j);ok=legal(t,L-j)
        g=choose(m,stack[:,:j+1].copy(),ok,(T-1-t)/(L-j),ema,"cpu")
        assert np.all(ok[idx,g]);prev=t;t=prev+G[g];path.append(t)
    path=np.stack(path,axis=1);assert np.all(path[:,-1]==63)
    per=[];delays=[]
    for i,tr in enumerate(tapes):
        seen=[]
        for k in range(5*i,5*i+5):
            r=clips[k]
            for j in path[k]:
                if r["det"][j]==1:seen.append((r["capture"][j],r["ready"][j]))
        cost=[];missing=0
        for s,e,kind in tr["ev"]:
            if kind!=1 or s<tr["range"][0] or s>=tr["range"][1]:continue
            found=next((a for t,a in seen if s<=t<e and a<e),None)
            if found is None:cost.append(300);missing+=1
            else:cost.append(int(found-s));delays.append(int(found-s))
        per.append([sum(cost),len(cost),missing])
    v=np.array(per);c,n,b=v.sum(0);assert n>0
    return dict(score=float(c/n),events=int(n),missed=int(b),p50=float(np.percentile(delays,50)),p95=float(np.percentile(delays,95))),v

@torch.inference_mode()
def extra(m,pack0):
    x=pack0[...,:44]; sel=pack0[...,75]>0;truth=pack0[...,58:74]
    if isinstance(m,str):return dict(persistence=float((x[...,10:26]-truth).square().mean(-1)[sel].mean()))
    _,pred,logits=m(x);scores=logits[sel].numpy();y=pack0[...,74][sel].numpy().astype(bool);pos=int(y.sum())
    auc=(rankdata(scores)[y].sum()-pos*(pos+1)/2)/(pos*(len(y)-pos))
    costs=[];slice0=x[:1].contiguous()
    for _ in range(15):m(slice0)
    for _ in range(90):
        start=time.perf_counter_ns();m(slice0);costs.append((time.perf_counter_ns()-start)/1e6)
    aux=m.ab!="delay"
    return dict(mse=float((pred-truth).square().mean(-1)[sel].mean()) if aux else None,auc=float(auc) if aux else None,
        singleP50=float(np.percentile(costs,50)),singleP95=float(np.percentile(costs,95)),params=sum(p.numel() for p in m.parameters()))
