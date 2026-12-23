"""Exploratory refinement before test. Slow predictive path + bounded fast scheduling residual."""
from policy import *
import torch.nn.functional as F
import time,math,sys
torch.set_num_threads(2)
M="hybrid64-predict"
DEV="cuda" if torch.cuda.is_available() else "cpu"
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

def rollout(model,env,device,rng):
    rows,a,tab,miss=env;idx=np.arange(len(rows));n=len(idx);t=np.zeros(n,dtype=int);prev=t.copy()
    stack=np.zeros((n,L,44),np.float32);costs=[];sel=[];legalActions=[];target=[]
    with torch.no_grad():
        for j in range(L):
            stack[:,j]=feature(a,idx,t,prev,j);ok=legal(t,L-j)
            q=model(torch.from_numpy(stack[:,:j+1].copy()).to(device))[0][:,-1].cpu().numpy()
            choice=np.argmax(np.where(ok,-q+rng.gumbel(size=q.shape),-1e7),1)
            sel.append(choice);costs.append(tab[idx,t,choice]);legalActions.append(ok)
            target.append((t+7).copy());prev=t;t=prev+G[choice]
    assert (t==63).all()
    rev=np.stack(costs,1)[:,::-1].cumsum(axis=1)[:,::-1].copy()
    later=np.stack(target,1);to=later.clip(max=63);inv=np.stack([r["invalid"] for r in rows])
    future=a["visual"][idx[:,None],to];stale=inv[idx[:,None,None],(later[...,None]-np.arange(7)).clip(max=63)].max(-1)
    return [torch.as_tensor(z,device=device) for z in (stack,np.stack(sel,1),np.stack(legalActions,1),rev,future,stale,(later<64))]

def learn(seed,train,valctx,period,smoke=False):
    torch.manual_seed(seed);rng=np.random.default_rng(6111+seed)
    src=Path("runs")/(M+"-"+str(seed));best=json.loads((src/"history.json").read_text())["meta"]["best"]
    m=Hier(period).to(DEV);m.load_state_dict(torch.load(src/f"epoch-{best:02d}.pt",map_location=DEV,weights_only=True))
    torch.nn.init.zeros_(m.value.weight);torch.nn.init.zeros_(m.value.bias)
    save=Path("refine")/(str(period)+"-"+str(seed))
    if not smoke:save.mkdir(parents=True,exist_ok=False)
    rates=[dict(params=[p for k,p in m.named_parameters() if k.startswith(("fast.","value.","cross."))],lr=.003),dict(params=[p for k,p in m.named_parameters() if not k.startswith(("fast.","value.","cross."))],lr=.00022)]
    opt=torch.optim.AdamW(rates,weight_decay=.0003,fused=DEV=="cuda")
    history=[];epochs=2 if smoke else 24;start=time.perf_counter()
    for e in range(epochs+1):
        stats=[]
        if e:
            m.train();order=rng.permutation(len(train))
            for ids in np.split(order,6):
                # Four independent paths for each tape. Cost-to-go minus the leave-one-out baseline.
                batch=[train[i] for i in ids];r=genroll(batch*4)
                x,g,ok,cost,y,inv,mask=rollout(m,r,DEV,rng)
                v,p,s=m(x);lp=(-v).masked_fill(~ok,-1e7).log_softmax(-1)
                c=cost.view(4,len(batch),L);adv=(4/3)*(c-c.mean(0));adv=adv.reshape(-1,L)/100
                # Minimize positive cost: E[(cost-baseline)*grad log pi].
                policy=(adv.detach()*lp.gather(2,g.unsqueeze(-1)).squeeze(-1)).mean()
                entropy=(lp.exp()*lp).sum(-1).mean()
                aux=(mask*(2.5*(p-y).square().mean(-1)+.07*F.binary_cross_entropy_with_logits(s,inv,reduction="none"))).sum()/mask.sum()
                loss=policy+.002*entropy+aux;opt.zero_grad(set_to_none=True);loss.backward()
                grad=torch.nn.utils.clip_grad_norm_(m.parameters(),1.0);opt.step()
                stats.append([cost[:,0].mean().item(),aux.item(),policy.item(),grad.item()])
        row={"epoch":e,"train":np.mean(stats,0).tolist() if e else None}
        if e in [0,6,12,18,24] or e==epochs:
            m.eval();row["replay"]=play(m,valctx,DEV,True)[0]
            if not smoke:
                f=save/f"epoch-{e:02d}.pt";torch.save(m.state_dict(),f);row["sha"]=digest(f)
            print("period",period,"seed",seed,"epoch",e,"val",round(row["replay"]["score"],3),"secs",round(time.perf_counter()-start,2),flush=True)
        history.append(row)
    choice=min([r for r in history if "replay" in r],key=lambda r:r["replay"]["score"])
    if not smoke:dump(save/"history.json",dict(seed=seed,init=best,selected=choice["epoch"],history=history))

if __name__=="__main__":
    assert not Path("locked.json").exists()
    smoke="--smoke" in sys.argv
    train=make("train");v=genroll(make("val"))
    for period in [1,2]:
        for seed in P["seeds"][:1 if smoke else 3]:learn(seed,train,v,period,smoke)
