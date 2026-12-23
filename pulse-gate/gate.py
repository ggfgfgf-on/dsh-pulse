"""Frozen predictors plus a causal, recurrent gate controlling only observation times."""
from observations import *
from torch import nn
torch.set_num_threads(2)
class Gate(nn.Module):
    def __init__(self):
        super().__init__();self.gru=nn.GRU(16,16,batch_first=True);self.out=nn.Linear(16,4)
    def forward(self,x):
        h,_=self.gru(x);z=self.out(h);risk=z[...,0].sigmoid();w=z[...,1:].softmax(-1)
        # Low trust cannot increase the prior weight of the language predictor.
        discount=risk*w[...,0]
        probs=torch.stack((w[...,0]-discount,w[...,1]+.18*discount,w[...,2]+.82*discount),-1)
        return z[...,0],probs

def nets(seed):
    def model(name):
        f=f"weights/{name}-{seed}.pt";assert sha(f)==read("lineage.json")[name+"-"+str(seed)]["sha"]
        m=Hier(2);m.load_state_dict(torch.load(f,map_location="cpu",weights_only=True));return m.eval()
    return [model("dual2"),model("dual2-visual")]

def sensors(x,experts,age,ema,remain):
    return np.column_stack([x[:,0],x[:,1],x[:,2],x[:,4],x[:,26:34].mean(1),x[:,33],
        x[:,34],x[:,35],x[:,36],x[:,37],ema,age.clip(0,1),x[:,40],
        (experts[:,0]-experts[:,1])/6,(experts[:,0]-experts[:,2])/6,experts[:,2]/8]).astype(np.float32)

@torch.inference_mode()
def route(a,experts,mode,net=None):
    # Keep the score-only channel out of this function. Feed every expert the SAME chosen history.
    obs={k:a[k] for k in ["audio","visual","token","work"]}
    n=len(obs["token"]);idx=np.arange(n);t=np.zeros(n,int);prev=t;route=[t]
    history=np.zeros((n,L,44),np.float32);sensed=np.zeros((n,L,16),np.float32);seen=np.full(n,1000);motion=np.zeros(n);confirm=np.zeros(n,bool)
    choices=[];ws=[];risks=[]
    for j in range(L):
        ok=legal(t,j);remain=(63-t)/(L-j);x=inputs(obs,idx,t,prev,j,"dual");history[:,j]=x
        motion=.65*motion+.35*x[:,36];ema=remain+1-3.5*motion-1.4*x[:,36]
        def discretize(desired):return np.argmin(np.where(ok,abs(G-desired[:,None]),1e7),axis=1)
        seq=torch.from_numpy(history[:,:j+1].copy());im=seq.clone();im[:,:,:10]=0;im[:,:,26:34]=0
        predicted=[]
        for m,b in zip(experts,(seq,im)):
            q=m(b)[0][:,-1].numpy();predicted.append(np.argmin(np.where(ok,q,1e7),axis=1))
        answers=G[np.stack([*predicted,discretize(ema)],1)];choices.append(answers)
        seen=np.where((seen==1000)&(x[:,0]>.05),t,seen);age=(t-seen)/16
        # Hand-coded baseline waits for an observable change after seeing any text; no hidden flag.
        confirm|=(seen<=t)&(x[:,37]>.022)
        sensed[:,j]=sensors(x,answers,age,motion,remain)
        if mode=="gate":
            z,w=net(torch.from_numpy(sensed[:,:j+1].copy()));risk=z[:,-1].sigmoid().numpy();weight=w[:,-1].numpy()
        elif mode=="equal":weight=np.full((n,3),1/3);risk=np.zeros(n)
        else:
            selector=np.where(confirm,0,2) if mode=="rule" else np.full(n,{"dual":0,"vision":1,"ewma":2,"uniform":2}[mode])
            weight=np.eye(3)[selector];risk=np.zeros(n)
        desired=remain if mode=="uniform" else (answers*weight).sum(1)
        shift=G[discretize(desired)];prev=t;t=prev+shift;route.append(t);ws.append(weight);risks.append(risk)
    path=np.stack(route,1);assert np.all(path[:,-1]==63) and path.shape==(n,13)
    return dict(path=path,x=sensed,choices=np.stack(choices,1),weights=np.stack(ws,1),risk=np.stack(risks,1))

def assess(a,result):
    d,yes,first=evaluate_path(a,np.arange(len(a["mode"])),result["path"])
    def part(test):
        return dict(n=int(test.sum()),cost=float(d[test].mean()),miss=int((~yes&test).sum()),
            p50p95=pct(d[yes&test]) if (yes&test).any() else [None,None])
    sections={k:part(a["mode"]==j) for j,k in enumerate(P["modes"]) if (a["mode"]==j).any()}
    sections.update(all=part(np.ones(len(d),bool)),linked=part(a["mode"]<2),independent=part(a["mode"]>=2))
    return sections,d,~yes

def supervised(a,state):
    # Offline teacher: score the three proposed gaps with a best feasible suffix.
    # No oracle scores or event flags are used in route().
    n=len(a["mode"]);idx=np.arange(n);t=state["path"][:,:-1];choice=state["choices"]
    independent=(a["mode"]>=2).astype(np.float32);alive=~np.maximum.accumulate(a["hit"][idx[:,None],t],axis=1)
    # More than one costly gap may skip a signal. Compute exact first-hit value at all time indices.
    from_here=np.full((n,64),300.);from_here[:,-1]=a["loss"][:,-1];q=np.zeros((n,L,3))
    for j in reversed(range(L)):
        targets=t[:,j,None]+choice[:,j]
        q[:,j]=from_here[idx[:,None],targets]
        k=np.arange(64);valid=legal(k,j);future=from_here[:,(k[:,None]+G).clip(max=63)]
        best=np.min(np.where(valid[None],future,1e5),axis=2)
        from_here=np.where(a["hit"],a["loss"],best)
    assert np.isfinite(q).all() and q.max()<=300
    return state["x"],independent[:,None].repeat(L,1),alive.astype(np.float32),(q-q.min(2,keepdims=True)).astype(np.float32)/100

def objective(net,x,y,mask,q):
    z,weight=net(x)
    trust=F.binary_cross_entropy_with_logits(z,y,reduction="none",pos_weight=z.new_tensor(2.))
    regret=(q*weight).sum(-1)
    # Keep both experts available when the evidence is weak.
    entropy=(weight*weight.clamp_min(1e-6).log()).sum(-1)
    return (mask*(trust+1.7*regret+.025*entropy)).sum()/mask.sum().clamp_min(1)
