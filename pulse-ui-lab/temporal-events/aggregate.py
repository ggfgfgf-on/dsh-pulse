"""Validate all original clocks, separate on-device and replay measures, bootstrap whole windows."""
import sys,math,collections,json,numpy as np
from pathlib import Path
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from score import save,read,pct,sha,cfg,fetch,assess,evaluate_alerts
groups={"verification":27,"challenge":18,"extra":10,"final":27,"repeat":15,"main":27,"check":15,"guard":7}
for source,tag in [("capture","live"),("final","final"),("evaluation","evaluation")]:
    files=read(source+"-version");lock=read(tag+"-lock");assert lock.keys()==files.keys()
    for name,expected in lock.items():
        assert sha(("\n".join(files[name])+"\n").encode())==expected,name
        if source=="evaluation":assert sha((base/name).read_bytes())==read("delivery")["integrity"].get(name,expected),name
assert sha((base.parent/"visual-scene/release.json").read_bytes())==cfg["source"]
assert all(read("host").values()) and read("release-tests")["pass"]==read("release-tests")["tests"]
policy=read("replay");jitter=read("jitter");ledger=[];issues=[];table={};timeline=[]
keys=("tp","miss","early","duplicate","false","errors")
def sums(rows):return {key:sum(r[key] for r in rows) for key in keys}
def group_summary(rows):
    out={k:sum(r[k] for r in rows) for k in ("frames","feedback","reads","received","stale","drawn","unusable","cpu")}
    out.update(windows=len(rows),opportunities=sum(len(r["real"]) for r in rows),alerts=sum(len(r["ordinals"]) for r in rows),live=sums([r["observed"] for r in rows]),
        post=pct([f["post"]-f["ms"] for r in rows for f in r["rows"]]),panel=pct([f["receive"]-f["ms"] for r in rows for f in r["rows"] if f["receive"] is not None]),
        due=pct([d for r in rows for d in r["delay"]]),first=pct([r["first"] for r in rows]),memory=pct([r["memory"] for r in rows]),
        cancel=pct([r["cancel"] for r in rows if r["cancel"] is not None]),actions=sum(r["actions"] for r in rows),
        events=dict(collections.Counter(v["type"] for r in rows for v in r["events"])),policies={})
    for name in cfg["policies"]:
        if not all(name in r["methods"] for r in rows):continue
        method=[r["methods"][name] for r in rows];out["policies"][name]={**sums(method),"alerts":sum(len(v["ordinals"]) for v in method),"edges":sum(v["flips"] for v in method)}
    return out
for group,n in groups.items():
    meta=read(group+"-capture");scores=read(group+"-scores");assert n==len(meta)==len(scores)==len(policy[group])
    assert len({(v["index"],v["seed"]) for v in scores})==n
    for m,r,replay in zip(meta,scores,policy[group],strict=True):
        assert all(replay[k]==r[k] for k in ("index","size","seed","group")) and assess(group,m,False)==r
        raw=fetch(group,m);r["methods"]=replay["series"];r["actions"]=raw["reference"]["inputs"]+raw["reference"]["controls"]+raw["audit"]["uia"]+raw["afterStop"]
        lookup={e["n"]:e["post"] for e in r["rows"]};last=-1
        assert raw["last"]["at"]>=raw["out"][-1]["sent"] and r["unusable"]==0 and not r["actions"]
        assert len({f["ordinal"] for f in raw["frames"]})==r["frames"] and all(f["acquired"] in raw["updates"] for f in raw["frames"])
        if group in ("verification","challenge"):assert raw["compiled"]["holdMs"]==300 and raw["compiled"]["pair"]==[1,2]
        for q in r["methods"].values():
            check=evaluate_alerts(r["real"],[lookup[t] for t in q["ordinals"]]);assert all(q[k]==check[k] for k in keys)
        for f in r["rows"]:
            snap=f["temporal"]["snapshot"];p=snap["pairs"][0]
            assert f["n"]>last and (not snap["matched"] or not snap["paused"] and (r["index"]==13 or snap["observedMs"]>=300));last=f["n"]
            if not all(a[1] for a in f["targets"]):assert p["trend"]=="unknown" and p["distance"] is None and not snap["matched"]
            else:
                a,b=[v[1] for v in f["targets"]];assert abs(math.hypot(a[0]+a[2]-b[0]-b[2],a[1]+a[3]-b[1]-b[3])*.5-p["distance"])<=.00501
        window={k:r[k] for k in ("index","group","size","seed","reason","ordinals","delay","cancel","first","frames","feedback")}
        window["live"]=replay["live"];window["bounded"]=r["methods"]["bounded"];window["opportunities"]=len(r["real"]);ledger.append(window)
        if r["observed"]["errors"] or r["observed"]["miss"]:issues.append(window)
        if r["cancel"] is not None:timeline.append([group,r["index"],r["reason"],r["cancel"],r["feedback"]])
    table[group]=group_summary(scores);table[group]["scenes"]={str(k):group_summary([r for r in scores if r["index"]==k]) for k in sorted({r["index"] for r in scores})}
    print(group,n,table[group]["live"],"feedback",table[group]["feedback"],table[group]["due"])
bootstrap={};rng=np.random.default_rng(427042)
for g in ("verification","challenge"):
    w=policy[g];ix=rng.integers(0,len(w),(cfg["samples"],len(w)));bootstrap[g]=[]
    for other in ("instant","ordered","strict"):
        for metric in ("tp","errors","miss"):
            d=np.array([r["series"]["bounded"][metric]-r["series"][other][metric] for r in w]);ci=np.percentile(d[ix].sum(1),[2.5,97.5]).round(3).tolist()
            bootstrap[g].append(dict(other=other,metric=metric,delta=int(d.sum()),ci=ci,up=int((d>0).sum()),down=int((d<0).sum())))
for name,tot in jitter["summary"].items():
    sub=[r for r in jitter["ledger"] if r["kind"]==name];assert len(sub)==216 and tot["miss"]+tot["tp"]==8*table["verification"]["opportunities"]
    assert all(sum(row[k] for row in sub)==v for k,v in tot.items())
assert sum(groups.values())==146;save("summary",table);save("paired",bootstrap);save("audit",dict(windows=ledger,failures=issues,stops=timeline))
