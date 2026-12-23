from syncdata import *
torch.set_num_threads(1)
def check():
    train=load("train");ids=np.arange(30);rng=np.random.default_rng(71);probe=[]
    alt={**train,"at":-train["at"],"hit":~train["hit"],"loss":np.zeros_like(train["loss"]),"mode":np.zeros_like(train["mode"])}
    for name in P["experiments"]:
        m=build(name,17).eval();r=roll(train,ids,name,m);assert np.array_equal(r["route"],roll(alt,ids,name,m)["route"])
        x=torch.tensor(r["x"]);y=x.clone();y[:,6:]=torch.randn_like(x[:,6:]);y[1:]=torch.randn_like(x[1:])
        with torch.no_grad():err=max(float((u[0,:6]-v[0,:6]).abs().max()) for u,v in zip(m(x),m(y)))
        assert err<1e-5;probe.append([name,err])
        if name.endswith(("notoken","visual")):assert not np.any(r["x"][:,:,:10])
        if name.endswith(("noaudio","visual")):assert not np.any(r["x"][:,:,26:34])
        # Remove all subsequent samples from each input. The earlier prefix must remain unchanged.
        scrambled={k:(v.copy() if isinstance(v,np.ndarray) else v) for k,v in train.items()}
        for field in ["audio","visual","token","work"]:scrambled[field][:,26:]=0
        r2=roll(scrambled,ids,name,m);mask=r["route"][:,:-1]<26
        assert np.array_equal(r["route"][:,1:][mask],r2["route"][:,1:][mask])
    for b in streams("validation"):
        for i,record in enumerate(b["rows"]):
            a=tokens(record);copy={**record,"chunks":[c for c in record["chunks"] if c[0]<=512]};q=tokens(copy)
            assert np.array_equal(a[0][:33],q[0][:33])
            v=snapshots(b,i); assert np.all(v[0]>=0) and np.all(v[0]<=1)
    print("PASS label, branch, future, batch perturbation",probe)
if __name__=="__main__":check()
