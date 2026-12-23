"""Causal next-observation policies on cached, already captured sensor data."""
from case_data import *
from filter_model import FilterNet
from vision import Vision
import torch,math

def encoder(seed):
    net=Vision("resnet-ltc-gdn");net.load_state_dict(torch.load(f"weights/encoder-{seed}.pt",map_location="cpu",weights_only=True));return net.eval()

def prior_phase(net,z,clock):
    with torch.inference_mode():
        q=net.heads(torch.from_numpy(z),torch.from_numpy(clock[...,:2]))[0][:,-1].numpy()
    return q

@torch.inference_mode()
def run_policy(cases,kind,model=None,prior=None,threshold=1.,probe=None):
    n=len(cases["age"]);tick=np.zeros(n,int);path=[tick.copy()];ph=np.zeros(n);rate=np.full(n,6.3);stamp=np.zeros(n);have=np.zeros(n,bool);last_capture=np.full(n,-16.,np.float32)
    hist_z=[];hist_clock=[];predicted=[];stds=[];gains=[]
    steps=len(probe) if probe is not None else P["observations"]
    for j in range(steps):
        if probe is not None:tick=np.full(n,int(probe[j]))
        z=np.zeros((n,48),np.float32);clock=np.zeros((n,4),np.float32)
        for row in range(n):
            z[row],clock[row],last_capture[row]=obs_at(cases,row,int(tick[row]),int(path[-2][row]) if len(path)>1 else int(tick[row])-5,last_capture[row])
        hist_z.append(z);hist_clock.append(clock);xx=np.stack(hist_z,1);cc=np.stack(hist_clock,1)
        age_ms=np.clip(cc[:,-1,1]*32,0,1024);valid=cc[:,-1,2]>.5;contrast=cc[:,-1,3]
        if kind in P["models"]:
            output=model(torch.from_numpy(xx),torch.from_numpy(cc));p=output["phase"][:,-1].numpy();v=output["rate"][:,-1].numpy();risk=output["risk"][:,-1].numpy();sd=output["var"][:,-1].sqrt().numpy()
            ph=p;rate=v;gain=output.get("gain",None)
            if gain is not None:gains.append(gain[:,-1].numpy())
        elif kind in ["prior08","pll","holdover","freeze"]:
            p=prior_phase(prior,xx,cc);captureTime=tick*16-age_ms;dt=np.maximum(captureTime-stamp,1.)
            projected=(ph+rate*dt/1000)%1;innovation=wrap(p-projected)
            informative=valid & ((contrast>.035) if kind in ["holdover","freeze"] else np.ones(n,bool))
            if kind=="freeze":rate=np.where(informative,np.clip(rate+.48*innovation/(dt/1000).clip(.024),4,9),rate);ph=np.where(informative,p,ph);stamp=np.where(informative,captureTime,stamp);have|=informative
            else:
                ph=np.where(informative,(projected+.9*innovation)%1,projected)
                rate=np.where(informative,np.clip(rate+.48*innovation/(dt/1000).clip(.024),4,9),rate)
                stamp=np.where(informative,captureTime,stamp);have|=informative
            p=ph;v=rate;sd=np.zeros(n);risk=np.zeros(n);gain=np.zeros(n)
        elif kind in ["uniform"]:
            p=ph;v=rate;sd=np.ones(n)*.25;risk=np.ones(n);gain=np.zeros(n)
        else:raise ValueError(kind)
        predicted.append(p);stds.append(sd);
        if probe is not None:
            tick=np.asarray(probe[j]*np.ones(n),int);path.append(tick.copy());continue
        if j==0:desired=np.full(n,63/12)
        elif kind=="uniform":desired=(63-tick)/(P["observations"]-1-j)
        else:
            eta=(1-p)%1;due=np.maximum(0,eta/np.maximum(v,1e-3)*1000-age_ms)/16
            desired=np.where((due>=2)&(due<=8),due,(63-tick)/(P["observations"]-1-j))
            desired=np.where(due<1.5,2,desired);desired=np.where(due>8.5,np.clip((due+(63-tick)/(P["observations"]-1-j))/3,3,7),desired)
            if kind in P["models"]:desired=np.where(risk>threshold,np.minimum(desired,4.),desired)
        if j<P["observations"]-1:
            gap=snap(desired,tick,j);tick=tick+gap;path.append(tick.copy())
    result=np.stack(path,1);assert result.shape[1]==steps+1 if probe is not None else result.shape==(n,13)
    if probe is None:assert (result[:,-1]==63).all()
    return dict(path=result,phase=np.stack(predicted,1),std=np.stack(stds,1),gain=np.stack(gains,1) if gains else None)

def state_metrics(result,cases):
    p=result["path"];row=np.arange(len(p));phase=cases["phase"][row[:,None],p.clip(max=63)];rate=cases["omega"][row[:,None],p.clip(max=63)]
    masked=cases["mask"][row[:,None],p.clip(max=63)];valid=cases["valid"][row[:,None],p.clip(max=63)]
    return dict(path=p,phaseError=circular(result["phase"],phase),rateError=np.abs(result["std"]*0+rate),masked=masked,valid=valid)
