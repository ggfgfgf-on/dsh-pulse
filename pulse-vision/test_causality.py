from train import *
torch.manual_seed(571)
rows=synth("validation")[:24];s=sensor_data(rows);results=[]
assert all(np.array_equal(rows[j]["phase"],rows[j//4*4]["phase"]) for j in range(len(rows)))
for name in P["architectures"]:
    m=Vision(name).eval();path=route(s,m);pert={k:v.copy() for k,v in s.items()}
    for x in pert.values():x[:,28:]=0
    y=route(pert,m);common=path[:,:-1]<28;assert np.array_equal(y[:,1:][common],path[:,1:][common])
    z=torch.from_numpy(s["rgb"][:8,:12]);timing=torch.ones(8,12,2)*.5
    cut=z.clone();cut[1:]=0;cut[:,6:]=0
    u=m(z,timing);v=m(cut,timing);err=max(float((p[0,:6]-q[0,:6]).detach().abs().max()) for p,q in zip(u,v) if p is not None)
    assert err<1e-5
    data=training_arrays(rows);ts=training_indices(len(rows),55);ids=torch.arange(16,device=dev)
    m.to(dev);loss,parts=objective(m,*batch(data,ids,ts));loss.backward()
    assert torch.isfinite(loss) and all(w.grad is not None and torch.isfinite(w.grad).all() for w in m.parameters())
    # Reverse both supervised targets without changing RGB or causal timestamps.
    altered=[dict(r,phase=1-r["phase"],events=[]) for r in rows];other=training_arrays(altered);other=(*other[:3],1-other[3])
    aa=batch(data,ids,ts);bb=batch(other,ids,ts)
    assert torch.equal(aa[0],bb[0]) and torch.equal(aa[1],bb[1]) and not torch.equal(aa[2],bb[2]) and not torch.equal(aa[3],bb[3])
    results.append(dict(model=name,prefix_batch_error=err,loss=loss.item()))
dump("causal.json",{"pass":True,"checks":results});print(results)
