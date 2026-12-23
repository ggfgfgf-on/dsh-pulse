"""Pulse Sync: arrival-time scheduling, no privileged cue in the model input."""
import json,gzip,base64,hashlib
import numpy as np
from pathlib import Path
import torch
from dual import Hier
from torch.nn import functional as F
P=json.loads(Path("plan.json").read_text(encoding="utf-8-sig"));T=64;L=12;G=np.arange(2,9);grid=np.arange(T)*16
def read(path):return json.loads(Path(path).read_text(encoding="utf-8-sig"))
def sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def dump(p,d):
    p=Path(p);p.parent.mkdir(exist_ok=True,parents=True);tmp=p.with_suffix(".tmp");tmp.write_text(json.dumps(d,allow_nan=False,indent=2,ensure_ascii=False),encoding="utf8");tmp.replace(p)
def pct(x):return [round(float(np.percentile(x,p)),3) for p in (50,95)]
def streams(split):
    if split=="test":
        if not Path("sealed.json").is_file():raise RuntimeError("test locked")
        with gzip.open("data/external.jsonl.gz","rt",encoding="utf-8") as s:return [json.loads(t) for t in s]
    filename=Path("data")/(split+".json.gz");assert sha(filename)==read("data/splits.json")[split]["sha"]
    return json.loads(gzip.decompress(filename.read_bytes()))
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
def snapshots(batch,lane):
    f=batch["frames"];times=np.array([[a,b] for a,b,_ in f])
    assert np.all(np.diff(times[:,1])>0) and np.all(times[:,0]<=times[:,1])
    ix=times[:,1].searchsorted(grid,side="right")-1
    # No observation until the read has completed. A blank initial frame is neutral.
    raw=np.array([np.frombuffer(base64.b64decode(s),np.uint8).reshape(4,17)[lane] for a,b,s in f])
    vis=raw[ix,:16].astype(np.float32)/255;vis[ix<0]=.12
    cost=times[ix,1]-times[ix,0];cost[ix<0]=0
    det=raw[ix,16].copy();det[ix<0]=0
    assert (times[ix[ix>=0],1]<=grid[ix>=0]).all()
    return vis,cost,det,times[ix,0]
def load(split):
    rows=[];allstats=[];rejected=[]
    for b in streams(split):
        for k,r in enumerate(b["rows"]):
            assert r["vad"]<=r["request"]<=r["chunks"][0][0]<=r["action"]<=r["done"]
            stats=[r["request"]-r["vad"],r["chunks"][0][0]-r["request"],r["action"]-r["request"],r["done"]-r["request"],len(r["chunks"])]
            allstats.append(stats);s=r.get("B",1e6);end=r.get("E",1024.)
            if s<=0 or s>grid[-1]:rejected.append((b["group"],k,r["mode"]))
            if r["mode"]<2:assert s>=r["action"]-.5
            v,cost,det,started=snapshots(b,k);tok,aud=tokens(r)
            # End/start and detector are for objective computation only. Never used to select the route.
            hit=(det==1)&(started>=s)&(grid<end);delay=np.where(hit,grid-s,300.)
            rows.append(dict(token=tok,visual=v,audio=aud,work=cost,hit=hit,loss=delay,group=b["group"],mode=r["mode"],
                         lead=s-r["action"],at=s,lane=k))
    assert len(rows)==len(allstats)
    result={key:np.stack([r[key] for r in rows]) for key in rows[0]}
    result["timing"]={key:pct(v) for key,v in zip(["vad_to_request","ttft","action","done","chunks"],np.array(allstats).T)}
    result["excluded"]=rejected;return result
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
def evaluate_path(a,ids,path):
    m=a["hit"][ids[:,None],path];jj=m.argmax(1);found=m.any(1);lat=np.where(found,a["loss"][ids,path[np.arange(len(ids)),jj]],300.)
    return lat,found,jj
