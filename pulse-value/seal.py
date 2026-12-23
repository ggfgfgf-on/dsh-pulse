from value import *
def main():
    assert not Path("sealed.json").exists()
    config=read("chosen.json");log=read("validation.json")["details"];valid=load("validation");tests=[]
    for k,choice in config["settings"].items():
        validChoices=[]
        for threshold in P["thresholds"]:
            rows=[r for r in log if r["method"]==k and r["guard"]==threshold];assert len(rows)==3
            if sum(x["linked"] for x in rows)<=15:validChoices.append((sum(x["cost"] for x in rows),sum(x["rate"] for x in rows),-threshold))
        assert -min(validChoices)[-1]==choice["guard"]
    for seed in P["seeds"]:
        frozen=nets(seed);learners=load_nets(seed);base=policy(clean(valid),frozen)
        for k in METHODS:
            subset=clean(valid);r=policy(subset,frozen,k,learners,0)
            perturbed={n:x.copy() for n,x in subset.items()}
            for value in perturbed.values():value[:,32:]=0;value[1:]=0
            v=policy(perturbed,frozen,k,learners,0);earlier=r["path"][0,:-1]<32
            assert np.array_equal(r["path"][0,1:][earlier],v["path"][0,1:][earlier])
            assert np.all((np.diff(r["path"])!=r["base"]).sum(1)<=1)
            gate=config["settings"][k]["guard"];q=policy(subset,frozen,k,learners,gate)
            stats=assess(valid,q)[0];saved=next(e for e in log if e["seed"]==seed and e["method"]==k and e["guard"]==gate)
            assert abs(stats["all"]["cost"]-saved["cost"])<.00001
            tests.append(dict(seed=seed,method=k,zeroGuardCount=int((r["first"]>=0).sum())))
    files="plan.json lineage.json sources.json prepare.py collector.py server.py TimingForm.cs observations.py model.py dual.py gate.py value.py learn.py select_margin.py seal.py grade.py audit.py chosen.json validation.json".split()
    for folder in ["data","weights","fit"]:files.extend(f.as_posix() for f in Path(folder).rglob("*") if f.is_file())
    assert sum(x.endswith(".pt") for x in files)==27
    dump("sealed.json",dict(hashes={f:sha(f) for f in files},checks=tests,supplement="For the uncertain policy, guard 0 is diagnostic only. No replacement of validation choice."))
    print("pretest checks",len(tests),"files",len(files))
if __name__=="__main__":main()
