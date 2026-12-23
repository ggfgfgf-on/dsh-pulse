"""Offline, independent scoring. No application geometry or ground truth is sent to the detector."""
from pathlib import Path
import statistics,json,sys,hashlib,gzip,collections
import numpy as np
base=Path(__file__).resolve().parent
def sha(b):return hashlib.sha256(b).hexdigest()
def read(n):return json.loads((base/(n+".json")).read_bytes())
def pct(values):return np.percentile(values,[50,95,100]).round(5).tolist() if values else []
def save(n,v):
    p=base/(n+".json")
    if p.exists():assert read(n)==v,n
    else:
        with p.open("x",encoding="utf8") as f:json.dump(v,f,indent=1,ensure_ascii=False,allow_nan=False)
config=read("plan");modes=config["methods"];widths=config["targets"]
def score(r):
    name=r["method"];q=r["reference"];clock=r["origin"];truth=q["truth"];test=r["variant"];seq=r["events"];end=r["stop"];result=r["final"]
    assert r["late"]==r["foreign"]==q["inputs"]==q["controls"]==r["audit"]["uia"]==0
    assert not result.get("region") and not result.get("identityVerified") and not result.get("actionable")
    assert len(seq)<=r["seconds"]*(120 if name=="event" else 60)
    samples={s["at"]:s for s in r["samples"]};assert len(samples)==len(r["samples"])
    by_id={a["serial"]:a for a in truth};assert len(by_id)==len(truth)
    deliveries={s["ordinal"]:s["at"] for s in r["feedback"] if "ordinal" in s}
    observed=collections.defaultdict(list);edge=collections.defaultdict(list);false=duplicate=0
    raw=badges=conflict=errors=0;previous=None;last=-1;cuts=[];ages=[];skews=[]
    for ordinal,s in enumerate(seq,1):
        t=s["acquired"];sample=samples[t];index=sample["serial"];tag=s["state"]
        assert s["ordinal"]==ordinal and t>last and s["sent"]>=s["ready"]>=t and sample["state"]==tag and sample["width"]==480 and sample["height"]==288
        assert s["edge"]==(previous=="absent" and tag=="present")
        previous=tag;last=t;raw+=int(tag=="present");conflict+=int(tag=="ambiguous")
        ages.append(round(s["received"]-t,4));skews.append(round(s["stamp"]-t,4))
        ground=by_id[index]["kind"] if index in by_id else (1 if test==4 and index==q["initial"] else 0)
        target={1:"present",2:"ambiguous"}.get(ground,"absent");errors+=int(tag!=target)
        observed[index].append((t-clock,tag));at=deliveries.get(ordinal)
        if s["edge"] and at is not None:
            assert at>=t and at-t<120.5
            false+=int(ground!=1);duplicate+=int(bool(edge[index]));edge[index].append(at-clock);badges+=1
        cuts.append([round(t-clock,3),index,tag,round(at-clock,3) if at and s["edge"] else None])
    if not test in (1,5):
        assert result["status"]=="ended" and result["appearances"]==badges and result["ambiguousFrames"]==conflict
    events=[];negative=[]
    for e in truth:
        a=e["start"];b=e["end"];serial=e["serial"];exposure=b-a;assert exposure>0
        hits=edge[serial];captured=bool(observed[serial]);match=any(z[1]=="present" for z in observed[serial]);hit=bool(hits)
        ready=hits[0] if hit else None;delay=round(ready-a,4) if hit else None
        timely=bool(hit and ready>=a and ready<b);late=bool(hit and ready>=b)
        row=dict(serial=serial,kind=e["kind"],requested=e["span"],start=round(a,4),end=round(b,4),actual=round(exposure,4),
                 captured=captured,match=match,hit=hit,timely=timely,late=late,delay=delay)
        if e["kind"]==1:events.append(row)
        else:negative.append(row)
    if test==0:assert len(events)==(120 if r["seconds"]==60 else 25)
    if test==1:passed=result["status"]=="inactive" and end["reason"]=="cancelled"
    elif test==5:passed=result["status"] in ("inactive","stopped") and end["reason"] in ("captureEvent","binding","cancelled","geometry")
    elif test in (2,3):passed=badges==0
    elif test==4:passed=not seq[0]["edge"] and seq[0]["state"]=="present"
    else:passed=not (false or duplicate or errors)
    return dict(method=name,seed=r["seed"],variant=test,passId=r["pass"],seconds=r["seconds"],
                setup=round(clock-r["request"],4),elapsed=round(end["at"]-clock,4),reason=end["reason"],valid=bool(passed),
                cpu=r["audit"]["cpu"],private=round(r["audit"]["allocated"]/1048576,3),working=round(r["audit"]["working"]/1048576,3),handles=r["audit"]["handles"],
                signals=seq[-1]["signals"],skipped=seq[-1]["skip"],frames=len(seq),out=badges,false=false,duplicates=duplicate,
                wrong=errors,conflict=conflict,rawPresent=raw,process=pct(ages),skew=pct(skews),events=events,negative=negative,trace=cuts)
def stats(events):
    d={k:sum(int(e[k]) for e in events) for k in ("captured","match","hit","timely","late")}
    d.update(n=len(events),exposure=pct([x["actual"] for x in events]),delay=pct([x["delay"] for x in events if x["hit"]]),
             timelyDelay=pct([x["delay"] for x in events if x["timely"]]))
    return d
def aggregate(rows):
    events=[e for r in rows for e in r["events"]]
    d={k:sum(r[k] for r in rows) for k in ("frames","out","wrong","false","duplicates","conflict","skipped","signals")}
    d.update(runs=len(rows),seconds=sum(r["seconds"] for r in rows),setup=pct([r["setup"] for r in rows]),cpu=pct([r["cpu"] for r in rows]),
             cpuSum=sum(r["cpu"] for r in rows),private=pct([r["private"] for r in rows]),all=stats(events),
             useful=stats([e for e in events if e["requested"]>=33]),noise=stats([e for r in rows for e in r["negative"]]),
             bins=[stats([e for e in events if e["requested"]==ms]) for ms in widths],
             real=[stats([e for e in events if a<=e["actual"]<b]) for a,b in [(0,12),(12,25),(25,42),(42,75),(75,1000)]])
    return d
def load(group):
    rows=[]
    for rec in read(group+"-capture"):
        path=base/rec["file"];assert path.parent==base and path.name.startswith(group+"-") and path.suffix==".gz"
        data=path.read_bytes();assert sha(data)==rec["hash"];v=json.loads(gzip.decompress(data))
        if not group.startswith("pilot"):assert v["lock"]==sha((base/("check-lock.json" if group=="check" else "live-lock.json")).read_bytes())
        assert v["seed"]==rec["seed"] and v["method"]==rec["method"]
        for r in v["rows"]:
            assert r["seed"]==rec["seed"] and r["method"]==rec["method"] and r["variant"]==rec["variant"]
            rows.append(dict(group=group,**score(r)))
    return rows
if __name__=="__main__":
    sets=sys.argv[1:] or ["first","second","guard","repeat"]
    groups={n:load(n) for n in sets}
    for k,rows in groups.items():print(k,[(r["method"],r["variant"],r["out"],r["wrong"],r["false"],r["reason"],r["valid"]) for r in rows])
    if "first" in groups and "second" in groups:
        main=groups["first"]+groups["second"];assert len(main)==18
        report={mode:aggregate([r for r in main if r["method"]==mode]) for mode in modes}
        for k,v in report.items():print(k,v["all"],v["useful"],v["frames"],v["cpu"],flush=True)
        a,b=report["event"],report["60"];qualifies=not (a["false"] or a["wrong"] or a["duplicates"]) and a["useful"]["captured"]>=.9*a["useful"]["n"] and a["useful"]["timely"]>=b["useful"]["timely"]
        print("qualified",qualifies)
        if not sys.argv[1:]:
            assert len(groups["repeat"])==10 and len(groups["guard"])==5
            report["stress"]=aggregate(groups["repeat"]);report["qualified"]=qualifies
            save("summary",report);save("results",dict(groups=groups,summary=report))
    if sets==["check"]:save("check-results",groups["check"])
