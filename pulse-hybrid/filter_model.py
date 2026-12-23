"""Recurrent baselines and an explicit 2x2 covariance neural Kalman filter."""
import math,torch
from torch import nn
from torch.nn import functional as F
from vision import TimeCell,DeltaMemory

def wrap(x):return torch.remainder(x+.5,1.)-.5
def phase_to_vec(x):return torch.stack((torch.cos(2*math.pi*x),torch.sin(2*math.pi*x)),-1)
def risk_from_var(p):
    sigma=p.clamp_min(1e-8).sqrt();return torch.erfc(.125/(math.sqrt(2)*sigma)).clamp(1e-6,1-1e-6)

class FilterNet(nn.Module):
    def __init__(self,kind):
        super().__init__();self.kind=kind;self.ekf="kalman" in kind;self.use_gdn="gdn" in kind;self.contrast_floor=.03
        self.input=nn.Sequential(nn.Linear(52,64),nn.SiLU(),nn.LayerNorm(64))
        if self.ekf:
            if self.use_gdn:self.memory=DeltaMemory(64)
            self.context=nn.GRUCell(64+64+2+2+1,64)
            self.measure=nn.Sequential(nn.Linear(64+64,96),nn.SiLU(),nn.Linear(96,9))
        else:
            if kind=="gru":self.core=nn.GRU(64,64,batch_first=True)
            else:
                self.cell=TimeCell(64,"ltc");self.norm=nn.LayerNorm(64)
                if self.use_gdn:self.memory=DeltaMemory(64);self.merge=nn.Linear(128,64)
            self.out=nn.Linear(64,5)
    def forward(self,z,clock,measurement_override=None,carry=None):
        if carry is not None and z.size(1)!=1: raise ValueError("one frame per streaming call")
        # z is cached only from frames that have already been observed.
        dt=(clock[...,0]*.16).clamp(0,.25);u=self.input(torch.cat((z,clock),-1))
        if self.ekf:
            if self.use_gdn:
                memory = self.memory(u,dt[...,None]) if carry is None else delta_step(self.memory,u,dt,carry)
                u = u + memory
            n,t=u.shape[:2];m=u.new_zeros(n,2);m[:,1]=6.3
            P=torch.zeros(n,2,2,device=u.device,dtype=u.dtype);P[:,0,0]=.16;P[:,1,1]=4.0;hidden=u.new_zeros(n,64);outputs=[];rates=[];variances=[];gains=[];measurementVars=[]
            I=torch.eye(2,device=u.device,dtype=u.dtype)[None]
            if carry is not None and "state" in carry:
                m,P,hidden=carry["state"]
            for j in range(t):
                d=dt[:,j];Fmat=torch.zeros(n,2,2,device=u.device,dtype=u.dtype);Fmat[:,0,0]=1;Fmat[:,0,1]=d;Fmat[:,1,1]=1
                prior=torch.bmm(Fmat,m.unsqueeze(-1)).squeeze(-1)
                qin=torch.cat((hidden,u[:,j],prior,P.diagonal(dim1=-2,dim2=-1).clamp_min(1e-8).log().clamp(-12,8),d[:,None]),-1)
                hidden=self.context(qin,hidden);raw=self.measure(torch.cat((u[:,j],hidden),-1))
                phaseVec=F.normalize(raw[:,:2],dim=-1,eps=1e-6);theta=torch.atan2(phaseVec[:,1],phaseVec[:,0])/(2*math.pi)
                zrate=4.0+5.0*raw[:,2].sigmoid()
                if measurement_override is not None:
                    theta=measurement_override[:,j,0]
                    zrate=measurement_override[:,j,1]
                # Learned positive process and observation variances in physical state units.
                qphase=(1e-4+F.softplus(raw[:,3]).clamp(max=6)*.025)*d
                qrate=(1e-3+F.softplus(raw[:,4]).clamp(max=8)*.35)*d
                Q=torch.diag_embed(torch.stack((qphase,qrate),-1))
                cov=torch.bmm(torch.bmm(Fmat,P),Fmat.transpose(1,2))+Q
                rphase=(.001+F.softplus(raw[:,5]).clamp(max=6)*.025)
                rrate=(.03+F.softplus(raw[:,6]).clamp(max=6)*.8)
                R=torch.diag_embed(torch.stack((rphase,rrate),-1))
                informative=(clock[:,j,2]>.5)&(clock[:,j,3]>self.contrast_floor)
                S=cov+R;K=torch.linalg.solve(S.transpose(1,2),cov.transpose(1,2)).transpose(1,2)
                K=torch.where(informative[:,None,None],K,torch.zeros_like(K))
                innov=torch.stack((wrap(theta-prior[:,0]),zrate-prior[:,1]),-1)
                post0=prior+torch.bmm(K,innov.unsqueeze(-1)).squeeze(-1)
                post=torch.stack((torch.remainder(post0[:,0],1.),post0[:,1]),-1)
                A=I-K;updated=torch.bmm(torch.bmm(A,cov),A.transpose(1,2))+torch.bmm(torch.bmm(K,R),K.transpose(1,2))
                sym=(updated+updated.transpose(1,2))*.5
                Praw=torch.where(informative[:,None,None],sym,cov)
                p00=Praw[:,0,0].clamp(1e-7,.25);p11=Praw[:,1,1].clamp(1e-5,25)
                bound=.95*torch.sqrt(p00*p11);p01=Praw[:,0,1].clamp(-bound,bound)
                P=torch.stack((torch.stack((p00,p01),-1),torch.stack((p01,p11),-1)),-2)
                m=post;outputs.append(m[:,0]);rates.append(m[:,1]);variances.append(P[:,0,0]);gains.append(K.diagonal(dim1=-2,dim2=-1));measurementVars.append(torch.stack((rphase,rrate),-1))
            if carry is not None: carry["state"]=(m,P,hidden)
            phase=torch.stack(outputs,1);rate=torch.stack(rates,1);var=torch.stack(variances,1)
            return dict(phase=phase,rate=rate,var=var,risk=risk_from_var(var),gain=torch.stack(gains,1),R=torch.stack(measurementVars,1))
        if self.kind=="gru":
            h,hn=self.core(u,None if carry is None else carry.get("gru"))
            if carry is not None: carry["gru"]=hn
        else:
            h=self.norm(u+self.cell(u,dt[...,None]))
            if self.use_gdn:h=self.norm(h+self.merge(torch.cat((h,self.memory(u,dt[...,None])),-1)))
        raw=self.out(h);phaseVec=F.normalize(raw[...,:2],dim=-1,eps=1e-6)
        theta=torch.atan2(phaseVec[...,1],phaseVec[...,0])/(2*math.pi);rate=4.0+5.0*raw[...,2].sigmoid()
        var=raw[...,3].clamp(-12,0).exp();return dict(phase=theta,rate=rate,var=var,risk=risk_from_var(var))

def state_loss(net,inp,target):
    out=net(*inp);phase=wrap(out["phase"]-target["phase"]);rate=out["rate"]-target["omega"]
    valid=target["labelValid"];predPhase=phase_to_vec(out["phase"]);truePhase=phase_to_vec(target["phase"])
    current=(1-(predPhase*truePhase).sum(-1).clamp(-1,1))
    currentLoss=(current*valid).sum()/valid.sum().clamp_min(1)
    future=(out["phase"][...,None]+out["rate"][...,None]*target["horizons"][None,None,:]/1000.)%1.
    fvec=phase_to_vec(future);targetVec=target["futureVec"]
    fmask=target["futureValid"];futureError=1-(fvec*targetVec).sum(-1).clamp(-1,1)
    futureLoss=(futureError*fmask).sum()/fmask.sum().clamp_min(1)
    # Rate is measured in cycles per second and scaled consistently for all architectures.
    speed=F.smooth_l1_loss(out["rate"],target["omega"],reduction="none")
    speedLoss=(speed*valid).sum()/valid.sum().clamp_min(1)
    var=out["var"].clamp(1e-6,.25);nll=(.5*phase.square()/var+.5*var.log())
    nllLoss=(nll*valid).sum()/valid.sum().clamp_min(1)
    squared=((phase.detach().abs()>.125)&(valid>.5)).float()
    bce=F.binary_cross_entropy(out["risk"].clamp(1e-5,1-1e-5),squared,reduction="none")
    riskLoss=(bce*valid).sum()/valid.sum().clamp_min(1)
    loss=currentLoss+.65*futureLoss+.15*speedLoss+.14*nllLoss+.08*riskLoss
    return loss,torch.stack((currentLoss.detach(),futureLoss.detach(),speedLoss.detach(),nllLoss.detach(),riskLoss.detach()))

def delta_step(mem, u, dt, carry):
    """The time axis of DeltaMemory.forward, one incoming observation at a time."""
    b, _, d = u.shape
    q, k, v = mem.qkv(u).view(b, 3, mem.n, 8).unbind(1)
    q = F.normalize(q, dim=-1).unsqueeze(-2)
    k = F.normalize(k, dim=-1).unsqueeze(-2)
    decay, beta = mem.gates(u[:, 0]).chunk(2, -1)
    state = carry.get("delta")
    if state is None:
        state = u.new_zeros(b, mem.n, 8, 8)
    state = state * torch.exp(-F.softplus(decay) * dt * 10)[..., None, None]
    state = state + k.transpose(-1, -2) @ ((v.unsqueeze(-2) - k @ state) * beta.sigmoid()[..., None, None])
    carry["delta"] = state
    return mem.out((q @ state).reshape(b, 1, d))
