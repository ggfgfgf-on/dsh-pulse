from frames import *
from vision import Vision,objective
torch.set_num_threads(2)
def lag_track(pc,exists,age,t,ph,hz,previous,have):
    dt=np.maximum(t*16-age-previous,1.);proj=ph+dt*hz;err=(pc-proj+.5)%1-.5
    ok=exists&have;err=np.where(ok,err,0);phi=np.where(ok,(proj+.90*err)%1,np.where(exists,pc,0))
    rate=np.clip(hz+.48*err/np.maximum(dt,24),1/270,1/112)
    return phi,rate,t*16-age,have|exists

def target_gap(remaining,due):
    target=(due+22.)/16
    step=np.floor(target+.5)
    step=np.where((step>=2)&(step<=8),step,remaining);step=np.where(target<1.5,2,step)
    return np.where(target>8.5,np.clip((target+remaining)/3,3,7),step)

def clock_inputs(age,at,last):
    return np.stack((np.minimum((at-last)*.1,1.),np.clip(age/32,0,1)),axis=-1).astype(np.float32)

@torch.inference_mode()
def route(sensors,model,device="cpu",detail=False):
    assert set(sensors)=={"rgb","age"};image=sensors["rgb"];ages=sensors["age"]
    n=len(image);idx=np.arange(n);t=np.zeros(n,int);prev=t;paths=[t]
    features=[];timing=[];pred=[];ph=np.zeros(n);hz=np.full(n,1/180);when=np.zeros(n);have=np.zeros(n,bool)
    for j in range(L):
        age=ages[idx,t];cur=image[idx,t];remain=(63-t)/(L-j)
        if isinstance(model,str):
            assert model in ("pll","uniform")
            # Average top quarter as in Pulse Dynamics 07.
            pc=((cur[:,:8].mean((1,2,3))-100/3)/(94*24/36*248/256)).clip(0,1)
        else:
            z=model.encode(torch.from_numpy(cur[:,None]).to(device));features.append(z)
            timing.append(torch.from_numpy(clock_inputs(age,t,prev if j else t-5)[:,None]).to(device))
            pc=model.heads(torch.cat(features,1),torch.cat(timing,1))[0][:,-1].cpu().numpy()
        pred.append(pc);ph,hz,when,have=lag_track(pc,age>=0,age,t,ph,hz,when,have)
        due=(1-ph)/hz-np.maximum(age,0)
        desired=remain if j==0 or model=="uniform" else target_gap(remain,due)
        gap=snap(desired,t,j);prev=t;t=t+gap;paths.append(t)
    p=np.stack(paths,1);assert (p[:,-1]==63).all() and np.all((np.diff(p)>=2)&(np.diff(p)<=8))
    return (p,np.stack(pred,1)) if detail else p

def replay(sensors,y,views,model,device="cpu"):
    p=route(sensors,model,device);delays,miss=measure(p,y)
    a={};
    for k in ["all",*P["views"]]:
        sel=np.ones(len(delays),bool) if k=="all" else (views[y[0]]==k)
        a[k]=dict(cost=float(delays[sel].mean()),miss=int(miss[sel].sum()),n=int(sel.sum()))
    return a,p,delays,miss
