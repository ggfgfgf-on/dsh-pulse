"""Compare paired trials, preserve rejected cases and tie every result to the frozen sources."""
import sys,json,gzip,collections,math,copy,numpy as np
from pathlib import Path
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from timing import load,save,sha,verify,aggregate,pct,plan
from audit_office import audit,grade
from office_io import identity,apps
for ref in ("app-pilot","timing","aligned"):
    versions=load(ref+"-version");hashes=load(ref+"-lock");assert versions.keys()==hashes.keys()
    for k,v in versions.items():assert sha(("\n".join(v)+"\n").encode())==hashes[k],(k,ref)
for ref in ("office","aligned"):
    for k,v in load(ref+"-lock").items():assert sha((base/k).read_bytes())==v,k
assert load("office-lock")==load("app-confirm-lock")
assert sha((base.parent/"temporal-events/release.json").read_bytes())==plan["source"]
for name in ("office","app-pilot","app-confirm"):assert audit(name)==load(name+"-audit")
rows=json.loads(gzip.decompress((base/"office-records.json.gz").read_bytes()))
checks=[]
def reject_mutation(name,case,alter):
    before=copy.deepcopy(next(r for r in rows if r["case"]==case));alter(before)
    try:grade(before)
    except (AssertionError,KeyError,IndexError,ValueError):checks.append(name);return
    raise AssertionError(name)
reject_mutation("bystander","normal",lambda r:r["after"]["word"][1].__setitem__(1,"other"))
reject_mutation("wrong_key","normal",lambda r:r["log"][0].update(target="K000"))
reject_mutation("old_epoch","retarget",lambda r:r["log"][0].update(epoch=1))
reject_mutation("repeat","normal",lambda r:r["log"].append(r["log"][1]))
reject_mutation("falsely_finished","receiptMissing",lambda r:r.update(status="done"))
reject_mutation("not_reopened","normal",lambda r:r.update(trace=[t for t in r["trace"] if t["phase"]!="reopen"]))
reject_mutation("ignored_crash","restartSecond",lambda r:r.update(trace=[t for t in r["trace"] if t["phase"]!="exit"]))
reject_mutation("bad_receipt","normal",lambda r:r.update(witnesses=1))
reject_mutation("repeated_write_on_retry","lostAck",lambda r:r["log"][1].update(token=r["log"][0]["token"]))
reject_mutation("changed_source","normal",lambda r:r["before"]["excel"][4].__setitem__(1,"override"))
reject_mutation("missing_stop","stopStaged",lambda r:r.update(trace=[t for t in r["trace"] if t["phase"]!="blocked"]))
negative=["duplicate","replaced","changed","stopBefore","stopBetween","revision","saveFailed","bystander","afterFirst","wrongSource","stopStaged"]
counts=dict(done=sum(r["status"]=="done" for r in rows),held=sum(r["case"] in negative for r in rows),pending=sum(r["status"] in ("unverified","uncertain") for r in rows))
assert sum(counts.values())==len(rows)==126 and counts==dict(done=48,held=66,pending=12)
published=[x for r in rows for x in r["log"]];assert len({x["token"] for x in published})==len(published)
reused=load("reuse");assert len(reused["results"])==len(rows) and reused["matched"]==len(rows) and reused["blocked"]==18
for item,s in zip(rows,reused["results"],strict=True):
    assert s[:2]==[item["case"],item["seed"]]
    assert s[2]==(None if item["case"] in ("wrongSource","duplicate","replaced") else "both" if item["case"] in ("normal","aliases","reordered","retarget","restartAfter","restartSecond","same","lostAck") else "first" if item["case"] in ("receiptMissing","stopBetween") else "neither")
assert all(reused[k] for k in ("reopened","rollback","dependency"));assert sum(reused["counts"].values())==48
def report(group):
    v=load(group+"-results");manifest=load(group+"-capture");expected=18 if group=="cold" else 36
    assert len(v)==expected==len(manifest)
    for q,m in zip(v,manifest,strict=True):
        assert (q["seed"],q["index"],q["arm"])==(m["seed"],m["index"],m["arm"])
        assert sha((base/m["file"]).read_bytes())==m["hash"]
        assert len(q["points"])==q["feedback"] and q["inputs"]<=48 and q["accepted"]==q["draws"]
        assert q["verdict"]["tp"]+q["verdict"]["miss"]==q["events"]
    arms=["even"] if group=="cold" else ["legacy","ready"]
    by={k:sorted([r for r in v if r["arm"]==k],key=lambda r:(r["index"],r["size"])) for k in arms}
    for k in by:assert [(t["index"],t["size"]) for t in by[k]]==[(s,j) for s in plan["timing"]["scenes"] for j in range(3)]
    return by
batches={k:report(k) for k in ("timing","cold","aligned","confirm")}
summary={g:{k:aggregate(r) for k,r in data.items()} for g,data in batches.items()}
combined={k:batches["aligned"][k]+batches["confirm"][k] for k in ("legacy","ready")};summary["delivery"]={k:aggregate(v) for k,v in combined.items()}
ci={};rng=np.random.default_rng(433043);metrics={"first":lambda r:r["first"][2],"total":lambda r:r["first"][4],"maxGap":lambda r:r["gaps"][3],"cpu":lambda r:r["cpu"],"interruptions":lambda r:r["interruptions"]}
for tag,data in [("timing",batches["timing"]),("aligned",batches["aligned"]),("confirm",batches["confirm"]),("delivery",combined)]:
    pairs=list(zip(data["legacy"],data["ready"],strict=True));assert all((a["seed"],a["index"])==(b["seed"],b["index"]) for a,b in pairs)
    idx=rng.integers(0,len(pairs),size=(5000,len(pairs)));ci[tag]={}
    for k,fn in metrics.items():
        d=np.array([fn(b)-fn(a) for a,b in pairs]);ci[tag][k]=dict(n=len(pairs),mean=round(float(d.mean()),5),median=round(float(np.median(d)),5),ci=np.percentile(d[idx].mean(1),[2.5,97.5]).round(5).tolist(),faster=int((d<0).sum()))
    ok=[(a,b) for a,b in pairs if a["events"]>0 and len(a["due"])==len(b["due"])==a["events"]]
    if ok:
        d=np.array([float(np.mean(b["due"])-np.mean(a["due"])) for a,b in ok]);ix=rng.integers(0,len(d),(5000,len(d)));ci[tag]["alert"]=dict(n=len(d),mean=round(float(d.mean()),5),median=round(float(np.median(d)),5),ci=np.percentile(d[ix].mean(1),[2.5,97.5]).round(5).tolist(),faster=int((d<0).sum()))
assert load("tests")["tests"]==load("tests")["pass"] and load("rollback")["moduleCount"]==165
save("proof",dict(counts=counts,rejected=checks,certifiedCells=len(published)*34,appVersions=load("office-capture")["versions"],details=len(rows)))
save("summary",summary);save("paired",ci);print(summary["delivery"]);print(ci["delivery"])
