"""Pulse World 09. Only causal, per-frame image features and timing are ever returned to a controller."""
import os,sys,torch,math,time,hashlib,json,gzip,struct
import numpy as np
from pathlib import Path
from vision import Vision
P=json.loads(Path("protocol.json").read_text(encoding="utf-8-sig"))
T=64;N=12;G=np.arange(2,9);ms=np.arange(T)*16;MASKS=[0,5,10,20];H=np.array(P["horizon"])
device="cuda" if torch.cuda.is_available() and "--cpu" not in sys.argv else "cpu"
torch.set_num_threads(2)
def sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def read(p):return json.loads(Path(p).read_text(encoding="utf-8-sig"))
def dump(p,x):
    p=Path(p);p.parent.mkdir(exist_ok=True,parents=True);q=p.with_suffix(".tmp");q.write_text(json.dumps(x,allow_nan=False,indent=2),encoding="utf-8");q.replace(p)
def legal(t,j):
    left=N-j-1;end=t[:,None]+G;return (end+left*2<=63)&(end+left*8>=63)
def snap(v,t,j):return G[np.argmin(np.where(legal(t,j),abs(v[:,None]-G),1e6),1)]
def synth_group(seed,idx):
    r=np.random.default_rng(seed);i=r.integers;mode=idx%4;layout=(idx//4)%3
    a=int(i(121,154));b=int(i(203,251));change=int(i(350,628));duration=int(i(42,82))
    if r.random()<.5:a,b=b,a
    if mode==0:a=b=int(i(134,233))
    period=a;ph=float(r.uniform(.01,.94));events=[];phase=[];speed=[]
    for t in range(1025):
        if mode==1 and t>=change:period=b
        if mode==2:period=a+(b-a)*t/1024
        if t:ph+=1/period
        if ph>=1:
            ph-=1;events.append((t,t+duration))
            if mode==3:period=int(i(122,252))
        phase.append(ph);speed.append(period)
    age=i(2,15,64);age[0]=-1;capture=ms-age;capture[0]=0
    theta=np.asarray(phase)[capture].astype(np.float32);periods=np.asarray(speed)[capture].astype(np.float32)
    start=int(i(330,531));pix=np.empty((64,32,48,3),np.uint8)
    light=layout==1;bg=np.array([242,236,225] if light else [25,32,43]);track=np.array([203,196,185] if light else [56,62,73])
    ink=np.array([118,29,88] if light else [70,130,180]);top=1 if layout==0 else int(r.choice([7,8,24,25,26,27]));height=5 if layout==0 else 4
    width=46 if layout==0 else int(i(25,43));left=1 if layout==0 else int(i(1,48-width));pix[:]=bg
    pix[:,12:14,2:11]=[47,79,79];pix[:,16:17,2:7]=[105,105,105]
    if layout==0:track=bg
    fill=np.clip(theta[:,None]*width-np.arange(width),0,1);bar=track+(ink-track)*fill[:,:,None]
    pix[:,top:top+height,left:left+width]=bar[:,None].round().astype(np.uint8)
    lamp=np.zeros(T,bool);ev=[]
    for at,end in events:
        if at>1008:continue
        lit=(capture>=at)&(capture<end);lamp|=lit;ev.append((at,end,lit&(ms<end)))
    pix[:,16:22,16:34]=[47,79,79];pix[lamp,16:22,16:34]=[60,179,113];pix[0]=31
    blank=pix.copy();blank[:,top:top+height,left:left+width]=bg;blank[0]=31
    return dict(rgb=pix,blank=blank,age=age.astype(np.float32),phase=theta,period=periods,events=ev,mode=mode,layout=layout,group=idx,on=start,train_occ=int(i(0,21)))

def external():
    assert Path("lock.json").is_file();groups=[];frames=0
    with gzip.open("external.gz","rb") as f:
        def get(fmt):return struct.unpack("<"+fmt,f.read(struct.calcsize("<"+fmt)))
        n=get("i")[0];assert n==P["external"]["groups"]
        for j in range(n):
            gid,mode,layout,on,a,b,ch,span,w,y,x=get("11i");assert j==gid
            times=[];images=[];ev=[]
            while True:
                k=get("B")[0]
                if k==0:break
                if k==1:ev.append([get("d")[0],1040.])
                elif k==2:ev[-1][1]=get("d")[0]
                else:
                    assert k==3;times.append(get("4d"));images.append(np.frombuffer(f.read(96*64*4),np.uint8).reshape(64,96,4)[:,:,:3][:,:,::-1])
            t=np.asarray(times);ix=np.searchsorted(t[:,1],ms,side="right")-1;valid=ix>=0;frames+=len(t)
            assert np.all(np.diff(t[:,1])>0) and np.all(t[ix[valid],1]<=ms[valid])
            start=t[ix,0];age=(ms-start).astype(np.float32);age[~valid]=-1
            rgb=np.stack(images)[ix];rgb[~valid]=31;views=[]
            for lane,duration in enumerate(MASKS):
                col=lane%2*48;row=lane//2*32;pic=rgb[:,row:row+32,col:col+48].copy()
                color=pic[:,19,24].astype(int);lit=(color[:,1]>135)&(color[:,1]-color[:,0]>48)
                events=[(s,e,valid&lit&(start>=s)&(ms<e)) for s,e in ev if s<=1008]
                if lane:assert all(np.array_equal(a[2],b[2]) for a,b in zip(events,views[0]["events"]))
                views.append(dict(rgb=pic,age=age,phase=t[ix,2].astype(np.float32),period=t[ix,3].astype(np.float32),events=events,mode=mode,layout=layout,group=j,on=on,duration=duration,mask=valid&(start>=on)&(start<on+16*duration)))
            groups.append(views)
        assert not f.read(1)
    return groups,frames

def backbone(seed,dev=device):
    p=f"weights/encoder-{seed}.pt";assert sha(p)==next(t["sha"] for t in P["weights"] if t["seed"]==seed)
    m=Vision("resnet-ltc-gdn");m.load_state_dict(torch.load(p,map_location="cpu",weights_only=True));return m.eval().to(dev)
@torch.inference_mode()
def encode(m,pics):
    # Independent encodings: a controller can only address the rows at the selected timestamps.
    inp=torch.from_numpy(np.ascontiguousarray(pics.reshape(-1,32,48,3)));dev=next(m.parameters()).device
    x=torch.cat([m.encode(chunk.to(dev)[:,None])[:,0].cpu() for chunk in inp.split(1024)]).numpy()
    return x.reshape(*pics.shape[:-3],48)
def visible_feature(pics):
    # Generic contrast in non-indicator areas, no supplied mask bit, start, duration, or layout.
    out=[]
    for pic in pics:
        bands=pic[:,np.r_[0:12,23:32]].astype(np.float32)
        out.append(np.ptp(bands,axis=(1,2)).max(1)/255)
    return np.stack(out)
def assemble(split,seed):
    if split in ("test","external"):assert Path("lock.json").exists()
    dest=Path("cache")/f"{split}-{seed}.npz";dest.parent.mkdir(exist_ok=True)
    m=backbone(seed);rows=[];frames=0
    if split=="external":
        paired,frames=external();rows=[x for g in paired for x in g];pics=np.stack([x["rgb"] for x in rows]);vectors=encode(m,pics);contrast=visible_feature(pics)
        clean=np.repeat(vectors[::4],4,0);tiles=None
    else:
        base=[synth_group(P["splitSeeds"][split]+i,i) for i in range(P[split+"Groups"])]
        pics=np.stack([r["rgb"] for r in base]);blank=np.stack([r["blank"] for r in base]);clean=encode(m,pics);dark=encode(m,blank)
        tiles=pics.reshape(len(base),64,4,8,8,6,3).mean((3,5,6),dtype=np.float32).reshape(len(base),64,32)/255
        for i,x in enumerate(base):
            for d in ([x["train_occ"]] if split=="train" else MASKS):
                t=ms-x["age"];rows.append(dict(x,duration=d,mask=(t>=x["on"])&(t<x["on"]+16*d)))
        keep=np.array([r["group"] for r in rows]);mask=np.stack([x["mask"] for x in rows])
        vectors=np.where(mask[...,None],dark[keep],clean[keep]);contrast=np.where(mask,visible_feature(blank)[keep],visible_feature(pics)[keep])
        extras=dict(cleanBase=clean,blankBase=dark,confClean=visible_feature(pics),confBlank=visible_feature(blank),tiles=tiles) if split!="train" else dict(tiles=tiles)
        clean=clean[keep]
    meta={k:np.stack([r[k] for r in rows]) for k in ["age","phase","period","mode","layout","group","on","duration","mask"]}
    intervals=[(j,s,e,ok) for j,row in enumerate(rows) for s,e,ok in row["events"]]
    signals=dict(lane=np.array([e[0] for e in intervals]),start=np.array([e[1] for e in intervals]),end=np.array([e[2] for e in intervals]),visible=np.stack([e[3] for e in intervals]))
    np.savez(dest,z=vectors,clean=clean,contrast=contrast,frames=frames,**meta,**signals,**(extras if split!="external" else {}))
    print(split,seed,"rows",len(rows),"events",len(intervals),"masked",meta["mask"].sum(),"captured",frames,flush=True)
def load(split,seed):
    if split in ("test","external"):assert Path("lock.json").exists()
    with np.load(f"cache/{split}-{seed}.npz",allow_pickle=False) as data:return {k:data[k] for k in data.files}
def observations(data):return {k:data[k] for k in ["z","age","contrast"]}
if __name__=="__main__":
    for split in (["test","external"] if "--held" in sys.argv else ["train","validation"]):
        for seed in P["seeds"]:assemble(split,seed)
