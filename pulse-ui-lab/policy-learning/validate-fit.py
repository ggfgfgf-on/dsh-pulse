"""Reconstruct each minimizer and the leave-one-size-out splits without the selector."""
import hashlib,json,math
from pathlib import Path
base=Path(__file__).resolve().parent
def read(n):return json.loads((base/(n+".json")).read_bytes())
p=read("plan");data=read("history");choices=read("choices");model=read("../../dsh-pulse/authoring/policy-fit")
assert hashlib.sha256((base/"../adaptive-review/release.json").read_bytes()).hexdigest()==p["trainRelease"]==model["source"]
assert len(data["records"])==15 and len(set(t["file"] for t in data["records"]))==15
assert all(sum(t["size"]==s for t in data["records"])==5 for s in range(3))
assert all(r["seed"]//100 in (341,342,344) for r in data["records"])
assert len(data["scores"])==len(set(tuple(r["config"].values()) for r in data["scores"]))==255
for row in data["scores"]:
    for k,v in row["all"].items():assert sum(s[k] for s in row["sizes"])==v
    assert row["all"]["n"]==360 and all(s["n"]==120 for s in row["sizes"])
def score(w,q):return (w["miss"]*q["miss"]+w["false"]*q["bad"]+w["latency"]*q["delayUs"]/40000)*100/q["n"]
for key,w in p["profiles"].items():
    full=data["profiles"][key];fit=model["profiles"][key];costs=[]
    for hold in (0,1,2,None):
        def train(row):return {k:x-(0 if hold is None else row["sizes"][hold][k]) for k,x in row["all"].items()}
        def sort(r):
            q=train(r);a=r["config"];return (score(w,q),q["bad"],q["miss"],a["maxUncertain"],a["withinMs"],-a["budgetMs"])
        best=min(data["scores"],key=sort);expected=full if hold is None else full["folds"][hold]
        assert best["config"]==expected["config"] and train(best)==expected["train"]
        assert abs(score(w,train(best))-expected["trainCost"])<=.000001
        if hold is not None:
            assert best["sizes"][hold]==expected["held"] and expected["train"]["n"]==240
            costs.append(score(w,expected["held"]))
    assert abs(sum(costs)/len(costs)-fit["crossValidation"])<=.000001
    assert fit["adaptive"]==full["config"]==choices["strategies"][choices["aliases"][key]]
    assert all(fit[k]==w[k] for k in w)
    print(key,fit["adaptive"],"held",[round(x,2) for x in costs],"mean",fit["crossValidation"])
