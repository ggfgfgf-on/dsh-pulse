"""Fixed-budget causal policies and event scoring over the same captured cases."""
from filter_data import *
from filter_model import FilterNet
from vision import Vision
import torch,math

def load_prior(seed,device="cpu"):
    m=Vision("resnet-ltc-gdn");m.load_state_dict(torch.load(f"weights/encoder-{seed}.pt",map_location="cpu",weights_only=True));return m.eval().to(device)

@torch.inference_mode()
def run_controller(cases,kind,model=None,prior=None,riskGap=1.,device="cpu",probe=None):
    n=len(cases["age"]);rows=np.arange(n);tick=np.zeros(n,int);previous=np.full(n,-5,int);lastCapture=np.full(n,-16.,np.float32)
    path=[tick.copy()];histZ=[];histClock=[];phaseState=np.zeros(n);rateState=np.full(n,6.3);lastStamp=np.zeros(n);initialized=np.zeros(n,bool);preds=[];vars=[];gains=[]
    count=len(probe) if probe is not None else 13
    for j in range(count):
        if probe is not None:tick=np.full(n,int(probe[j]))
        z=np.zeros((n,48),np.float32);clock=np.zeros((n,4),np.float32)
        for i in range(n):z[i],clock[i],lastCapture[i]=sensor_at(cases,i,int(tick[i]),int(previous[i]),float(lastCapture[i]))
        histZ.append(z);histClock.append(clock);x=np.stack(histZ,1);c=np.stack(histClock,1)
        if kind in P["models"]:
            out=model(torch.from_numpy(x).to(device),torch.from_numpy(c).to(device))
            pred=out["phase"][:,-1].cpu().numpy()%1;rate=out["rate"][:,-1].cpu().numpy();risk=out["risk"][:,-1].cpu().numpy();var=out["var"][:,-1].cpu().numpy()
            if out.get("gain") is not None:gains.append(out["gain"][:,-1].cpu().numpy())
            phaseState=pred;rateState=rate
        elif kind in ("prior08","visual-holdover","freeze"):
            m=prior.heads(torch.from_numpy(x).to(device),torch.from_numpy(c[...,:2]).to(device))[0][:,-1].cpu().numpy()
            ageMs=np.clip(c[:,-1,1]*32,0,4096);wallNow=tick*16;captureTime=wallNow-ageMs;now=np.where(c[:,-1,2]>.5,captureTime,wallNow);delta=np.maximum(1,now-lastStamp)
            predicted=(phaseState+rateState*delta/1000)%1;innovation=(m-predicted+.5)%1-.5
            obs=(c[:,-1,2]>.5)&((c[:,-1,3]>.035) if kind in ("visual-holdover","freeze") else True)
            if kind=="freeze":
                phaseState=np.where(obs,m,phaseState)
            else:
                phaseState=np.where(obs,(predicted+.90*innovation)%1,predicted);rateState=np.where(obs,np.clip(rateState+.48*innovation/(delta/1000).clip(.024),4.,9.),rateState)
            lastStamp=np.where(obs,now,lastStamp);initialized|=obs;pred=phaseState;rate=rateState;risk=np.zeros(n);var=np.full(n,.025)
        elif kind=="uniform":pred=phaseState;rate=rateState;risk=np.ones(n);var=np.full(n,.25)
        else:raise ValueError(kind)
        preds.append(pred);vars.append(var)
        if probe is not None:path.append(tick.copy());previous=tick.copy();continue
        if j==12:continue
        if j==0:desired=np.full(n,63/12)
        else:
            ageMs=np.clip(c[:,-1,1]*32,0,4096);remaining=(63-tick)/(12-j);due=np.maximum(0,(1-pred)%1/np.maximum(rate,1e-3)*1000-ageMs)/16
            desired=np.where((due>=2)&(due<=8),due,remaining);desired=np.where(due<1.5,2,desired);desired=np.where(due>8.5,np.clip((due+remaining)/3,3,7),desired)
            if kind in P["models"] and riskGap<1:desired=np.where(risk>riskGap,np.minimum(desired,4.),desired)
        if j<12:
            nextTick=tick+project(desired,tick,j);previous=tick.copy();tick=nextTick;path.append(tick.copy())
    outPath=np.stack(path,1)
    if probe is None:assert outPath.shape==(n,13)
    else:assert outPath.shape==(n,count+1)
    if probe is None:assert (outPath[:,0]==0).all() and (outPath[:,-1]==63).all() and ((np.diff(outPath)>=2)&(np.diff(outPath)<=8)).all()
    return dict(path=outPath,phase=np.stack(preds,1),var=np.stack(vars,1),gain=np.stack(gains,1) if gains else None)

def event_table(cases):
    rows=[];starts=[];ends=[];visible=[]
    for i,signal in enumerate(cases["cue"]):
        edges=np.diff(np.r_[False,signal,False].astype(np.int8));lo=np.flatnonzero(edges==1);hi=np.flatnonzero(edges==-1)
        for a,b in zip(lo,hi):
            if a>=64:continue
            mask=np.zeros(64,bool);mask[a:b]=cases["available"][i,a:b]
            rows.append(i);starts.append(a);ends.append(b);visible.append(mask)
    return dict(row=np.asarray(rows),start=np.asarray(starts),end=np.asarray(ends),visible=np.stack(visible))

def event_cost(path,events):
    row=events["row"];ticks=path[row];found=events["visible"][np.arange(len(row))[:,None],ticks]
    hit=found.any(1);delay=np.where(hit,(ticks[np.arange(len(row)),found.argmax(1)]-events["start"])*16,300.)
    return delay,~hit
