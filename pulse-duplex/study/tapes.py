"""Causal observation tapes and delayed supervision. No input contains a future index."""
from pathlib import Path
import numpy as np, torch, json, hashlib, gzip, base64, wave
from functools import lru_cache
from scipy.io import wavfile
import sys
ROOT=Path(__file__).resolve().parent
P=json.loads((ROOT/"plan.json").read_text(encoding="utf-8-sig"))
T=P["steps"]; K=P["budget"]; L=K-1; HORIZON=7; G=np.arange(2,9); NAMES=P["modes"]
def dump(p,v):
    f=Path(p); f.parent.mkdir(exist_ok=True,parents=True);tmp=f.with_suffix(".tmp");tmp.write_text(json.dumps(v,ensure_ascii=False,allow_nan=False,indent=2),encoding="utf-8");tmp.replace(f)
def digest(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()

@lru_cache(None)
def spectra(i,rate):
    hz,v=wavfile.read(ROOT/"voice"/f"{i:02d}-{rate}.wav");v=v.astype(np.float32)/32768.
    if v.ndim>1:v=v.mean(1)
    active=np.where(abs(v)>.008)[0];assert len(active)>0
    v=v[max(0,active[0]-int(hz*.012)):]
    step=round(hz*.016);n=len(v)//step;z=v[:step*n].reshape(n,step)
    # Every bin contains only the 16 ms ending at its timestamp.
    s=np.abs(np.fft.rfft(z*np.hanning(step),axis=1));freq=np.fft.rfftfreq(step,1/hz)
    edges=(70,250,500,900,1600,2600,4100,8000)
    a=np.stack([np.log1p(s[:,(freq>=lo)&(freq<hi)].mean(1))/3 for lo,hi in zip(edges,edges[1:])]+[np.sqrt((z*z).mean(1))*6],1)
    assert np.isfinite(a).all();return a.astype(np.float32).clip(0,1)

def emit_token(token,at,message,r):
    # Deliver fragments in causal order, independent of rendering latency.
    prefix="";prev=at-1;rest=message
    while rest and at<T:
        n=int(r.integers(1,4));piece=rest[:n];rest=rest[n:];prefix+=piece
        if at>=0:
            token[at]=[1,min(1,len(piece)/4),min(1,len(prefix)/20),min(1,(at-prev)/8),float(" " in prefix),float("\n" in piece),
                       float(prefix.startswith("press")),float(prefix.startswith("scroll")),float(prefix.startswith("say")),float(prefix.startswith("refresh"))]
        prev=at;at+=int(r.integers(1,4))

def synth(seed,scenario,split):
    r=np.random.default_rng(seed);ticks=np.arange(T);token=np.zeros((T,10),np.float32);audio=np.zeros((T,8),np.float32)
    vis=np.full((T,4,4),.105,np.float32);vis[:,0,:]=.155;vis[:,2,1:3]=.18
    vis+=r.normal(0,.003,vis.shape).astype(np.float32)
    noisy=scenario==1;silent=scenario==2; mismatch=scenario==3
    work=r.integers(3,11,T) if not noisy else r.integers(6,21,T)
    if noisy:work[r.choice(T,6,replace=False)]+=r.integers(6,15,6)
    # Speech split by text: a phrase never appears in both training and evaluation.
    first,nwords={"train":(0,12),"val":(12,6),"test":(18,6)}[split]
    events=[];invalid=np.zeros(T,dtype=np.float32)
    for slot in (0,32):
        intent=slot+int(r.integers(0,17));render=int(r.integers(6,15 if not noisy else 16));start=intent+render
        end=min(start+int(r.integers(3,10)),slot+32);end=max(end,start+2)
        stale=r.random()<.23;signal=not stale or (slot==32 and len(events)==0)
        if not silent:
            token_at=int(r.integers(slot,slot+24)) if mismatch else intent
            audio_at=int(r.integers(slot,slot+25)) if mismatch else intent-int(r.integers(2,7))
            if r.random()>(.32 if noisy else .10):
                message=str(r.choice(["press 2\n","scroll 1 down\n","refresh\n"])) if r.random()<.8 else "say wait\n"
                emit_token(token,token_at,message,r)
            if r.random()>(.32 if noisy else .10):
                wavelet=spectra(first+int(r.integers(nwords)),int(r.choice([3,6])))
                i=max(0,audio_at);j=min(T,audio_at+len(wavelet));audio[i:j]+=wavelet[i-audio_at:j-audio_at]
        if not silent and r.random()>(.42 if noisy else .22):
            for t in range(intent,start):vis[t,1,((t-intent)//2)%4]+=.32
        if signal:
            events.append((start,end));vis[start:min(T,end),2,1:3]=.56
        else:
            vis[start:min(T,end),2,1:3]=.72;invalid[start]=1
    if noisy:
        audio+=r.exponential(.028,audio.shape).astype(np.float32);vis[:,3]+=r.uniform(0,.1,(T,4))
    # No scenario ID, event type, future label or time of next event supplied as input.
    return dict(token=token,audio=audio.clip(0,1),visual=vis.reshape(T,16).clip(0,1),work=np.minimum(work,31).astype(np.float32),
        ms=ticks.astype(np.float32)*16,events=events,invalid=invalid,case=scenario)

def make(split):
    if split=="test" and not Path("locked.json").exists():raise RuntimeError("Lock choices before test")
    cfg=P[split];return [synth(cfg["base"]+i,i%4,split) for i in range(cfg["sequences"])]

def pack(rows):
    return {k:np.stack([r[k] for r in rows]) for k in ("token","audio","visual","work","ms")}

def cost_table(rows):
    # Exactly score each interval (t,t+gap]; every event is counted once on any feasible path.
    n=len(rows);cost=np.zeros((n,T,len(G)),np.float32);miss=np.zeros_like(cost);at=np.arange(T)[:,None];to=at+G
    for i,r in enumerate(rows):
        now=r["ms"];work=r["work"];idx=to.clip(max=T-1);finish=now[idx]+work[idx]
        for s,e in r["events"]:
            fresh=(at<s)&(to>=s);until=now[e] if e<T else now[-1]+16*(e-T+1)
            hit=(to<e)&(finish<until);cost[i]+=fresh*np.where(hit,finish-now[s],300);miss[i]+=fresh*(~hit)
    return cost,miss

def legal(t,remaining):
    end=t[...,None]+G;return (end+(remaining-1)*G.min()<=T-1)&(end+(remaining-1)*G.max()>=T-1)

def oracle(rows):
    cost,miss=cost_table(rows);n=len(rows);tt=np.arange(T)
    future=np.full((n,T),1e5,np.float32);future[:,-1]=0;Q=[]
    for remaining in range(1,K):
        a=cost+future[:,np.minimum(T-1,tt[:,None]+G)];a[:,~legal(tt,remaining)]=1e5
        future=a.min(2);Q.append(a)
    return Q[::-1],miss

def contexts(arr):
    # Aggregate only fragments and acoustic bins ending at or before each tick.
    tok=arr["token"].copy();aud=arr["audio"].copy();last=np.zeros_like(tok[:,0]);smooth=np.zeros_like(aud[:,0])
    for t in range(T):
        last=np.where(tok[:,t,:1]>0,tok[:,t],last*.74);tok[:,t]=last
        smooth=.55*smooth+.45*aud[:,t];aud[:,t]=smooth
    return {**arr,"token":tok,"audio":aud}

def feature(a,i,t,prev,step):
    v=a["visual"][i,t];old=a["visual"][i,prev];elapsed=np.maximum(1,a["ms"][i,t]-a["ms"][i,prev]);dt=elapsed if step else np.full_like(elapsed,80)
    progress=t/(T-1);debt=(progress-step/L)*4
    h=np.stack([dt/160,a["work"][i,t]/40,np.mean(np.abs(v-old),1)*8,np.max(np.abs(v-old),1),progress,
      np.full_like(progress,step/L),debt,np.full_like(progress,step==0),np.minimum(1,dt/80),np.full_like(progress,1.)],1)
    return np.concatenate([a["token"][i,t],v,a["audio"][i,t],h.clip(-1,1)],1).astype(np.float32)

def dataset(split):
    rows=make(split);a=contexts(pack(rows));q,miss=oracle(rows);n=len(rows);idx=np.arange(n)
    r=np.random.default_rng(P[split]["base"]+61111);inv=np.stack([x["invalid"] for x in rows]);out=[]
    t=np.zeros(n,dtype=int);prev=t.copy()
    for j in range(L):
        ok=legal(t,L-j);tab=q[j][idx,t].copy();assert np.all(tab.min(1)<3000)
        tab-=tab.min(1,keepdims=True);tab[~ok]=0
        x=feature(a,idx,t,prev,j);look=np.minimum(T-1,t+7)
        # Target is computed from completed tapes, never from a partially-filled future array.
        future=a["visual"][idx,look];bad=(inv[idx[:,None],np.minimum(T-1,t[:,None]+np.arange(1,8))]>0).any(1)
        out.append(np.concatenate([x,ok.astype(np.float32),tab/300,future,bad[:,None],(t[:,None]+7<T)],1).astype(np.float32))
        # Behavior collection is independent of labels, randomly jittered around constant stride.
        g=np.argmin(np.where(ok,np.abs((T-1-t[:,None])/(L-j)-G+r.normal(0,1.65,(n,len(G)))),1000),1)
        prev=t;t=prev+G[g]
    assert np.all(t==T-1);return np.stack(out,1)

if __name__=="__main__":
    Path("data").mkdir(exist_ok=True)
    for split in ["train","val"]:
        v=dataset(split);assert np.isfinite(v).all() and v[:,:,58:74].std()>.01
        np.save("data/"+split+".npy",v);print(split,v.shape,"variance",np.round(v[:,:,:44].std((0,1)),3),"fingerprint",hashlib.sha256(v.tobytes()).hexdigest())
