"""Keep label assembly separate from what the causal controller consumes."""
from world_data import *

def random_path(n,seed):
    rng=np.random.default_rng(seed);t=np.zeros(n,int);history=[t]
    for j in range(N):
        desired=(63-t)/(N-j)+rng.uniform(-3.4,3.4,n)
        desired[:n//4]=(63-t[:n//4])/(N-j)
        t=t+snap(desired,t,j);history.append(t)
    path=np.stack(history,1);assert (path[:,-1]==63).all();return path

def clock_features(ts,age,contrast):
    last=np.concatenate([ts[:,:1]-5,ts[:,:-1]],1)
    return np.stack([(ts-last)/10,age.clip(0,32)/32,(age>=0).astype(float),contrast],-1).astype(np.float32)
def sensor_path(obs,path):
    assert set(obs)=={"z","age","contrast"}
    i=np.arange(len(path))[:,None]
    return obs["z"][i,path],clock_features(path,obs["age"][i,path],obs["contrast"][i,path])
def teacher(d,path):
    i=np.arange(len(path))[:,None];look=path[...,None]+H;sel=look.clip(max=63)
    phi=d["phase"][i[...,None],sel]*2*np.pi;vec=np.stack([np.cos(phi),np.sin(phi)],-1)
    light=np.zeros_like(d["phase"]);np.maximum.at(light,d["lane"],d["visible"].astype(np.float32))
    valid=(look<64)&(d["age"][i,path,None]>=0)
    return dict(vec=vec,freq=1/d["period"][i,path],valid=valid.astype(np.float32),
        light=light[i[...,None],sel],tiles=d["tiles"][d["group"][:,None],sel[...,3]],next_clean=d["clean"][i,sel[...,3]])
def tensors(data,path,dev):
    xx=sensor_path(observations(data),path);lab=teacher(data,path)
    f=lambda v:torch.as_tensor(v,dtype=torch.float32,device=dev)
    return tuple(f(x) for x in xx),{k:f(x) for k,x in lab.items()}
def batches(data,seed,epoch,dev):
    rng=np.random.default_rng(seed+epoch*7919);n=len(data["age"])
    for rep in range(3):
        # Shuffle the lanes which receive uniform rather than jittered observation times.
        p=random_path(n,seed*5909+epoch*3+rep)[rng.permutation(n)]
        x,y=tensors(data,p,dev)
        for rows in np.split(rng.permutation(n),n//P["batch"]):
            ids=torch.as_tensor(rows,device=dev);yield tuple(v.index_select(0,ids) for v in x),{k:v.index_select(0,ids) for k,v in y.items()}
