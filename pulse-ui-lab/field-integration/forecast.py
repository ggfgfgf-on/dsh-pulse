"""Roll out four 64 ms transitions from a fixed observed prefix; no future observation at inference."""
import copy,hashlib,json,os,sys
from pathlib import Path
import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

base=Path(__file__).resolve().parent;world=base.parents[1]/"pulse-world"
os.chdir(world);sys.path.insert(0,str(world))
from world import load_net
torch.set_num_threads(3);torch.use_deterministic_algorithms(True)
lock=json.loads(Path("lock.json").read_bytes())
digest=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
for file in ("world.py","world_model.py","world_data.py","sample_world.py"):assert digest(file)==lock["hashes"][file]

def batch(part):
    with np.load("cache/"+part+"-17.npz",allow_pickle=False) as data:
        n=len(data["z"]);row=np.repeat(np.arange(n),5)[:,None];end=np.tile([16,24,32,40,44],n)[:,None]
        prefix=end+np.arange(-16,1,4);target=end+np.arange(4,17,4)
        assert np.all(prefix[:,-1]<target[:,0]) and np.all(target<64)
        z=data["z"][row,prefix];age=data["age"][row,prefix];contrast=data["contrast"][row,prefix]
        clock=np.stack([np.full_like(age,.4),age.clip(0,32)/32,age>=0,contrast],-1);clock[:,0,0]=.5
        truth=data["phase"][row,target];valid=(data["age"][row,target]>=0)&(age[:,-1:]>=0)
        group=data["group"][row];mask=data["mask"][row,end][:,0]
        train=part=="train"
        labels=[truth,valid,mask]
        if train:labels.extend([data["clean"][row,target],data["tiles"][group,target]])
    return tuple(torch.as_tensor(a,dtype=torch.float32) for a in [z,clock,*labels])

class Predictor(nn.Module):
    def __init__(self,mode):
        super().__init__();self.mode=mode
        self.encode=nn.Sequential(nn.Linear(48,48),nn.LayerNorm(48),nn.SiLU())
        self.clock=nn.Linear(4,48);self.fuse=nn.GRU(48,64,batch_first=True)
        self.evolve=nn.GRUCell(16,64);self.mu=nn.Linear(64,32);self.post=nn.Linear(112,32)
        self.phase=nn.Linear(80,2);self.aux=nn.Linear(80,48 if mode=="latent" else 32)
        self.target=copy.deepcopy(self.encode).requires_grad_(False)
    def forward(self,z,clock):
        _,s=self.fuse(self.encode(z)+self.clock(clock));h=s[-1]
        latent=self.mu(h)[:,:16];phases=[];pred=[];states=[]
        for j in range(4):
            h=self.evolve(latent,h);prior=self.mu(h);latent=prior[:,:16]
            if self.training and self.mode=="stochastic":
                latent=latent+torch.randn_like(latent)*(.03+.2*prior[:,16:].sigmoid())
            x=torch.cat([h,latent],-1);states.append(h)
            phases.append(F.normalize(self.phase(x),dim=1));pred.append(self.aux(x))
        return torch.stack(phases,1),torch.stack(pred,1),torch.stack(states,1)
    def objective(self,z,clock,y,valid,masked,clean,tiles):
        vec,pred,h=self(z,clock);angle=y*2*torch.pi
        phase=1-(vec*torch.stack([angle.cos(),angle.sin()],-1)).sum(-1)
        if self.mode=="latent":
            target=self.target(clean);phase=phase+.25*(1-F.cosine_similarity(pred,target,dim=-1))
        if self.mode=="tiles":phase=phase+.25*(pred.sigmoid()-tiles).square().mean(-1)
        if self.mode=="stochastic":
            # The auxiliary posterior is a training target only. Rollout always uses priors.
            mu,s=self.mu(h).chunk(2,-1);q,t=self.post(torch.cat([h,self.encode(clean)],-1)).chunk(2,-1)
            s=.03+.2*s.sigmoid();t=.03+.2*t.sigmoid()
            kl=(torch.log(s/t)+(t.square()+(q-mu).square())/(2*s.square())-.5).mean(-1)
            phase=phase+.03*kl+.15*(1-F.cosine_similarity(self.phase(torch.cat([h,q],-1)),torch.stack([angle.cos(),angle.sin()],-1),dim=-1))
        return (phase*valid).sum()/valid.sum().clamp_min(1)

def train(mode,trainset):
    torch.manual_seed(151360);net=Predictor(mode);optimizer=torch.optim.AdamW(net.parameters(),lr=.003)
    rng=torch.Generator().manual_seed(151360)
    for epoch in range(18):
        for rows in torch.randperm(len(trainset[0]),generator=rng).split(192):
            optimizer.zero_grad();loss=net.objective(*(t[rows] for t in trainset))
            assert torch.isfinite(loss);loss.backward();nn.utils.clip_grad_norm_(net.parameters(),1.);optimizer.step()
            with torch.no_grad():
                for dst,src in zip(net.target.parameters(),net.encode.parameters()):dst.lerp_(src,.025)
    return net.eval()

@torch.inference_mode()
def measure(net,part,original=False):
    z,c,y,ok,mask=part
    def forward(x,k):
        if original:return net(x,k)["vec"][:,-1,3:6]
        return net(x,k)[0][:,[0,1,3]]
    v=forward(z,c);assert torch.isfinite(v).all()
    assert torch.allclose(v[:1],forward(z[:1],c[:1]),atol=1e-5,rtol=1e-4)
    pred=(torch.atan2(v[...,1],v[...,0])/(2*torch.pi))%1;idx=[0,1,3]
    err=((pred-y[:,idx]+.5)%1-.5).abs();visible=ok[:,idx].bool()
    def stats(sel):
        return [dict(ms=64*(j+1),n=int(sel[:,k].sum()),mae=round(float(err[:,k][sel[:,k]].mean()),6)) for k,j in enumerate(idx)]
    return dict(all=stats(visible),occluded=stats(visible & mask[:,None].bool()))

if __name__=="__main__":
    modes=["plain","tiles","latent","stochastic"]
    fit="--train" in sys.argv;weights=base/"forecast.pt"
    if fit:
        assert not weights.exists();samples=batch("train");models={}
        for mode in modes:
            models[mode]=train(mode,samples);print("trained",mode,flush=True)
        with weights.open("xb") as f:torch.save({k:m.state_dict() for k,m in models.items()},f)
    else:
        frozen=torch.load(weights,weights_only=True,map_location="cpu");models={}
        for mode in modes:
            net=Predictor(mode);net.load_state_dict(frozen[mode]);models[mode]=net.eval()
    ref=lock["choices"]["resnet-gru"][0];assert ref["seed"]==17
    assert digest(ref["path"])==lock["hashes"][ref["path"]]
    models["gru09"]=load_net(ref["path"],"resnet-gru")
    result={"ids":["N17","N19"],"weights":digest(weights),"source":digest(__file__),"inputs":{}}
    for name in ("test","external"):
        data=batch(name);result["inputs"][name]=digest(f"cache/{name}-17.npz")
        result[name]={key:measure(net,data,key=="gru09") for key,net in models.items()}
        print(name,{k:[z["mae"] for z in d["all"]] for k,d in result[name].items()})
    out=base/"forecast-score.json"
    if out.exists():assert json.loads(out.read_bytes())==result
    else:
        with out.open("x") as f:json.dump(result,f,allow_nan=False,indent=2)
