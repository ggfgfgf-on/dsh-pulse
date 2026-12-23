"""Optimize the actual discrete sampling loss; uses only the training tapes."""
from pathlib import Path
import math,os,time,json,sys,hashlib,platform
import numpy as np
import torch
os.chdir(Path(__file__).resolve().parent)
cfg=json.loads(Path("plan.json").read_text(encoding="utf-8-sig"))
models=json.loads(Path("initial.json").read_text())
meta=json.loads(Path("data/meta.json").read_text())
dev="cuda" if torch.cuda.is_available() and "--cpu" not in sys.argv else "cpu"
torch.set_num_threads(2);torch.set_float32_matmul_precision("highest")
K=len(models);D=cfg["directions"];B=cfg["batchPerScenario"];N=cfg["split"]["train"][1]
raw=Path("data/train.f32").read_bytes();assert hashlib.sha256(raw).hexdigest()==meta["hash"]
tapes=torch.from_numpy(np.frombuffer(raw,dtype="<f4").copy().reshape(-1,8)).to(dev)
totals=torch.tensor(meta["counts"],device=dev)
shapes={"core":(11,8),"bias":(1,8),"tau_logit":(1,8),"head":(11,1),"offset":(1,1),"gate":(11,8),"gatebias":(1,8)}
def pack(p):
    return np.concatenate([np.asarray(p.get(k,np.zeros(s)),dtype=np.float32).ravel() for k,s in shapes.items()])
def unpack(x,p):
    fields={"mode":p["mode"],"seed":p["seed"]};pos=0
    for k,s in shapes.items():
        size=math.prod(s)
        if k in p:fields[k]=x[pos:pos+size].reshape(s).tolist()
        pos+=size
    return fields
origin=torch.tensor(np.stack([pack(p) for p in models]),device=dev)
assert origin.shape==(6,212) and cfg["methods"]==["constant","liquid"]
S=K*D*2;T=B*3;H=8
dynamic=torch.tensor([p["mode"]=="liquid" for p in models],device=dev).repeat_interleave(2*D).reshape(S,1,1)
which=(torch.arange(3,device=dev)[:,None]*N+torch.arange(B,device=dev)[None,:]).flatten()
params=origin.repeat_interleave(2*D,dim=0)
def roll():
    # Each perturbation controls its own observations, sharing only the source tape.
    core=params[:,:88].reshape(S,11,8); bias=params[:,88:96].view(S,1,8)
    inv=1/(25+1775*params[:,96:104].view(S,1,8).sigmoid())
    head=params[:,104:115].view(S,1,11); offset=params[:,115:116]
    gate=params[:,116:204].reshape(S,11,8); gb=params[:,204:212].view(S,1,8)
    W=torch.cat((core,gate),dim=-1); shift=torch.cat((bias,gb),dim=-1)
    h=torch.zeros(S,T,H,device=dev);zero=torch.zeros(S,T,device=dev);iz=zero.long()
    tick=iz; credit=iz+240;debt=zero;lastMs=zero-1000;lastPhase=zero;lastContent=zero;lastEvent=zero-1
    interval=iz+125; count=iz;gain=iz;missSaved=iz;whichFrame=which[None,:]*950
    expected=totals.index_select(0,which).view(1,3,B).sum(-1)
    # 950*16ms, 3 initial tokens plus floor(949*16/80) => at most 192 attempts.
    for j in range(192):
        frame=tapes.index_select(0,(whichFrame+tick.clamp(max=949)).reshape(-1)).view(S,T,8)
        phase,content,pending,work,lost,event,start,until=frame.unbind(-1)
        active=tick<950;ok=active & (lost==0); count=count+active.long()
        now=tick*16+work.long();gap=now-lastMs;rst=gap>500
        dt=torch.where(rst,80.,gap).clamp(1,500)
        mv=(.32*(content!=lastContent).float()+.105*torch.abs(phase-lastPhase))*8
        mv=torch.where(lastMs<0,0.,mv).clamp(0,1)
        u=torch.stack((mv,pending,(work/50).clamp(max=1)),dim=-1)
        h0=torch.where(rst[...,None],0.,h)
        z,g=(torch.bmm(torch.cat((u,h0),dim=2),W)+shift).chunk(2,-1)
        rate=torch.where(dynamic,1+3*g.sigmoid(),2.5)*inv
        h1=h0-torch.expm1(-dt.unsqueeze(-1)*rate)*(torch.tanh(z)-h0)
        h=torch.where(ok.unsqueeze(-1),h1,h)
        score=((torch.cat((u,h1),dim=-1)*head).sum(-1)+offset).sigmoid()
        debt=torch.where(ok,(torch.where(rst,0.,debt)+80-dt).clamp(-240,240),debt)
        period=torch.maximum(80+76*(.32-score)+.20*debt, (2*work).clamp(32,160)).clamp(max=160)
        interval=torch.where(ok,(period+.5).floor().long(),interval)
        # Scoring channel: neither the event table nor future frames feed the policy.
        first=ok & (content==1) & (event!=lastEvent);correct=first & (now<until)
        gain=gain+torch.where(correct,300-now+start.long(),0);missSaved=missSaved+correct.long()
        lastEvent=torch.where(first,event,lastEvent)
        lastPhase=torch.where(ok,phase,lastPhase);lastContent=torch.where(ok,content,lastContent);lastMs=torch.where(ok,now.float(),lastMs)
        credit=credit-80
        wait=torch.maximum(torch.maximum(interval,work.long()+1),80-credit)
        jump=torch.div(wait+15,16,rounding_mode="floor");tick=tick+jump;credit=(credit+16*jump).clamp(max=240)
    def group(x):return x.view(S,3,B).sum(-1)
    return 300.-group(gain)/expected, group(count), expected-group(missSaved)
def write(name,value):
    f=Path(name); t=f.with_suffix(".part");t.write_text(json.dumps(value,allow_nan=False),encoding="utf-8");t.replace(f)
def main():
    t0=time.perf_counter(); smoke="--smoke" in sys.argv
    graph=None
    if dev=="cuda" and "--eager" not in sys.argv:
        stream=torch.cuda.Stream(); stream.wait_stream(torch.cuda.current_stream())
        with torch.cuda.stream(stream): roll()
        torch.cuda.current_stream().wait_stream(stream);torch.cuda.synchronize()
        graph=torch.cuda.CUDAGraph()
        with torch.cuda.graph(graph):metrics=roll()
    def batch():
        if graph is not None:graph.replay();return metrics
        return roll()
    costs,counts,misses=batch(); idx=torch.arange(K)*D*2
    ref=lambda field:np.array([[o[field] for o in scenario] for scenario in meta["smoke"]]).T
    parity={f:float(np.abs(a.cpu().numpy()[idx]-ref(f)).max()) for f,a in [("loss",costs),("captures",counts),("missed",misses)]}
    print("Rollout vs reference JS, maximum abs diff:",parity,flush=True)
    assert parity["loss"]<.1 and parity["missed"]==0 and parity["captures"]<=2,parity
    dest=Path("run");steps=3 if smoke else cfg["steps"]
    if not smoke:dest.mkdir(exist_ok=False)
    environment=dict(device=dev,hardware=torch.cuda.get_device_name(0) if dev=="cuda" else platform.processor(),torch=torch.__version__,numpy=np.__version__,graph=bool(graph),parity=parity)
    theta=origin.clone();first=torch.zeros_like(theta);second=first.clone()
    generator=torch.Generator().manual_seed(831921);noise=torch.Generator(device=dev).manual_seed(45277)
    mask=torch.ones_like(theta);mask[:3,116:]=0
    lower=origin-1.75;upper=origin+1.75;history=[]
    def save(step):
        arr=theta.cpu().numpy();return {"step":step,"models":[unpack(x,p) for x,p in zip(arr,models)]}
    if not smoke:write(dest/"environment.json",environment);write(dest/"step-000.json",save(0))
    for step in range(1,steps+1):
        # A random permutation per family of tapes per 32-step block, same for all policies.
        if (step-1)%(N//B)==0:blocks=torch.stack([torch.randperm(N,generator=generator)+k*N for k in range(3)]).view(3,N//B,B)
        which.copy_(blocks[:,(step-1)%(N//B),:].reshape(-1))
        t=(step-1)/(cfg["steps"]-1);sched=lambda name:cfg[name][1]+.5*(cfg[name][0]-cfg[name][1])*(1+math.cos(math.pi*t))
        sigma=sched("sigma");lr=sched("lr")
        directions=torch.randn(3,D,212,generator=noise,device=dev).repeat(2,1,1)*mask.unsqueeze(1)
        perturb=sigma*torch.cat((directions,-directions),1)
        params.copy_((theta[:,None]+perturb).view(S,-1))
        value=batch()[0].mean(-1).view(K,2,D)
        delta=value[:,0]-value[:,1];scale=delta.square().mean(-1,keepdim=True).sqrt().clamp(min=.0001)
        grad=((delta/scale).unsqueeze(-1)*directions).mean(1)
        first.mul_(.9).add_(grad,alpha=.1);second.mul_(.999).addcmul_(grad,grad,value=.001)
        theta-=lr*(first/(1-.9**step))/(torch.sqrt(second/(1-.999**step))+1e-8)
        theta.clamp_(min=lower,max=upper)
        rec=dict(step=step,lr=lr,sigma=sigma,perturbedLoss=value.mean((1,2)).tolist(),gradNorm=grad.norm(dim=1).tolist())
        assert all(math.isfinite(v) for v in rec["perturbedLoss"]+rec["gradNorm"])
        history.append(rec)
        if step%cfg["saveEvery"]==0 or step==steps:
            if not smoke:write(dest/f"step-{step:03d}.json",save(step));write(dest/"curves.json",history)
            print("step",step,"of",steps,"perturbed training loss",[round(x,3) for x in rec["perturbedLoss"]],"seconds",round(time.perf_counter()-t0,2),flush=True)
    changed=(theta-origin).abs()>1e-7
    out=dict(steps=steps,models=K,seconds=round(time.perf_counter()-t0,3),changed=changed.sum(-1).tolist(),maxAbs=(theta-origin).abs().amax(-1).tolist(),
             sampledEpisodes=steps*S*T,peakAllocatedMiB=round(torch.cuda.max_memory_allocated()/1024**2,1) if dev=="cuda" else None)
    print(out,flush=True)
    if not smoke:write(dest/"complete.json",out)
if __name__=="__main__":main()
