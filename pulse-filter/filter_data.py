"""Causal transforms, training batches, and condition metadata kept outside the model inputs."""
import numpy as np, torch, json
P=json.loads(open("protocol.json",encoding="utf-8").read());T=P["ticks"];L=P["obs"];G=np.asarray(P["gaps"]);H=np.asarray(P["horizons"]);DUR=[0,5,10,20,31]
def gapmask(t,j):
    left=L-j-2;end=t[:,None]+G;return (end+left*2<=63)&(end+left*8>=63)
def project(v,t,j):return G[np.argmin(np.where(gapmask(t,j),np.abs(v[:,None]-G),1e6),axis=1)]
def path_set(n,seed):
    rng=np.random.default_rng(seed);t=np.zeros(n,int);cols=[t]
    for j in range(L-1):
        des=(63-t)/(L-1-j)+rng.uniform(-3.25,3.25,n);t=t+project(des,t,j);cols.append(t)
    p=np.stack(cols,1);assert np.all(p[:,0]==0)&np.all(p[:,-1]==63)&np.all((np.diff(p)>=2)&(np.diff(p)<=8));return p
def transform(data,group,path,kind,duration,start):
    group=np.asarray(group,dtype=int);t=np.asarray(path,dtype=int);kind=np.asarray(kind,dtype=int);duration=np.asarray(duration,dtype=int);start=np.asarray(start,dtype=int)
    z=data["zclean"][group[:,None],t].astype(np.float32).copy();valid=np.ones(t.shape,bool)
    contrast=data["contrast"][group[:,None],t,0].astype(np.float32).copy();within=(t>=start[:,None])&(t<(start+duration)[:,None])
    stripe=within&(kind[:,None]==1);black=within&(kind[:,None]==2);drop=within&(kind[:,None]==3)
    z=np.where(stripe[...,None],data["zstripe"][group[:,None],t],z);contrast=np.where(stripe,data["contrast"][group[:,None],t,1],contrast)
    z=np.where(black[...,None],data["zblack"][group[:,None],t],z);contrast=np.where(black,0,contrast)
    valid&=~drop;z=np.where(valid[...,None],z,0);contrast=np.where(valid,contrast,0)
    ticks=data["age"][group[:,None],t].astype(np.float32);dt=np.concatenate((np.zeros((len(t),1),np.float32),np.diff(t,axis=1).astype(np.float32)*16),axis=1)
    age=ticks.copy();last=np.full(len(t),-16.,np.float32)
    for j in range(t.shape[1]):
        captured=t[:,j]*16-ticks[:,j];last=np.where(valid[:,j],captured,last);age[:,j]=np.where(valid[:,j],ticks[:,j],t[:,j]*16-last)
    clock=np.stack((dt/160,np.clip(age,0,4096)/32,valid.astype(np.float32),np.clip(contrast/1.2,0,1)),-1).astype(np.float32)
    phase=data["phase"][group[:,None],t];omega=data["omega"][group[:,None],t];future=[];fmask=[]
    for ahead in H:
        position=t+ahead;ok=position<64;truth=data["phase"][group[:,None],position.clip(max=63)]
        future.append(np.stack((np.cos(2*np.pi*truth),np.sin(2*np.pi*truth)),-1));fmask.append(ok.astype(np.float32))
    labels=dict(phase=phase,omega=omega,futureVec=np.stack(future,2),futureValid=np.stack(fmask,2),horizons=H.astype(np.float32)*16,labelValid=np.ones_like(phase,dtype=np.float32))
    meta=dict(group=group,ticks=t,valid=valid,mask=within,kind=kind,duration=duration,start=start)
    return (z,clock),labels,meta
def batch_tensors(x,y,dev):
    cv=lambda x:torch.as_tensor(x,dtype=torch.float32,device=dev)
    return (cv(x[0]),cv(x[1])),{k:cv(v) for k,v in y.items()}
def make_train(data,seed,epoch,dev):
    rng=np.random.default_rng(seed+1709*epoch);n=len(data["age"]);group=np.tile(np.arange(n),4);kind=np.repeat(np.arange(4),n);perm=rng.permutation(len(group));group=group[perm];kind=kind[perm]
    duration=rng.integers(0,32,len(group));start=rng.integers(6,45,len(group));path=path_set(len(group),seed+epoch*19)
    x,y,_=transform(data,group,path,kind,duration,start);return batch_tensors(x,y,dev)
def to_tensor(x,dev):return tuple(torch.as_tensor(a,dtype=torch.float32,device=dev) for a in x)

def base_feature(seed,split):
    f=np.load(f"cache/{split}-{seed}.npz",allow_pickle=False)
    return {k:f[k] for k in f.files}

def make_cases(data,split):
    groups=len(data["age"]);entries=[];durations=[0,5,10,20,31]
    for g in range(groups):
        rng=np.random.default_rng(int(data["seed"][g])+773);onset=int(rng.integers(8,45))
        for kind in range(4):
            for duration in durations:entries.append((g,kind,duration,onset))
    gid=np.array([e[0] for e in entries]);kind=np.array([e[1] for e in entries]);duration=np.array([e[2] for e in entries]);onset=np.array([e[3] for e in entries])
    t=np.arange(64)[None,:];mask=(t>=onset[:,None])&(t<onset[:,None]+duration[:,None])&(kind[:,None]!=0)
    z=data["zclean"][gid].copy();contrast=data["contrast"][gid,:,0].copy()
    for i in range(len(entries)):
        if kind[i]==1:z[i,mask[i]]=data["zstripe"][gid[i],mask[i]];contrast[i,mask[i]]=data["contrast"][gid[i],mask[i],1]
        elif kind[i]==2:z[i,mask[i]]=data["zblack"][gid[i],mask[i]];contrast[i,mask[i]]=0
    available=np.ones((len(entries),64),bool);available[mask&(kind[:,None]==3)]=False;z[~available]=0;contrast[~available]=0
    cue=data["cue"][gid].copy();cue[mask&np.isin(kind,[2,3])[:,None]]=False
    return dict(z=z,contrast=contrast,available=available,age=data["age"][gid].copy(),phase=data["phase"][gid].copy(),omega=data["omega"][gid].copy(),cue=cue,
        group=gid,mechanism=kind,duration=duration,onset=onset,mask=mask,valid=available,mode=data["mode"][gid],style=data["style"][gid],period0=data["period0"][gid],period1=data["period1"][gid])

def sensor_at(cases,row,t,prev,lastCapture):
    acquired=cases["available"][row,t] and cases["age"][row,t]>=0
    capture=t*16-cases["age"][row,t] if acquired else lastCapture
    age=cases["age"][row,t] if acquired else t*16-lastCapture
    z=cases["z"][row,t].astype(np.float32) if acquired else np.zeros(48,np.float32)
    dt=max(0,(t-prev)*16);contrast=cases["contrast"][row,t] if acquired else 0.
    clock=np.array([dt/160,np.clip(age/32,0,128),float(acquired),np.clip(contrast/1.2,0,1)],np.float32)
    return z,clock,capture

def make_train_batch(data,seed,epoch,device):
    rng=np.random.default_rng(seed+1709*epoch);n=len(data["age"]);g=np.tile(np.arange(n),4);kind=np.repeat(np.arange(4),n);order=rng.permutation(len(g));g=g[order];kind=kind[order]
    duration=rng.integers(0,31,len(g));start=rng.integers(8,48,len(g));path=path_set(len(g),seed+epoch*19)
    inp,y,meta=transform(data,g,path,kind,duration,start)
    cv=lambda a:torch.as_tensor(a,dtype=torch.float32,device=device)
    x=(cv(inp[0]),cv(inp[1]))
    target={k:cv(v) for k,v in y.items()}
    return x,target
