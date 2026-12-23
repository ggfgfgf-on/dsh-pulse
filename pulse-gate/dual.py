from model import Duplex
import torch

class Hier(Duplex):
    def __init__(self,period=1):
        super().__init__("hybrid64");self.ab="hierarchical";self.period=period
    def forward(self,x):
        dt=(.16*x[...,34:35]).clamp(.001,.16)
        u=self.mix(torch.cat([e(a) for e,a in zip(self.enc,x.split([10,16,8,10],dim=-1))],-1))
        local=self.local(u,dt)
        if self.period==2:
            delta=dt[:,::2].clone()
            delta[:,1:]=delta[:,1:]+dt[:,1:x.size(1)-1:2]
            memory=self.memory(u[:,::2],delta).repeat_interleave(2,dim=1)[:,:x.size(1)]
        else:memory=self.memory(u,dt)
        z=self.norm(u+self.merge(torch.cat((local,memory),-1)))
        slow=self.slow(z[:,::self.period]);f=self.future(slow).sigmoid();s=self.risk(slow).squeeze(-1)
        if self.period==2:
            slow=slow.repeat_interleave(2,dim=1)[:,:x.shape[1]]
            f=f.repeat_interleave(2,dim=1)[:,:x.shape[1]];s=s.repeat_interleave(2,dim=1)[:,:x.shape[1]]
        raw=self.value(self.fast(z)+.35*self.cross(slow))
        # Scheduling prior is trained by the forecast loss; policy-gradient only through the residual.
        nominal=(1-x[...,38])*63/((1-x[...,39])*12).round().clamp_min(1)
        energy=(8*(f.detach()-x[...,10:26]).abs().mean(-1)).clamp(max=1)
        prior=nominal+1-4*energy
        bins=raw.new_tensor([2.,3.,4.,5.,6.,7.,8.])
        value=(prior[...,None]-bins).square()*.55+2*torch.tanh(raw)
        return value,f,s
