"""Pulse Value. Frozen experts; at most one intervention, then a Dual2 continuation."""
from gate import *
import time
torch.set_num_threads(2)
METHODS=("residual","critic","uncertain")
class ValueNet(nn.Module):
    def __init__(self):
        super().__init__();self.rnn=nn.GRU(26,24,batch_first=True);self.out=nn.Linear(24,2)
    def forward(self,x):
        # Estimated milliseconds saved vs unmodified continuation.
        return self.out(self.rnn(x)[0])*100

def clean(obs):return {k:obs[k] for k in ("token","audio","visual","work")}
def alternatives(answers,t,j):
    ok=legal(t,j);low=np.where(ok,G[None,:],99).min(1);high=np.where(ok,G[None,:],-1).max(1)
    base=answers[:,0];return np.stack([np.maximum(base-1,low),np.minimum(base+1,high),answers[:,1],answers[:,2]],axis=1)
def model_inputs(x,adv,ans,candidates):
    return np.column_stack([adv,x[:,3],x[:,5],x[:,38],x[:,39],ans[:,0]/8,ans[:,1]/8,
                            (candidates-ans[:,:1])/6]).astype(np.float32)

def choose(learners,features,candidates,base,method,margin):
    if method=="residual":est=learners[0](features)[:,-1].numpy()
    else:
        stack=torch.stack([m(features)[:,-1] for m in learners[1:]],0)
        est=stack.mean(0)
        if method=="uncertain":est=est-P["confidence"]*stack.std(0)
        est=est.numpy()
    options=candidates[:,:2] if method=="residual" else candidates[:,2:]
    est=np.where(options!=base[:,None],est,-np.inf);best=est.argmax(1);gain=est.max(1)
    selected=options[np.arange(len(base)),best]
    return np.where((gain>margin)&(margin<1000),selected,base),gain

@torch.inference_mode()
def policy(obs,models,method="dual",learners=None,margin=0):
    # Do not accept outcome, timing labels, lane, condition, or future windows as sensor arguments.
    assert set(obs)=={"token","audio","visual","work"}
    n=len(obs["work"]);idx=np.arange(n);t=np.zeros(n,int);prev=t;path=[t];motion=np.zeros(n);seen=np.full(n,1000)
    history=np.zeros((n,L,44),np.float32);features=np.zeros((n,L,26),np.float32)
    actions=[];proposals=[];first=np.full(n,-1,dtype=int);delta=np.zeros(n,dtype=int);expected=np.zeros(n)
    for j in range(L):
        x=inputs(obs,idx,t,prev,j,"dual");history[:,j]=x;ok=legal(t,j);remain=(63-t)/(L-j)
        motion=.65*motion+.35*x[:,36];desired=remain+1-3.5*motion-1.4*x[:,36]
        ew=G[np.argmin(np.where(ok,abs(G-desired[:,None]),1e7),axis=1)]
        seq=torch.from_numpy(history[:,:j+1].copy());im=seq.clone();im[:,:,:10]=0;im[:,:,26:34]=0
        base,vision=[G[np.argmin(np.where(ok,m(b)[0][:,-1].numpy(),1e7),1)] for m,b in zip(models,(seq,im))]
        ans=np.stack([base,vision,ew],1);seen=np.where((seen==1000)&(x[:,0]>.05),t,seen)
        feat=sensors(x,ans,(t-seen)/16,motion,remain);cand=alternatives(ans,t,j)
        features[:,j]=model_inputs(x,feat,ans,cand);proposals.append(cand);actions.append(base)
        shift=base
        if method!="dual":
            alt,value=choose(learners,torch.from_numpy(features[:,:j+1].copy()),cand,base,method,margin)
            act=(first<0)&(alt!=base);first[act]=j;delta[act]=alt[act]-base[act];expected[act]=value[act]
            shift=np.where(act,alt,base)
        assert ok[idx,shift-2].all();prev=t;t=t+shift;path.append(t)
    result=np.stack(path,1);assert np.all(t==63) and result.shape==(n,13)
    return dict(path=result,x=features,base=np.stack(actions,1),cand=np.stack(proposals,1),first=first,delta=delta,expected=expected)

@torch.inference_mode()
def branch_targets(a,models,base):
    # On the trajectory of the unmodified controller, actually replay every legal substitution.
    # Four candidates per step, not a privileged future-policy oracle. Recompute later decisions.
    obs=clean(a);n=len(base["path"]);ids=np.arange(n);allD=evaluate_path(a,ids,base["path"])[0]
    gains=np.zeros((n,L,4),np.float32);switch=np.zeros((n,L,4),bool)
    for j in range(L):
        ix,k=np.where(base["cand"][:,j]!=base["base"][:,j,None])
        if not len(ix):continue
        path=base["path"][ix].copy();path[:,j+1]=path[:,j]+base["cand"][ix,j,k]
        hist=np.zeros((len(ix),L,44),np.float32)
        for q in range(L):
            t=path[:,q];hist[:,q]=inputs(obs,ix,t,path[:,max(0,q-1)],q,"dual")
            if q<=j:continue
            logits=models[0](torch.from_numpy(hist[:,:q+1].copy()))[0][:,-1].numpy()
            shift=G[np.argmin(np.where(legal(t,q),logits,1e7),1)]
            path[:,q+1]=t+shift
        assert np.all(path[:,-1]==63) and np.all((np.diff(path)>=2)&(np.diff(path)<=8))
        alt=evaluate_path(a,ix,path)[0];gains[ix,j,k]=allD[ix]-alt;switch[ix,j,k]=True
    return gains,switch

def load_nets(seed):
    path=Path("fit")/str(seed);result=[]
    for j in range(P["ensemble"]+1):
        m=ValueNet();m.load_state_dict(torch.load(path/f"net-{j}.pt",map_location="cpu",weights_only=True));result.append(m.eval())
    return result
def old(seed):
    m=Gate();m.load_state_dict(torch.load(f"weights/old-{seed}.pt",map_location="cpu",weights_only=True));return m.eval()
