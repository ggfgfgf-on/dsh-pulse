from validation import *
assert not Path("locked.json").exists(),"already sealed"
torch.set_num_threads(2)
val=genroll(make("val"));vmat=torch.tensor(np.load("data/val.npy"))
manifest=json.loads(Path("runs/environment.json").read_text());files=manifest["hashes"]
for path,hex0 in files.items():assert digest(path)==hex0,path
for f in ["refine.py","supplement.json","causal_test.py","validation.py","seal.py","grade.py","data/fixture.csv.gz","runs/status.json","runs/done.json"]:files[f]=digest(f)
for f in Path("voice").glob("*.wav"):files[f.as_posix()]=digest(f)
assert sum(p.endswith(".wav") for p in files)==48
seeds=P["seeds"];allnames=P["experiments"]+["dual1","dual2"];selected={};n=0;checked=0
for name in allnames:
    selected[name]=[]
    for seed in seeds:
        rl=name.startswith("dual");d=Path(f"refine/{name[-1]}-{seed}" if rl else f"runs/{name}-{seed}")
        raw=json.loads((d/"history.json").read_text());history=raw["history"];files[(d/"history.json").as_posix()]=digest(d/"history.json")
        assert [r["epoch"] for r in history]==list(range(0 if rl else 1,25))
        chk=[r for r in history if "replay" in r];assert len(chk)==(5 if rl else 4)
        for r in chk:
            p=d/("epoch-%02d.pt"%r["epoch"]);assert digest(p)==r["sha"]
            files[p.as_posix()]=r["sha"];checked+=1
        best=min(chk,key=lambda r:r["replay"]["score"]);e=best["epoch"];assert e==(raw["selected"] if rl else raw["meta"]["best"])
        path=(d/f"epoch-{e:02d}.pt").as_posix();m=restore(name,path)
        # Test causality and batch independence again after fitting.
        with torch.no_grad():
            a=vmat[:10,:,:44].clone();b=a.clone();b[:,6:]=torch.randn_like(b[:,6:]);b[1:]=torch.randn_like(b[1:])
            err=max((u[0,:6]-w[0,:6]).abs().max().item() for u,w in zip(m(a),m(b)));assert err<1e-5
            cpu=play(m,val,"cpu",True)[0]
        selected[name].append(dict(seed=seed,path=path,epoch=e,val=best["replay"]["score"],recheck=cpu["score"],err=err));n+=1
    print(name,round(np.mean([x["val"] for x in selected[name]]),4),flush=True)
def pick(ns):return min(ns,key=lambda k:np.mean([r["val"] for r in selected[k]]))
winners=dict(main=pick(P["experiments"]),backbone=pick([n+"64" for n in P["architectures"]]),extra=pick(["dual1","dual2"]))
assert n==57 and checked==234
dump("locked.json",dict(selected=selected,files=files,winners=winners,total=n,checkpoints=checked));print(winners)
