"""Recompute locked paths and event costs from saved raw/feature data."""
from score import *
def audit(split):
    report=rjson(f"output/{split}.json");z=np.load(f"output/{split}.npz",allow_pickle=True);checked=0;events=0
    # score.py stores paths/cost/miss arrays for every seed and policy. Rebuild event score with its source cases.
    if split=="test":
        data=[synthetic_cases(s) for s in P["seeds"]];cases0,_,ev0=data[0];events0=ev0
    else:
        data=[external_cases(s) for s in P["seeds"]];cases0,events0=data[0]
    for name in policies(rjson("lock.json")):
        for j,seed in enumerate(P["seeds"]):
            path=z[f"{name}_{j}_path"].astype(np.int64);cost,miss=event_score(path,events0);stored=z[f"{name}_{j}_cost"];bad=z[f"{name}_{j}_miss"]
            
            if not (np.allclose(cost,stored) and np.array_equal(miss,bad)):
                print("MISMATCH",split,name,j,len(cost),np.max(np.abs(cost-stored)),int((miss!=bad).sum()),flush=True);raise AssertionError()
            checked+=len(path);events+=len(cost)
    print("COUNT",split,checked,report["paths"],flush=True);assert checked==report["paths"]
    out=dict(split=split,checkedPaths=checked,checkedEvents=events,archiveHash=digest(f"output/{split}.npz"),reportArchive=report["archiveSha"]);return out
if __name__=="__main__":
    result={k:audit(k) for k in ["test","external"]};jsave("output/audit.json",result);print(result)
