"""Duplex scheduling study. All temporal operators are causal and independent by batch row."""
import math,re
import torch
from torch import nn
from torch.nn import functional as F

class Modality(nn.Module):
    def __init__(self,n,d):
        super().__init__();self.map=nn.Sequential(nn.Linear(n,d),nn.SiLU(),nn.Linear(d,d))
    def forward(self,x):return self.map(x)

class DivisiveNorm(nn.Module):
    # Channel-global, current time only. No cross-example averages or future-time pooling.
    def __init__(self,d):
        super().__init__();self.gamma=nn.Parameter(torch.eye(d)*3-5);self.beta=nn.Parameter(torch.zeros(d))
    def forward(self,x):return x*torch.rsqrt(.001+F.softplus(self.beta)+F.linear(x.square(),F.softplus(self.gamma)))

class TimeCell(nn.Module):
    """A liquid conductance relaxation or a two-branch CfC-inspired gate."""
    def __init__(self,d,kind):
        super().__init__();self.kind=kind;self.d=d
        z=d*(2 if kind=="ltc" else 4)
        self.x=nn.Linear(d,z);self.h=nn.Linear(d,z,bias=False)
        if kind=="ltc":self.tau=nn.Parameter(torch.linspace(-2,1,d))
    def forward(self,x,dt):
        h=torch.zeros_like(x[:,0]);out=[]
        if self.kind=="ltc":tau=.025+.85*self.tau.sigmoid()
        for u,t in zip(self.x(x).unbind(1),dt.unbind(1)):
            z=u+self.h(h)
            if self.kind=="ltc":
                v,gate=z.chunk(2,-1);alpha=-torch.expm1(-(1+3*gate.sigmoid())*t/tau)
                h=h+alpha*(v.tanh()-h)
            else:
                a,b,rate,shift=z.chunk(4,-1)
                weight=(shift-(t*10.)*F.softplus(rate)).sigmoid()
                h=weight*a.tanh()+(1-weight)*b.tanh()
            out.append(h)
        return torch.stack(out,1)

class DeltaMemory(nn.Module):
    # Gated delta rule: decay a key/value map then correct its prediction at k, query with q.
    def __init__(self,d):
        super().__init__();self.n=d//8;self.qkv=nn.Linear(d,3*d);self.gates=nn.Linear(d,2*self.n);self.out=nn.Linear(d,d)
    def forward(self,x,dt):
        B,T,D=x.shape;N=self.n
        q,k,v=self.qkv(x).view(B,T,3,N,8).unbind(2)
        q=F.normalize(q,dim=-1);k=F.normalize(k,dim=-1);decay,beta=self.gates(x).chunk(2,-1)
        decay=torch.exp(-F.softplus(decay)*dt*10);beta=beta.sigmoid()
        S=x.new_zeros(B,N,8,8);out=[]
        for j in range(T):
            key=k[:,j,:,None,:]; S=S*decay[:,j,:,None,None]
            err=v[:,j,:,None,:]-key@S
            S=S+key.transpose(-1,-2)@(err*beta[:,j,:,None,None])
            out.append((q[:,j,:,None,:]@S).reshape(B,D))
        return self.out(torch.stack(out,1))

class Attention(nn.Module):
    def __init__(self,d):
        super().__init__();self.qkv=nn.Linear(d,d*3);self.out=nn.Linear(d,d);self.pos=nn.Parameter(torch.randn(12,d)*.015)
        self.ff=nn.Sequential(nn.LayerNorm(d),nn.Linear(d,2*d),nn.SiLU(),nn.Linear(2*d,d))
    def forward(self,x,dt):
        b,t,d=x.shape;z=x+self.pos[:t]
        q,k,v=self.qkv(z).view(b,t,3,4,d//4).permute(2,0,3,1,4).unbind(0)
        y=self.out(F.scaled_dot_product_attention(q,k,v,is_causal=True).transpose(1,2).reshape(b,t,d))
        return y+self.ff(y)

class Duplex(nn.Module):
    def __init__(self,name):
        super().__init__();base,_,ab=name.partition("-");kind,size=re.fullmatch(r"([a-z]+)([0-9]+)",base).groups();d=int(size)
        self.d=d;self.kind=kind;self.ab=ab;self.name=name
        self.enc=nn.ModuleList(Modality(w,d//4) for w in [10,16,8,10])
        self.mix=nn.Sequential(nn.Linear(d,d),nn.SiLU(),nn.LayerNorm(d))
        self.div=DivisiveNorm(d) if ab=="norm" else nn.Identity()
        if kind in ("gru","lstm"):self.core=(nn.GRU if kind=="gru" else nn.LSTM)(d,d,batch_first=True)
        elif kind in ("ltc","cfc"):self.core=TimeCell(d,kind)
        elif kind=="transformer":self.core=Attention(d)
        elif kind=="gdn":self.core=DeltaMemory(d)
        elif kind=="hybrid":
            self.local=TimeCell(d,"cfc");self.memory=DeltaMemory(d);self.merge=nn.Linear(2*d,d)
        else:raise ValueError(kind)
        self.norm=nn.LayerNorm(d)
        self.fast=nn.Sequential(nn.Linear(d,d),nn.SiLU())
        self.slow=nn.Sequential(nn.Linear(d,d),nn.SiLU())
        self.future=nn.Linear(d,16);self.risk=nn.Linear(d,1);self.value=nn.Linear(d,7)
        self.cross=nn.Linear(d,d,bias=False)
    def forward(self,x):
        dt=(.16*x[...,34:35]).clamp(.001,.16)
        parts=list(x.split([10,16,8,10],dim=-1))
        if self.ab in ("visual","notoken"):parts[0]=torch.zeros_like(parts[0])
        if self.ab in ("visual","noaudio"):parts[2]=torch.zeros_like(parts[2])
        u=self.div(self.mix(torch.cat([e(a) for e,a in zip(self.enc,parts)],-1)))
        if self.kind=="hybrid":y=self.merge(torch.cat((self.local(u,dt),self.memory(u,dt)),-1))
        elif self.kind in ("gru","lstm"):y=self.core(u)[0]
        else:y=self.core(u,dt)
        z=self.norm(y if self.ab=="nores" else u+y)
        slow=self.slow(z);fast=slow if self.ab=="single" else self.fast(z)+.35*self.cross(slow)
        return self.value(fast),self.future(slow).sigmoid(),self.risk(slow).squeeze(-1)

def losses(out,pack,ab):
    q,future,invalid=out;legal=pack[...,44:51]>0;cost=pack[...,51:58]
    # Counterfactual oracle regret (ms/300); labels are never part of forward().
    logits=(-q/.12).masked_fill(~legal,-1e6);prob=logits.softmax(-1)
    delay=(prob*cost).sum(-1).mean()
    fit=((q-cost).square()*legal).sum()/legal.sum()
    entropy=(prob*logits.log_softmax(-1)).sum(-1).mean()
    mask=pack[...,75];obs=pack[...,58:74]
    visual=((future-obs).square().mean(-1)*mask).sum()/mask.sum().clamp_min(1)
    stale=F.binary_cross_entropy_with_logits(invalid,pack[...,74],reduction="none")
    stale=(mask*stale).sum()/mask.sum().clamp_min(1)
    main=delay+1.4*fit+.004*entropy;aux=2.5*visual+.07*stale
    total=aux if ab=="predict" else main if ab=="delay" else main+aux
    return total,torch.stack((delay,fit,visual,stale)).detach()
