"""Split by four-lane collection batch. Open the test set only after freezing choices."""
from pathlib import Path
import gzip,base64,json,hashlib,sys
import numpy as np,torch
from dual import Hier
torch.set_num_threads(2)
P=json.loads(Path("plan.json").read_text(encoding="utf-8-sig"));grid=np.arange(64)*16;T=64;L=12;G=np.arange(2,9)
def read(f):return json.loads(Path(f).read_text(encoding="utf-8-sig"))
def dump(f,x):
    f=Path(f);f.parent.mkdir(exist_ok=True,parents=True);tmp=f.with_suffix(".part");tmp.write_text(json.dumps(x,indent=2,allow_nan=False),encoding="utf8");tmp.replace(f)
def sha(f):return hashlib.sha256(Path(f).read_bytes()).hexdigest()
def partition():
    groups={k:[] for k in ("train","val","test")};seen=set(read("previous_ids.json"));info={}
    with gzip.open("data/series.gz","rt",encoding="utf8") as src:
        for i,line in enumerate(src):
            b=json.loads(line);s=b["rows"][0]["split"];assert i==b["group"]
            assert sorted(x["mode"] for x in b["rows"])==[0,1,2,3]
            for x in b["rows"]:
                assert x["speaker"] not in seen and x["split"]==s;seen.add(x["speaker"])
            groups[s].append(b)
    for s,ds in groups.items():
        f=Path("data")/(s+".gz");assert len(ds)==P[s];assert not f.exists()
        f.write_bytes(gzip.compress(json.dumps(ds,separators=(",",":")).encode(),mtime=0))
        info[s]=dict(groups=len(ds),frames=sum(len(b["frames"]) for b in ds),sha=sha(f))
    dump("data/info.json",info);print(info)
def batches(s):
    if s=="test":assert Path("locked.json").exists(),"test set locked"
    f="data/"+s+".gz";assert sha(f)==read("data/info.json")[s]["sha"]
    return json.loads(gzip.decompress(Path(f).read_bytes()))

def tokens(r):
    token=np.zeros((T,10),np.float32);prefix="";prev=r["request"]
    for at,s in r["chunks"]:
        assert at>=prev;ix=int(np.ceil(at/16));prefix+=s
        if ix<T:
            token[ix]=[1,min(1,len(s)/4),min(1,len(prefix)/20),min(1,(at-prev)/128),float(" " in prefix),float("\n" in prefix),
                        float(prefix.startswith("press")),float(prefix.startswith("scroll")),float(prefix.startswith("focus")),float(prefix.startswith("refresh"))]
        prev=at
    audio=np.zeros((T,8),np.float32);i=r["offset"]+1;raw=np.array(r["voice"])[:T-i];audio[i:i+len(raw)]=raw
    for k in range(1,T):
        if not token[k,0]:token[k]=.74*token[k-1]
        audio[k]=.55*audio[k-1]+.45*audio[k]
    return token,audio
def legal(t,j):
    end=t[:,None]+G;left=L-1-j;return ((end+left*2)<=T-1)&((end+left*8)>=T-1)
def inputs(a,ids,t,prev,j,mode):
    v=a["visual"][ids,t];old=a["visual"][ids,prev];dt=(t-prev)*16 if j else np.full_like(t,80)
    progress=t/63;h=np.stack([dt/160,a["work"][ids,t]/40,np.mean(np.abs(v-old),1)*8,np.max(np.abs(v-old),1),progress,
       np.full_like(progress,j/L),4*(progress-j/L),np.full_like(progress,j==0),np.minimum(1,dt/80),np.ones_like(progress)],1)
    tok=a["token"][ids,t];aud=a["audio"][ids,t]
    if mode.endswith(("visual","notoken")):tok=np.zeros_like(tok)
    if mode.endswith(("visual","noaudio")):aud=np.zeros_like(aud)
    return np.concatenate([tok,v,aud,h.clip(-1,1)],axis=1).astype(np.float32)

def load(split):
    rows=[];events=[];bench=[]
    for group in batches(split):
        fs=group["frames"];stamp=np.array([[f[0],f[1]] for f in fs]);assert (np.diff(stamp[:,1])>0).all() and np.all(stamp[:,0]<=stamp[:,1])
        ix=stamp[:,1].searchsorted(grid,side="right")-1;ok=ix>=0
        assert (stamp[ix[ok],1]<=grid[ok]).all()
        raw=np.stack([np.frombuffer(base64.b64decode(f[2]),np.uint8).reshape(4,17) for f in fs])
        for lane,r in enumerate(group["rows"]):
            tok,aud=tokens(r);thumb=raw[ix,lane,:16].astype(np.float32)/255;thumb[~ok]=.12
            start=stamp[ix,0];work=stamp[ix,1]-start;work[~ok]=0;age=grid-start;age[~ok]=-1
            obs=dict(visual=thumb,work=work,token=tok,audio=aud,age=age);rows.append(obs)
            laneEvents=[];label=np.zeros(T,bool)
            for at,end in r["events"]:
                if at>grid[-1]:continue
                valid=(raw[ix,lane,16]==1)&ok&(start>=at)&(grid<end)
                assert not np.any(label&valid);label|=valid
                laneEvents.append(dict(at=at,end=end,visible=valid))
            assert len(laneEvents)>=3;events.append(laneEvents)
            bench.append(dict(group=group["group"],lane=lane,mode=r["mode"],change=r["change"],pa=r["pa"],pb=r["pb"],speaker=r["speaker"]))
    sensor={k:np.stack([r[k] for r in rows]) for k in rows[0]}
    return sensor,events,bench
def flatten(events):
    pairs=[(i,e) for i,ev in enumerate(events) for e in ev]
    return (np.array([i for i,e in pairs]),np.array([e["at"] for i,e in pairs]),np.stack([e["visible"] for i,e in pairs]))
def measure(path,target):
    i,start,valid=target;timeline=path[i];pick=valid[np.arange(len(i))[:,None],timeline]
    seen=pick.any(1);latency=np.where(seen,16*timeline[np.arange(len(i)),pick.argmax(1)]-start,300.)
    assert not (latency<0).any();return latency,~seen
if __name__=="__main__":partition()
