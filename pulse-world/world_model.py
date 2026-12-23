"""Learned state estimation above the previous frozen, per-image residual features."""
import copy, math, torch
from torch import nn
from torch.nn import functional as F
from vision import TimeCell, DeltaMemory
from world_data import H, P

class LatentFilter(nn.Module):
    """Time-dependent recurrent state, stochastic innovation, and a current-image posterior."""
    def __init__(self,d=64,r=12):
        super().__init__()
        self.predict=nn.GRUCell(r+1,d)
        self.prior=nn.Linear(d,r*2)
        self.posterior=nn.Linear(2*d,2*r)
        self.combine=nn.Linear(d+r,d)
    def forward(self,u,dt):
        h=torch.zeros_like(u[:,0]);z=h[:,:12];states=[];kls=[]
        for cur,step in zip(u.unbind(1),dt.unbind(1)):
            h=self.predict(torch.cat([z,step*10],-1),h)
            m0,s0=self.prior(h).chunk(2,-1);m1,s1=self.posterior(torch.cat([cur,h],-1)).chunk(2,-1)
            s0=.12+F.softplus(s0);s1=.12+F.softplus(s1)
            kls.append((torch.log(s0/s1)+(s1.square()+(m1-m0).square())/(2*s0.square())-.5).mean(-1))
            z=m1+torch.randn_like(m1)*s1 if self.training else m1
            states.append(self.combine(torch.cat([h,z],-1)))
        return torch.stack(states,1),torch.stack(kls,1)

class StateNet(nn.Module):
    def __init__(self,name):
        super().__init__();assert name in P["models"];self.name=name;self.aux=name.endswith("aux")
        self.eye=nn.Sequential(nn.Linear(48,64),nn.LayerNorm(64),nn.SiLU())
        self.clock=nn.Linear(4,64);self.norm=nn.LayerNorm(64)
        if name=="resnet-gru":self.core=nn.GRU(64,64,batch_first=True)
        elif name=="resnet-gated":self.core=LatentFilter()
        else:self.core=TimeCell(64,"ltc")
        if "gdn" in name:self.memory=DeltaMemory(64)
        self.fuse=nn.Sequential(nn.Linear(192 if "gdn" in name else 128,96),nn.SiLU(),nn.LayerNorm(96))
        self.decode=nn.Linear(96,6*2+1+6+6+32)
        if self.aux:
            self.target=copy.deepcopy(self.eye).requires_grad_(False)
            self.project=nn.Sequential(nn.Linear(96,96),nn.SiLU(),nn.Linear(96,64))
        self.register_buffer("ahead",torch.tensor(H*16,dtype=torch.float32))
    def forward(self,z,clock):
        u=self.norm(self.eye(z)+self.clock(clock));dt=clock[...,:1]*.16
        kl=None
        if self.name=="resnet-gated":h,kl=self.core(u,dt)
        elif self.name=="resnet-gru":h=self.core(u)[0]
        elif self.name.endswith("no-memory"):
            h=self.core(u.flatten(0,1)[:,None],dt.flatten(0,1)[:,None]).reshape_as(u)
        else:h=self.core(u,dt)
        parts=[u,h]
        if hasattr(self,"memory"):parts.append(self.memory(u,dt))
        state=self.fuse(torch.cat(parts,-1));raw=self.decode(state)
        vec,rate,scale,hazard,pixels=raw.split([12,1,6,6,32],-1)
        vec=vec.reshape(*u.shape[:2],6,2)
        freq=(1/270+(1/112-1/270)*rate.sigmoid())
        # Rotate a unit phase by predicted cycles/ms; learn bounded deviations for later horizons.
        base=F.normalize(vec[:,:,:1],dim=-1,eps=1e-5);a=freq*self.ahead*2*math.pi
        c,s=base.unbind(-1);rotation=torch.stack((c*a.cos()-s*a.sin(),s*a.cos()+c*a.sin()),-1)
        phase=F.normalize(rotation+.4*torch.cat([torch.zeros_like(base),vec[:,:,1:].tanh()],2),dim=-1,eps=1e-5)
        return dict(vec=phase,freq=freq.squeeze(-1),risk=scale,hazard=hazard,tiles=pixels.sigmoid(),kl=kl,
                    latent=self.project(state) if self.aux else None)
    @torch.no_grad()
    def update_target(self):
        if self.aux:
            for teacher,student in zip(self.target.parameters(),self.eye.parameters()):teacher.lerp_(student,.02)

def criterion(model,inp,labels):
    out=model(*inp);v=labels["valid"];y=labels["vec"];dot=(out["vec"]*y).sum(-1).clamp(-1,1)
    def mean(z,w):return (z*w).sum()/w.sum().clamp_min(1)
    current=mean(1-dot[...,0],v[...,0]);horizons=mean(1-dot[...,1:],v[...,1:])
    period=mean(((out["freq"]-labels["freq"])*400).square(),v[...,0])
    # Probability of large circular error. Target is detached; it is not a mask detector.
    large=(dot.detach()<math.cos(2*math.pi*.125)).float()
    probability=mean(F.binary_cross_entropy_with_logits(out["risk"],large,reduction="none"),v)
    hazard=mean(F.binary_cross_entropy_with_logits(out["hazard"],labels["light"],reduction="none"),v)
    tiles=mean((out["tiles"]-labels["tiles"]).square().mean(-1),v[...,3])
    extra=current.new_zeros(())
    if out["kl"] is not None:extra=.018*mean(out["kl"],v[...,0])
    if model.aux:
        with torch.no_grad():target=model.target(labels["next_clean"])
        projected=out["latent"];distance=1-F.cosine_similarity(projected,target,dim=-1)
        pooled=projected.flatten(0,1);spread=F.relu(.25-torch.sqrt(pooled.var(0)+.0001)).mean()
        extra=.3*mean(distance,v[...,3])+.25*spread
    loss=current+.55*horizons+.45*period+.14*probability+.18*hazard+.08*tiles+extra
    return loss,torch.stack([loss,current,horizons,period,probability,hazard,tiles,extra]).detach()
