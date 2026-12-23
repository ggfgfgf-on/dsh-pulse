from clock import *
def check():
    torch.manual_seed(933);torch.set_num_threads(1);x,y,b=load("train");m=Forecaster().eval()
    p=route(x,"residual",model=m);samples=p["x"]
    assert samples.shape==(288,12,32) and np.max(np.abs(p["delta"]))<=1
    alt={k:f.copy() for k,f in x.items()}
    for k in alt:alt[k][:,31:]=0
    q=route(alt,"residual",model=m);mask=p["path"][:,:-1]<31
    assert np.array_equal(q["path"][:,1:][mask],p["path"][:,1:][mask])
    assert np.array_equal(q["x"][mask],samples[mask])
    assert np.allclose(p["probs"][mask],q["probs"][mask],atol=1e-6)
    bad=torch.tensor(samples[:10]);copy=bad.clone();copy[:,7:]=torch.randn_like(copy[:,7:]);copy[1:]=0
    with torch.no_grad():assert all(torch.allclose(i[0,:7],j[0,:7],atol=1e-5) for i,j in zip(m(bad),m(copy)))
    for k in P["methods"]:
        out=route(x,k,model=m,baseNet=frozen(17));pt=out["path"]
        assert pt.shape==(288,13) and (np.diff(pt)>=2).all() and (np.diff(pt)<=8).all()
        if k=="once":assert (np.count_nonzero(out["delta"],axis=1)<=1).all()
        d,miss=measure(pt,flatten(y));span=np.array([ev["end"]-ev["at"] for evs in y for ev in evs]);assert ((d[~miss]>=0)&(d[~miss]<span[~miss])).all() and np.all(d[miss]==300)
    data=examples(x,y,333,2);loss,_=mse_loss(m,*[torch.as_tensor(u,dtype=torch.long if j==3 else torch.float32) for j,u in enumerate(data)])
    loss.backward();assert all(t.grad is not None and torch.isfinite(t.grad).all() and t.grad.abs().sum()>0 for t in m.parameters())
    print("PASS: causal prediction, temporal histories, paired budget, trainable heads",len(d))
if __name__=="__main__":check()
