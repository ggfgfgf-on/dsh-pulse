from corpus import *
from model import TimeCell
from torch import nn
from torch.nn import functional as F

def phase(gray):
    # Palette from our own fixture: dark 33.3, bar 127.3, 24 of 36 vertical pixels, max width 248/256.
    return np.clip((gray[...,:4].mean(-1)*255-100/3)/(94*24/36*248/256),0,1)
def phase_signal(o):
    # Purely visual feedback: pixels of two center cells, not the scoring flags.
    return (o[...,9:11].mean(axis=-1)>.355).astype(float)
def advance(c,idx,t,j,prev,history):
    gray=c["visual"][idx,t];stamp=t*16;age=c["age"][idx,t];a=age>=0;pc=phase(gray);lamp=phase_signal(gray)
    exist=history["have"];clock=stamp-age;dt=np.maximum(1,clock-history["captured"])
    freq=history["freq"];proj=history["phi"]+dt*freq;innovation=(pc-proj+.5)%1-.5
    valid=a&exist;err=np.where(valid,innovation,0)
    phi=np.where(valid,(proj+.9*err)%1,np.where(a,pc,0))
    freq=np.clip(freq+.48*err/np.maximum(dt,24),1/270,1/112)
    history.update(have=exist|a,phi=phi,captured=clock,freq=freq)
    angle=2*np.pi*pc;due=(1-phi)/freq-np.maximum(age,0)
    nominal=(1-pc)*180-np.maximum(age,0)
    measured=inputs(c,idx,t,prev,j,"dual")
    extra=np.stack([pc,np.sin(angle),np.cos(angle),lamp,np.clip(freq*180-1,-1,1),2*err,
       age.clip(0,32)/32,(dt/160).clip(0,1),valid,due/270,nominal/200,measured[:,35],measured[:,36],measured[:,40],measured[:,38],measured[:,39]],axis=1)
    return np.column_stack([gray,extra]).astype(np.float32),measured,due,nominal
def nextgap(due,remain,lag):
    # Stay near uniform when far from wrap. When in range aim a little after the wrap.
    target=(due+lag)/16
    rounded=np.floor(target+.5)
    direct=np.where((rounded>=2)&(rounded<=8),rounded,remain)
    direct=np.where(target<1.5,2,direct)
    return np.where(target>8.5,np.clip((target+remain)/3,3,7),direct)
def initialize(n):
    return dict(have=np.zeros(n,bool),phi=np.zeros(n),freq=np.full(n,1/180),captured=np.zeros(n))
def frozen(seed):
    path=f"weights/dual2-{seed}.pt";assert sha(path)==read("lineage.json")[f"dual2-{seed}"]["sha"]
    model=Hier(2);model.load_state_dict(torch.load(path,map_location="cpu",weights_only=True));return model.eval()
def disc(want,ok):return G[np.argmin(np.where(ok,np.abs(G-want[:,None]),1e9),axis=1)]

class Forecaster(nn.Module):
    """Liquid-time-constant style encoder; future observations are supervision, not model inputs."""
    def __init__(self):
        super().__init__();self.enc=nn.Sequential(nn.Linear(32,48),nn.SiLU(),nn.LayerNorm(48))
        self.cell=TimeCell(48,"ltc");self.norm=nn.LayerNorm(48)
        self.forecast=nn.Sequential(nn.Linear(48,64),nn.SiLU(),nn.Linear(64,81))
    def forward(self,x):
        u=self.enc(x);h=self.norm(u+self.cell(u,.16*x[...,23:24].clamp(.001,1.)))
        v=self.forecast(h)
        return v[...,:17],v[...,17:49].reshape(*v.shape[:2],16,2),v[...,49:65],v[...,65:]

def forecast_gap(model,x,remain,device):
    logits,_,_,_=model(torch.from_numpy(x.copy()).to(device));p=logits[:,-1].softmax(-1).cpu().numpy()
    # Aim one tick beyond the conditional median first visible frame, not the underlying hidden phase.
    ticks=1+np.sum(np.cumsum(p,axis=1)<.5,axis=1)
    return nextgap(ticks*16.,remain,12.),p

@torch.inference_mode()
def route(sensor,kind,lag=22.,model=None,device="cpu",seed=17,baseNet=None,rng=None):
    assert set(sensor)=={"visual","audio","token","work","age"}
    n=len(sensor["age"]);idx=np.arange(n);t=np.zeros(n,int);prev=t;paths=[t];h=initialize(n)
    hist=np.zeros((n,L,32),np.float32);old=np.zeros((n,L,44),np.float32);used=np.zeros(n,bool);stats=[];forecast=[]
    for j in range(L):
        hist[:,j],old[:,j],due,nominal=advance(sensor,idx,t,j,prev,h)
        remain=(63-t)/(L-j);ok=legal(t,j);balanced=disc(remain,ok)
        base=disc(nextgap(due,remain,lag),ok) if j else balanced
        if kind in ("dual","fixedStep"):
            q=baseNet(torch.from_numpy(old[:,:j+1].copy()))[0][:,-1].cpu().numpy();gap=G[np.argmin(np.where(ok,q,1e8),axis=1)]
            if kind=="fixedStep" and j==P["modal"][str(seed)][0]:gap=disc(gap+1,ok)
        elif kind=="uniform":gap=balanced
        elif kind=="nominal":gap=disc(nextgap(nominal,remain,lag),ok) if j else balanced
        elif kind=="pll":gap=base
        elif kind=="random":gap=disc(remain+rng.uniform(-3.5,3.5,n),ok)
        elif kind in ("world","residual","once"):
            intent,prob=forecast_gap(model,hist[:,:j+1],remain,device);forecast.append(prob)
            candidate=disc(intent,ok) if j else balanced
            if kind=="world":gap=candidate
            else:
                delta=np.clip(candidate-base,-1,1)
                if kind=="once":delta[used]=0
                gap=base+delta;used|=delta!=0
        else:raise ValueError(kind)
        assert ok[idx,gap-2].all();stats.append(gap-base);prev=t;t=t+gap;paths.append(t)
    path=np.stack(paths,1);assert np.all(path[:,-1]==63)
    return dict(path=path,x=hist,delta=np.stack(stats,1),probs=np.stack(forecast,1) if forecast else None)

def examples(sensor,target,seed,passes=10):
    n=len(sensor["age"]);idx=np.arange(n);rng=np.random.default_rng(seed)
    mark=np.zeros((n,T),np.int32);light=np.zeros((n,T),np.int32)
    for i,ev in enumerate(target):
        for row in ev:
            vv=np.flatnonzero(row["visible"])
            if len(vv):mark[i,vv[0]]=1;light[i,vv]=1
    phase0=phase(sensor["visual"])*np.pi*2;labels=np.stack([np.sin(phase0),np.cos(phase0),light,mark],-1)
    samples=[]
    for i in range(passes):
        k="uniform" if i==0 else "pll" if i<=3 else "random"
        r=route(sensor,k,lag=8+6*i,rng=rng)
        t=r["path"][:,:-1];look=t[...,None]+np.arange(1,17);mask=look<T
        y=labels[idx[:,None,None],np.minimum(63,look)];future=(y[...,3]>0)&mask
        first=np.where(future.any(2),future.argmax(2),16)
        # Right censoring: lack of a new event near the end is not a negative label.
        reliable=mask.all(2)|future.any(2)
        samples.append([r["x"],y,mask,first,reliable])
    return [np.concatenate(v) for v in zip(*samples)]
def mse_loss(m,x,y,mask,first,reliable):
    logits,vec,light,mark=m(x);denom=mask.sum().clamp_min(1)
    angle=(mask*(vec-y[...,:2]).square().sum(-1)).sum()/denom
    visible=(mask*F.binary_cross_entropy_with_logits(light,y[...,2],reduction="none")).sum()/denom
    arrival=(mask*F.binary_cross_entropy_with_logits(mark,y[...,3],reduction="none")).sum()/denom
    head=F.cross_entropy(logits.transpose(1,2),first,reduction="none")
    loss=(head*reliable).sum()/reliable.sum().clamp_min(1)
    return loss+.56*angle+.4*visible+.25*arrival,torch.stack([loss,angle,visible,arrival]).detach()
