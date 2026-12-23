"""Preregistered application loss, paired by entire window, never by frame."""
import sys,json
from pathlib import Path
import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parent))
from score import read,save,cfg,modes,chosen
groups=read("results");main=groups["first"]+groups["second"]+groups["drift"];by={(x["seed"],x["method"]):x for x in main}
seeds=sorted({r["seed"] for r in main});assert len(seeds)==9 and len(by)==len(main)==len(seeds)*len(modes)
fixed=list(cfg["anchors"]);indices=np.random.default_rng(36751).integers(0,len(seeds),(5000,len(seeds)))
for seed in seeds:
    shape=lambda x:([(t["token"],t["span"],t["dx"],t["dy"],t["prelude"]) for t in x["details"]],[(n["token"],n["mode"]) for n in x["negative"]])
    assert all(shape(by[seed,m])==shape(by[seed,modes[0]]) for m in modes)
def pieces(r):
    verified=[v for v in r["details"] if v["confirmed"]]
    assert all(v["timely"] and v["receive"]>=0 for v in verified)
    return [16-len(verified),r["unexpected"]+r["unknown"]+r["duplicate"],sum(min(v["receive"],cfg["capMs"]) for v in verified)/cfg["capMs"]]
def result(profile,w):
    weights=np.array([w["miss"],w["false"],w["latency"]]);arm=chosen["aliases"][profile]
    data={k:np.array([pieces(by[s,k]) for s in seeds])*weights*100/24 for k in modes}
    means={k:v.sum(1).mean() for k,v in data.items()};best=min(fixed,key=means.get)
    risks={}
    for k,v in data.items():
        score=v.sum(1);delta=data[arm].sum(1)-score;lo,hi=np.percentile(delta[indices].mean(1),[2.5,97.5])
        risks[k]=dict(total=round(float(means[k]),6),parts=v.mean(0).round(6).tolist(),first=round(float(score[:3].mean()),6),
            second=round(float(score[3:6].mean()),6),drift=round(float(score[6:].mean()),6),windows=score.round(6).tolist(),difference=round(float(delta.mean()),6),
            low=round(float(lo),6),high=round(float(hi),6),wins=int(sum(delta<0)),ties=int(sum(delta==0)))
    reference="legacy" if profile=="speed" else "careful"
    changed=sum(bool(r["context"]["selected"]) for r in main if r["method"]==arm)
    sameInput=read("shadow")["summary"][profile]
    passes=bool(changed and all(risks[arm][g]<risks[reference][g] for g in ("first","second","drift")) and risks[reference]["high"]<0 and sameInput["guarded"]["cost"]<sameInput["baseline"]["cost"])
    print(profile,arm,best,[risks[k]["total"] for k in modes],risks[best]["difference"],risks[best]["low"],risks[best]["high"],passes)
    return dict(arm=arm,baseline=reference,changed=changed,bestFixed=best,passed=passes,risks=risks)
costs={name:result(name,w) for name,w in cfg["profiles"].items()}
save("paired",dict(seeds=seeds,samples=5000,profiles=costs))
