"""Independently measure historical clocks and reproduce the nested seed split."""
import gzip,json,math,statistics,hashlib,collections
from pathlib import Path
base=Path(__file__).resolve().parent
def read(n):return json.loads((base/(n+".json")).read_bytes())
p=read("plan");history=read("history");model=read("../../dsh-pulse/authoring/context-policy");records=history["records"]
ids=sorted({r["seed"] for r in records});assert len(ids)==18 and len(records)==42
def close(a,b):assert abs(a-b)<1.1e-6,(a,b)
avg=statistics.mean
counts=collections.Counter();first=collections.Counter()
for r in records:
    f=base.parent/r["file"];b=f.read_bytes();assert hashlib.sha256(b).hexdigest()==history["inputs"][f.parent.name][f.name]
    v=json.loads(gzip.decompress(b))["run"];a=v["events"][:13];assert all(t["state"]=="absent" and t["quality"]=="ok" and not t["skip"] for t in a)
    d=[t["stamp"]-s["stamp"] for s,t in zip(a,a[1:])];first.update(i for i,x in enumerate(d) if x>30)
    delay=statistics.median(q["sent"]-min(q["stamp"],q["acquired"]) for q in a);dt=statistics.median(d[2:])
    assert min(d[2:])>=4 and max(d[2:])<=30 and a[-1]["received"]-v["origin"]<min(t["start"]-t["partialMs"] for t in v["truth"]["truth"])
    cell="slow" if dt>=14.5 else "light" if delay<1.6 else "medium" if delay<3.15 else "heavy"
    assert r["features"]["cell"]==cell;counts[cell]+=1
    assert abs(dt-r["features"]["opening"]["spacingMs"])<=.000501 and abs(delay-r["features"]["opening"]["nativeMs"])<=.000501
    assert sorted(map(int,r["scores"]))==p["budgets"]
assert all(v["features"]["cell"] is None for v in read("startup-history")["records"]) and first=={0:19,1:23}
def measure(row,k,w):
    v=row["scores"][str(k)];return 100*(v["miss"]*w["miss"]+v["bad"]*w["false"]+v["delayUs"]/40000*w["latency"])/24
for profile,w in p["profiles"].items():
    initial=p["baselines"][profile];folds=history["validation"][profile]["folds"];assert [f["seed"] for f in folds]==ids
    def fit(rs):
        seeds={r["seed"] for r in rs};n=len(seeds)
        scores={s:{k:avg(measure(r,k,w) for r in rs if r["seed"]==s) for k in p["budgets"]} for s in seeds}
        def pick(train):return min(p["budgets"],key=lambda k:(avg(scores[s][k] for s in train),abs(k-initial),-k)) if train else initial
        k=pick(seeds);wins=sum(scores[s][k]<scores[s][initial] for s in seeds)
        gain=avg(scores[s][initial]-scores[s][k] for s in seeds) if n else 0
        held=avg(scores[s][initial]-scores[s][pick(seeds-{s})] for s in seeds) if n else 0
        reason="sparse" if n<3 else "same" if k==initial else "margin" if gain<1 else "split" if wins*2<=n else "holdout" if held<=0 else "selected"
        return dict(best=k,windows=len(rs),seeds=n,wins=wins,reason=reason,gain=gain,held=held,budgetMs=k if reason=="selected" else initial)
    for cell,target in model["profiles"][profile].items():
        trained=fit([r for r in records if r["features"]["cell"]==cell])
        for k,v in target.items():
            if k in ("gain","held"):close(v,trained[k])
            else:assert v==trained[k],(k,v,trained[k])
    for f in folds:
        held=[r for r in records if r["seed"]==f["seed"]];train=[r for r in records if r["seed"]!=f["seed"]]
        picks=[fit([r for r in train if r["features"]["cell"]==t["features"]["cell"]])["budgetMs"] for t in held]
        assert picks==f["picks"];close(f["score"],avg(measure(t,k,w) for t,k in zip(held,picks)));close(f["baseline"],avg(measure(t,initial,w) for t in held))
    close(avg(f["score"] for f in folds),history["validation"][profile]["score"])
print("training windows",len(records),"seeds",len(ids),"outer folds",len(ids)*3,"clocks",counts,"startup",first)
