"""Action = next observation time. Every call sees only the already sampled sensor prefix."""
from sample_world import *
from world_model import StateNet, criterion
from torch import nn

def scores(d,path):
    i=d["lane"];t=path[i];valid=d["visible"][np.arange(len(t))[:,None],t]
    hit=valid.any(1);delay=np.where(hit,16*t[np.arange(len(i)),valid.argmax(1)]-d["start"],300.)
    assert (delay>=0).all() and np.all(delay[hit]<d["end"][hit]-d["start"][hit])
    return delay,~hit

def desired(remain,due):
    target=(due+22)/16;rounded=np.floor(target+.5)
    gap=np.where((rounded>=2)&(rounded<=8),rounded,remain);gap=np.where(target<1.5,2,gap)
    return np.where(target>8.5,np.clip((target+remain)/3,3,7),gap)

def tracker(pc,valid,time,prev,rate,stamp,have,freeze=False):
    dt=np.maximum(time-stamp,1);pred=prev+dt*rate
    delta=(pc-pred+.5)%1-.5;correct=valid&have
    phi=np.where(correct,(pred+.9*delta)%1,np.where(valid,pc,prev if freeze else pred%1))
    hz=np.clip(rate+.48*np.where(correct,delta,0)/np.maximum(dt,24),1/270,1/112)
    return phi,hz,time,have|valid

@torch.inference_mode()
def run_policy(obs,kind,net=None,prior=None,probe=None,confidence=True):
    assert set(obs)=={"z","age","contrast"}
    n=len(obs["age"]);i=np.arange(n);t=np.zeros(n,int);visited=[];phases=[];rates=[];risk=[];forward=[]
    ph=np.zeros(n);hz=np.full(n,1/180);stamp=np.zeros(n);have=np.zeros(n,bool)
    count=13 if probe is None else len(probe)
    for j in range(count):
        if probe is not None:t=np.full(n,probe[j],int)
        visited.append(t);sample=np.stack(visited,1);age=obs["age"][i,t];now=t*16-age
        z,clock=sensor_path(obs,sample);x=torch.from_numpy(z);clk=torch.from_numpy(clock)
        ready=age>=0;unc=np.zeros(n)
        if kind=="uniform":pc=np.zeros(n);fore=np.zeros((n,len(H)))
        elif kind in ["prior08","persist","holdover"]:
            assert prior is not None
            pc=prior.heads(x,clk[:,:,:2])[0][:,-1].numpy()
            ok=ready if kind=="prior08" else ready & (obs["contrast"][i,t]>.055)
            ph,hz,stamp,have=tracker(pc,ok,now,ph,hz,stamp,have,kind=="persist")
            pc=ph;fore=(ph[:,None]+(0 if kind=="persist" else hz[:,None]*16*H))%1
            if kind=="persist":fore=np.broadcast_to(ph[:,None],(n,len(H)))
        else:
            out=net(x,clk);v=out["vec"][:,-1].numpy();unc=out["risk"][:,-1,0].sigmoid().numpy()
            fore=(np.arctan2(v[...,1],v[...,0])/(2*np.pi))%1;pc=fore[:,0];hz=out["freq"][:,-1].numpy()
            # Carry forward previous phase when the predicted risk of >1/8 cycle error is high.
            if confidence:
                weight=np.clip((unc-.30)/.45,0,.85)*have
                proj=(ph+(now-stamp)*hz)%1;pc=(pc+weight*((proj-pc+.5)%1-.5))%1
            ph=pc;stamp=now;have|=ready
        phases.append(pc);rates.append(hz);risk.append(unc);forward.append(fore)
        if probe is not None or j==N:continue
        remain=(63-t)/(N-j);due=(1-pc)/hz-np.maximum(age,0)
        choose=remain if j==0 or kind=="uniform" else desired(remain,due)
        if net is not None and confidence:choose-=np.clip((unc-.5)*2,0,1)
        t=t+snap(choose,t,j)
    path=np.stack(visited,1)
    if probe is None:assert path.shape==(n,13) and (path[:,-1]==63).all() and ((np.diff(path)>=2)&(np.diff(path)<=8)).all()
    return dict(path=path,phase=np.stack(phases,1),rate=np.stack(rates,1),risk=np.stack(risk,1),forecast=np.stack(forward,1))

def load_net(f,name):
    m=StateNet(name);m.load_state_dict(torch.load(f,map_location="cpu",weights_only=True));return m.eval()
def assess(d,r):
    cost,miss=scores(d,r["path"]);return dict(cost=float(cost.mean()),miss=int(miss.sum()),events=len(cost))
def circ(a,b):return np.abs((a-b+.5)%1-.5)
def fixed_grid():return np.arange(0,64,4)
def probe_phase(d,r):
    t=r["path"];i=np.arange(len(t))[:,None];err=circ(r["phase"],d["phase"][i,t]);m=d["mask"][i,t];valid=d["age"][i,t]>=0
    return dict(phaseMean=float(err[valid].mean()),masked=float(err[m&valid].mean()),freqHz=float((1000*np.abs(r["rate"]-1/d["period"][i,t]))[valid].mean()))
