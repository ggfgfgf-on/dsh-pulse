"""Full sequence BPTT. No test set is read by this process."""
import os, sys, hashlib, json, time, math, platform
from pathlib import Path
import numpy as np
os.environ.setdefault("CUBLAS_WORKSPACE_CONFIG", ":4096:8")
import torch
from torch import nn

ROOT=Path(__file__).resolve().parent
os.chdir(ROOT)
cfg=json.loads(Path("plan.json").read_text(encoding="utf-8-sig"))
stats=json.loads(Path("data/stats.json").read_text())
seeds=cfg["seeds"]; S=len(seeds); K=2*S; H=cfg["hidden"]
assert cfg["models"]==["constant","liquid"] and H==8
torch.set_num_threads(1)
torch.set_float32_matmul_precision("highest")
torch.use_deterministic_algorithms(True)
device="cuda" if torch.cuda.is_available() and "--cpu" not in sys.argv else "cpu"
def load(split):
    buf=Path("data",split+".bin").read_bytes()
    assert hashlib.sha256(buf).hexdigest()==stats[split]["sha256"]
    x=torch.from_numpy(np.frombuffer(buf,dtype="<f4").copy().reshape(stats[split]["shape"]))
    assert int(x[:,:,6].sum())==stats[split]["observations"] and torch.isfinite(x).all()
    return x.to(device)
def dump(path,value):
    p=Path(path); tmp=p.with_suffix(".tmp"); tmp.write_text(json.dumps(value,ensure_ascii=False,allow_nan=False),encoding="utf-8");tmp.replace(p)

class Paired(nn.Module):
    # Independent models share only the input batches and deterministic order.
    def __init__(self):
        super().__init__()
        def start(seed):
            g=torch.Generator().manual_seed(seed)
            r=lambda *shape:torch.randn(*shape,generator=g)
            tau=torch.tensor([55.,85,120,175,250,370,540,800])
            return dict(core=.24*r(11,8),bias=.08*r(1,8),
                        tau_logit=torch.logit((tau-25)/1775)+.08*r(1,8),
                        head=.18*r(11,1),offset=torch.tensor([[-.68]]),
                        gate=.26*r(11,8),gatebias=.08*r(1,8))
        init=[start(i) for i in seeds]
        for key in init[0]:
            v=torch.stack([s[key] for s in init])
            if not key.startswith("gate"):v=v.repeat(2,1,1)
            self.register_parameter(key,nn.Parameter(v))
    def forward(self,rows,trace=False):
        x=rows[:,:,:3].contiguous().unsqueeze(0).expand(K,-1,-1,-1)
        h=rows.new_zeros((K,rows.shape[0],H))
        resets=(1-rows[:,:,4:5]).transpose(0,1).contiguous().unbind(0)
        time_steps=rows[:,:,3:4].transpose(0,1).contiguous().unbind(0)
        inv_tau=(25+1775*self.tau_logit.sigmoid()).reciprocal()
        states=[]
        for obs,keep,dt in zip(x.unbind(2),resets,time_steps):
            h=h*keep
            xh=torch.cat((obs,h),-1)
            z=torch.tanh(torch.bmm(xh,self.core)+self.bias)
            gates=torch.sigmoid(torch.bmm(xh[S:],self.gate)+self.gatebias)
            rate=torch.cat((2.5*inv_tau[:S].expand(-1,rows.shape[0],-1),(1+3*gates)*inv_tau[S:]),0)
            h=h+(-torch.expm1(-dt*rate))*(z-h)
            states.append(h)
        state=torch.stack(states,2)
        scores=torch.bmm(torch.cat((x,state),-1).flatten(1,2),self.head)+self.offset
        scores=scores.sigmoid().reshape(K,rows.shape[0],rows.shape[1])
        if trace:return scores,state
        mask=rows[:,:,6]
        return (((scores-rows[:,:,5]).square())*mask).sum((1,2))/mask.sum()
    def serialize(self,k):
        out={"mode":cfg["models"][k//S],"seed":seeds[k%S]}
        for name,param in self.named_parameters():
            if k<S and name.startswith("gate"):continue
            out[name]=param.detach().cpu()[k%len(param)].tolist()
        return out

def updated(model,original):
    result=[]
    for i in range(K):
        groups={}
        for name,p in model.named_parameters():
            if i<S and name.startswith("gate"):continue
            idx=i%len(p);d=(p.detach()[idx]-original[name][idx]).abs()
            groups[name]=dict(parameters=d.numel(),moved=int((d>1e-7).sum()),maxAbs=float(d.max()))
        result.append(groups)
    return result

def main():
    dry="--smoke" in sys.argv
    train,val=load("train"),load("val")
    model=Paired().to(device); orig={n:p.detach().clone() for n,p in model.named_parameters()}
    B=cfg["batch"]; epochs=cfg["epochs"]; batches=len(train)//B
    assert len(train)%B==0 and len(val)%B==0
    opt=torch.optim.AdamW(model.parameters(),lr=cfg["lr"],weight_decay=cfg["wd"],foreach=False)
    gen=torch.Generator().manual_seed(971113)
    static=train[:B].clone()
    def fwd_bwd():
        model.zero_grad(set_to_none=True);loss=model(static);loss.sum().backward();return loss
    # Capture a full differentiable sequence, not an unrolled one-frame optimizer.
    graph=None
    if device=="cuda" and "--eager" not in sys.argv:
        stream=torch.cuda.Stream();stream.wait_stream(torch.cuda.current_stream())
        with torch.cuda.stream(stream):
            for _ in range(2):fwd_bwd()
        torch.cuda.current_stream().wait_stream(stream);torch.cuda.synchronize()
        graph=torch.cuda.CUDAGraph()
        with torch.cuda.graph(graph):loss=fwd_bwd()
    def epoch(e):
        lr=cfg["lrMin"]+(cfg["lr"]-cfg["lrMin"])*.5*(1+math.cos(math.pi*(e-1)/(epochs-1)))
        opt.param_groups[0]["lr"]=lr
        total=static.new_zeros((K,));gsq=static.new_zeros((K,))
        for ids in torch.randperm(len(train),generator=gen).split(B):
            static.copy_(train.index_select(0,ids.to(device)))
            if graph is None:out=fwd_bwd()
            else:graph.replay();out=loss
            with torch.no_grad():
                norms=static.new_zeros((K,))
                for p in model.parameters():norms[K-len(p):]+=p.grad.square().sum((1,2))
                scale=(cfg["clip"]/(norms.sqrt()+1e-8)).clamp(max=1)
                for p in model.parameters():p.grad.mul_(scale[K-len(p):,None,None])
                total+=out.detach();gsq+=norms
            opt.step()
        with torch.no_grad():
            devLoss=torch.stack([model(x)*x[:,:,6].sum() for x in val.split(B)]).sum(0)/val[:,:,6].sum()
        assert torch.isfinite(total+gsq+devLoss).all() and (gsq>0).all()
        return dict(epoch=e,lr=lr,trainMse=(total/batches).tolist(),valMse=devLoss.tolist(),rmsGrad=(gsq/batches).sqrt().tolist())
    environment=dict(device=device,torch=torch.__version__,cuda=torch.version.cuda,hardware=torch.cuda.get_device_name() if device=="cuda" else platform.processor(),
                     graph=graph is not None,shape=list(train.shape),order=[m+"-"+str(s) for m in cfg["models"] for s in seeds])
    print(json.dumps(environment),flush=True); started=time.perf_counter()
    if dry:
        rec=epoch(1);print(json.dumps(rec),flush=True);print(json.dumps(updated(model,orig)[-1]),flush=True);return
    dest=Path("fit");dest.mkdir(exist_ok=False);dump(dest/"environment.json",environment)
    with (dest/"epochs.jsonl").open("x",encoding="utf-8") as f:
        for e in range(1,epochs+1):
            report=epoch(e);report["elapsed"]=round(time.perf_counter()-started,3)
            f.write(json.dumps(report,allow_nan=False)+"\n");f.flush()
            if e%cfg["checkpointEvery"]==0:
                dump(dest/f"epoch-{e:02d}.json",dict(epoch=e,models=[model.serialize(k) for k in range(K)]))
                print(e,"/",epochs,"elapsed",report["elapsed"],"val",[round(z,6) for z in report["valMse"]],flush=True)
    change=updated(model,orig)
    assert all(a["moved"]>0 for g in change for a in g.values())
    dump(dest/"updated.json",change)
    dump(dest/"complete.json",dict(epochs=epochs,steps=batches*epochs,models=K,trainSeq=len(train),valSeq=len(val),elapsed=report["elapsed"]))
if __name__=="__main__":main()
