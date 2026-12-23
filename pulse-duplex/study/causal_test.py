from policy import *
from pathlib import Path
def check():
    x=torch.tensor(np.load("data/train.npy")[:16]);x0=x[...,:44]
    torch.manual_seed(691);torch.set_num_threads(2)
    diff=[]
    for key in P["experiments"]:
        m=Duplex(key).eval();y=m(x0);xx=x0.clone();xx[:,6:]=torch.randn_like(xx[:,6:]);yy=m(xx)
        a=max(float((v[:,:6]-w[:,:6]).abs().max().detach()) for v,w in zip(y,yy));assert a<1e-5,(key,a)
        xx=x0.clone();xx[1:]=torch.randn_like(xx[1:]);yy=m(xx)
        b=max(float((v[0]-w[0]).abs().max().detach()) for v,w in zip(y,yy));assert b<1e-5,(key,b)
        for seg in {"noaudio":[(26,34)],"notoken":[(0,10)],"visual":[(0,10),(26,34)]}.get(m.ab,[]):
            xx=x0.clone();xx[...,slice(*seg)]=1;yy=m(xx);assert all(torch.equal(i,j) for i,j in zip(y,yy))
        loss,parts=losses(y,x,m.ab);loss.backward()
        partsGrad={p:float(sum(v.grad.abs().sum() for v in z.parameters() if v.grad is not None)) for p,z in [("delay",m.value),("vision",m.future),("stale",m.risk)]}
        assert (partsGrad["delay"]>0)==(m.ab!="predict") and (partsGrad["vision"]>0)==(m.ab!="delay")
        assert all(torch.isfinite(t.grad).all() for t in m.parameters() if t.grad is not None)
        diff.append(dict(key=key,batch=b,future=a,params=sum(t.numel() for t in m.parameters()),grad=partsGrad))
    dump("causality.json",diff)
    # Future events must alter labels only; no observation or previous-action history may consult them.
    rows=make("val")[:32];raw=pack(rows);cp={k:v.copy() for k,v in raw.items()}
    for a in cp.values():a[:,21:]=0
    for j in (0,3,20):
        f=lambda a:feature(contexts(a),np.arange(len(rows)),np.full(len(rows),j),np.zeros(len(rows),int),1)
        assert np.array_equal(f(raw),f(cp))
    for r in rows:r["events"]=[(4,7),(39,44)]
    assert np.array_equal(pack(rows)["visual"],raw["visual"])
    a,miss=oracle(rows);assert len(a)==12 and miss.shape==(32,64,7); assert all(np.isfinite(v).all() for v in a)
    for m in ["fixed","ewma",Duplex("hybrid64").eval(),Duplex("hybrid64-predict").eval()]:play(m,genroll(rows),details=True)
    print("PASS",len(diff),"max future",max(v["future"] for v in diff),"max batch",max(v["batch"] for v in diff))
    print([(v["key"],v["params"]) for v in diff])
if __name__=="__main__":check()
