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
config=read("plan");modes=config["methods"];widths=config["widths"]
def runs(group):
    rows=[]
    for rec in read(group+"-capture"):
        f=base/rec["file"];assert f.parent==base and f.name.startswith(group+"-") and f.suffix==".gz"
        data=f.read_bytes();assert sha(data)==rec["hash"];v=json.loads(gzip.decompress(data))
        if not group.startswith("pilot"):assert v["lock"]==sha((base/("check-lock.json" if group=="check" else "live-lock.json")).read_bytes())
        assert len(v["rows"])==1 and v["seed"]==rec["seed"] and v["method"]==rec["method"]
        r=v["rows"][0];assert r["variant"]==rec["variant"] and r["seed"]==rec["seed"] and r["method"]==rec["method"]
        rows.append(score(group,r))
    return rows

def score(group,r):
    name=r["method"];q=r["reference"];clock=r["origin"];truth=q["truth"];test=r["variant"];seq=r["events"];end=r["stop"];result=r["final"]
    assert r["late"]==r["foreign"]==q["inputs"]==q["controls"]==r["audit"]["uia"]==0
    assert not result.get("region") and not result.get("identityVerified") and not result.get("actionable")
    assert len(seq)<=r["seconds"]*(60 if name=="60" else 120)
    samples={s["at"]:s for s in r["samples"]};assert len(samples)==len(r["samples"])
    by_id={a["serial"]:a for a in truth};assert len(by_id)==len(truth)
    deliveries={s["ordinal"]:s["at"] for s in r["feedback"] if "ordinal" in s}
    observed=collections.defaultdict(list);published=collections.defaultdict(list);prior=None;last=-1;highest=-1
    local=wrong=duplicate=false=screened=conflicts=0;read_times=[];analyses=[];skews=[];timeline=[]
    width=336 if name=="roi" else 480
    for n,t in enumerate(seq,1):
        a=t["acquired"];s=samples[a];k=s["serial"];kind=t["state"];source=t["stamp"]
        assert t["ordinal"]==n and a>last and k>=highest and t["sent"]>=t["ready"]>=a and t["received"]>=t["sent"]-.1
        assert s["width"]==width and s["height"]==288 and s["state"]==kind and not any(x in t for x in ("pixels","jpeg","box","area","handle"))
        assert (name in ("direct","roi"))==("screened" in t)
        assert t["edge"]==(prior=="absent" and kind=="present")
        prior=kind;last=a;highest=k;screened+=int(t.get("screened",False));conflicts+=int(kind=="ambiguous")
        ref=by_id.get(k);tag=ref["kind"] if ref else 0
        wanted={0:"absent",1:"present",2:"ambiguous",3:"absent",5:"absent"}[tag]
        if ref and test==8:wanted="absent"
        if ref and test==9:wanted="boundary" if group=="check" else "ambiguous"
        if ref and test==10:wanted="present"
        if ref and test==11:wanted="ambiguous"
        if t.get("screened"):assert kind=="absent"
        wrong+=int(wanted!=kind);observed[k].append(t)
        read_times.append(round(t["ready"]-a,5));analyses.append(round(t["sent"]-t["ready"],5));skews.append(round(source-a,5))
        if t["edge"]:
            local+=1
            if n in deliveries:
                assert deliveries[n]>=a and deliveries[n]-a<120.5
                duplicate+=int(bool(published[k]));false+=int(wanted!="present");published[k].append((t,deliveries[n]))
        timeline.append([n,k,kind,round(a-clock,4),round(t["ready"]-a,4),round(t["sent"]-t["ready"],4),t.get("screened")])
    if test not in (1,5):
        assert result["status"]=="ended" and result["appearances"]==sum(map(len,published.values()))
        assert result["ambiguousFrames"]==conflicts and result.get("screenedFrames",0)==screened
        if group=="check":
            assert r["initial"]["frames"]>=1 and r["initial"]["status"]=="watching"
            assert result.get("boundaryFrames",0)==sum(t["state"]=="boundary" for t in seq)
    events=[];noise=[]
    for e in truth:
        serial=e["serial"];a=e["start"];b=e["end"];assert b>a
        frames=observed.get(serial,());hits=published.get(serial,());parts=[];delay=None;timely=early=False
        if hits:
            frame,at=hits[0];times=[a+clock,frame["acquired"],frame["ready"],frame["sent"],at]
            parts=[round(y-x,5) for x,y in zip(times,times[1:])];delay=round(at-clock-a,5)
            timely=a<=at-clock<b;early=a<=frame["sent"]-clock<b
        line=dict(serial=serial,width=e["span"],kind=e["kind"],exposure=round(b-a,5),captured=bool(frames),
            matched=any(t["state"]=="present" for t in frames),reported=bool(hits),timely=timely,local=early,delay=delay,parts=parts)
        if (e["kind"]==1 and test not in (8,9)) or test==10:events.append(line)
        else:noise.append(line)
    if test in (0,7):assert len(events)==25 and len(noise)==8
    if test==1:valid=result["status"]=="inactive" and end["reason"]=="cancelled"
    elif test==5:valid=result["status"] in ("inactive","stopped") and end["reason"] in ("binding","captureDirect","cancelled","geometry")
    elif test in (2,3,8,9,11):valid=not any(published.values()) and not wrong and (test==2 or any(t["captured"] for t in noise))
    elif test==10:valid=any(published.values()) and not wrong and all(t["reported"] for t in events if t["captured"])
    else:valid=not (false or duplicate or wrong)
    pairs=r["pairs"];compared=sum(p["count"] for p in pairs);mismatch=sum(p["mismatches"]+p["bad"] for p in pairs)
    if test==7:assert len(pairs)==len(seq) and compared>0 and not mismatch
    return dict(group=group,seed=r["seed"],method=name,variant=test,setup=round(clock-r["request"],4),elapsed=round(end["at"]-clock,4),
        reason=end["reason"],valid=bool(valid),cpu=r["audit"]["cpu"],private=round(r["audit"]["allocated"]/1048576,4),handles=r["audit"]["handles"],
        frames=len(seq),screened=screened,signals=seq[-1]["signals"],skip=seq[-1]["skip"],localHits=local,hits=sum(map(len,published.values())),
        conflicts=conflicts,duplicate=duplicate,false=false,wrong=wrong,events=events,noise=noise,reads=read_times,analysis=analyses,skews=skews,
        paired=len(pairs),bytes=compared,mismatch=mismatch,windows=pct([p["convert"] for p in pairs]),sync=pct([p["sync"] for p in pairs]),trace=timeline)

def events_of(rows,widths):return [e for r in rows for e in r["events"] if e["width"] in widths]
def summary(events):
    q={k:sum(t[k] for t in events) for k in ("captured","matched","reported","timely","local")}
    q.update(n=len(events),exposure=pct([t["exposure"] for t in events]),late=q["reported"]-q["timely"],miss=len(events)-q["reported"],
        delay=pct([t["delay"] for t in events if t["reported"]]),parts=[pct([t["parts"][i] for t in events if t["reported"]]) for i in range(4)])
    return q
def aggregate(rows):
    q={k:sum(r[k] for r in rows) for k in ("frames","screened","signals","skip","conflicts","duplicate","false","wrong","cpu")}
    q.update(n=len(rows),setup=pct([r["setup"] for r in rows]),private=pct([r["private"] for r in rows]),reads=pct([x for r in rows for x in r["reads"]]),
        analysis=pct([x for r in rows for x in r["analysis"]]),bins=[summary(events_of(rows,[w])) for w in widths],short=summary(events_of(rows,[8,16])),
        longer=summary(events_of(rows,[33,50,100])),total=summary(events_of(rows,widths)),noise=summary([t for r in rows for t in r["noise"]]))
    return q
if __name__=="__main__":
    sets=sys.argv[1:] or ["first","second","pair","guard"];groups={k:runs(k) for k in sets}
    for k,rows in groups.items():print(k,[(r["method"],r["variant"],r["hits"],r["wrong"],r["valid"]) for r in rows])
    if "first" in groups and "second" in groups:
        main=groups["first"]+groups["second"];assert len(main)==24
        stats={m:aggregate([r for r in main if r["method"]==m]) for m in modes}
        for m in modes:
            q=stats[m];print(m,q["total"]["reported"],q["total"]["timely"],q["reads"],q["short"]["timely"],q["longer"]["timely"],q["wrong"],q["screened"])
        if not sys.argv[1:]:
            assert len(groups["pair"])==2 and len(groups["guard"])==8
            by={k:{m:summary(events_of([r for r in groups[k] if r["method"]==m],[8,16]))["timely"] for m in modes} for k in ("first","second")}
            gates={m:dict(improves=all(row[m]>row["event"] for row in by.values()),
                longer=stats[m]["longer"]["timely"]>=stats["event"]["longer"]["timely"],
                unique=not any(stats[m][k] for k in ("false","duplicate","wrong")),guard=all(r["valid"] for r in groups["guard"] if r["method"]==m)) for m in ("direct","roi")}
            report=dict(methods=stats,batches=by,gate=gates);save("summary",report);save("results",dict(groups=groups,summary=report));print(gates)
    if sets==["check"]:save("check-results",groups["check"])
