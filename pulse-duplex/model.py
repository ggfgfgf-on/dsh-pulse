from __future__ import annotations
import torch
from torch import nn
import torch.nn.functional as F
import math

class MLP(nn.Module):
    def __init__(self, dims):
        super().__init__();layers=[]
        for a,b in zip(dims,dims[1:]):
            layers += [nn.Linear(a,b),nn.SiLU()]
        self.net=nn.Sequential(*layers[:-1])
    def forward(self,x): return self.net(x)

class LiquidDelta(nn.Module):
    def __init__(self, in_dim, hidden, residual=True, global_gate=True):
        super().__init__();self.hidden=hidden;self.use_residual=residual;self.use_global=global_gate
        self.input=nn.Linear(in_dim,hidden);self.recurrent=nn.Linear(hidden,hidden,bias=False)
        self.candidate=nn.Linear(hidden,hidden);self.gate=nn.Linear(hidden,hidden)
        self.tau_logit=nn.Parameter(torch.linspace(-2.0,2.0,hidden))
        self.residual=nn.Linear(in_dim,hidden) if residual else None
        self.global_gate=nn.Sequential(nn.Linear(hidden,hidden//2),nn.SiLU(),nn.Linear(hidden//2,hidden)) if global_gate else None
    def forward(self,x,dt,reset=None):
        b,t,_=x.shape;h=x.new_zeros(b,self.hidden);out=[]
        for i in range(t):
            if reset is not None:h=h*(1-reset[:,i:i+1].float())
            base=torch.tanh(self.input(x[:,i])+self.recurrent(h))
            candidate=torch.tanh(self.candidate(base))
            gate=torch.sigmoid(self.gate(torch.cat((base,h),-1)[:,:self.hidden]))
            if self.use_global:gate=gate*torch.sigmoid(self.global_gate(base.mean(0,keepdim=True))).expand_as(gate)
            tau=0.025+1.975*torch.sigmoid(self.tau_logit)
            alpha=1-torch.exp(-dt[:,i:i+1].clamp(.001,2.0)/tau)
            h=h+alpha*gate*(candidate-h)
            if self.use_residual:h=h+.025*torch.tanh(self.residual(x[:,i]))
            out.append(h)
        return torch.stack(out,1)

class DuplexLiquid(nn.Module):
    def __init__(self,hidden=64,residual=True,global_gate=True):
        super().__init__();self.hidden=hidden
        self.token=MLP([10,hidden//2,hidden//2])
        self.visual=MLP([16,hidden//2,hidden//2])
        self.audio=MLP([8,hidden//4,hidden//4])
        self.history=MLP([10,hidden//4,hidden//4])
        fused=hidden//2+hidden//2+hidden//4+hidden//4
        self.temporal=LiquidDelta(fused,hidden,residual,global_gate)
        self.norm=nn.LayerNorm(hidden)
        self.predictor=nn.Sequential(nn.Linear(hidden,hidden),nn.SiLU(),nn.Linear(hidden,16))
        self.controller=nn.Sequential(nn.Linear(hidden,hidden//2),nn.SiLU(),nn.Linear(hidden//2,4))
    def forward(self,batch):
        x=torch.cat((self.token(batch["token"]),self.visual(batch["visual"]),self.audio(batch["audio"]),self.history(batch["history"])),-1)
        h=self.norm(self.temporal(x,batch["dt"],batch.get("reset")))
        p=self.predictor(h);c=self.controller(h)
        return {"future_visual":p,"interval":c[...,0].sigmoid(),"miss":c[...,1],"ready":c[...,2],"handoff":c[...,3],"hidden":h}

def build(name):
    configs={
      "base32":{"hidden":32,"residual":False,"global_gate":False},
      "residual64":{"hidden":64,"residual":True,"global_gate":False},
      "liquid64":{"hidden":64,"residual":True,"global_gate":True},
      "liquid128":{"hidden":128,"residual":True,"global_gate":True},
    }
    if name not in configs:raise KeyError(name)
    return DuplexLiquid(**configs[name])

def loss_of(out,y):
    mask=y["mask"]
    pred=F.mse_loss(out["future_visual"][mask],y["future_visual"][mask])
    interval=F.smooth_l1_loss(out["interval"][mask],y["interval"][mask])
    miss=F.binary_cross_entropy_with_logits(out["miss"][mask],y["miss"][mask])
    ready=F.binary_cross_entropy_with_logits(out["ready"][mask],y["ready"][mask])
    handoff=F.binary_cross_entropy_with_logits(out["handoff"][mask],y["handoff"][mask])
    total=pred+interval+miss+.5*ready+.25*handoff
    return total,{"pred":pred.detach(),"interval":interval.detach(),"miss":miss.detach(),"ready":ready.detach(),"handoff":handoff.detach()}
