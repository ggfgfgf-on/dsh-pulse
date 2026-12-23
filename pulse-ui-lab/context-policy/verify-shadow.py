"""Re-score every simulated sequence; distinguish a cadence change from an imposed slowdown."""
import collections,gzip,hashlib,json,math,statistics
from pathlib import Path
base=Path(__file__).resolve().parent
def load(k):return json.loads((base/(k+".json")).read_bytes())
p=load("plan");replay=load("shadow");groups=["first","second","drift"];traces=[];totals=collections.defaultdict(collections.Counter)
for group in groups:
    for record in load(group+"-capture"):
        raw=(base/record["file"]).read_bytes();assert hashlib.sha256(raw).hexdigest()==record["hash"]
        run=json.loads(gzip.decompress(raw))["run"];events=run["events"][:run["final"]["frames"]]
        results=next(v["results"] for v in replay["windows"] if v["seed"]==run["seed"] and v["method"]==run["method"])
        seen={t["acquired"]:t for t in run["samples"]};paints={t["serial"]:t for t in run["truth"]["paints"]};truth={t["token"]:t for t in run["truth"]["truth"]}
        assert events[12]["received"]-run["origin"]<min(t["start"]-t["partialMs"] for t in truth.values())
        for task,rows in results.items():
            assert rows["baseline"]["ordinals"]==rows["guarded"]["ordinals"]
            for mode,q in rows.items():
                hits=set();success=bad=unknown=0;wait=0
                for n in q["ordinals"]:
                    e=events[n-1];sample=seen[e["acquired"]];paint=paints.get(sample["serial"]);target=truth.get(paint["mark"]) if paint and paint["display"] and sample["valid"] else None
                    if not target:unknown+=1;bad+=1;continue
                    if target["token"] in hits or target["mode"]!=1 or paint["display"]!=1:bad+=1;continue
                    hits.add(target["token"]);dt=e["received"]-run["origin"]+p["projectionMs"]-target["start"]
                    if 0<=dt<target["end"]-target["start"]:success+=1;wait+=min(40,dt)
                assert (bad,unknown,16-success)==(q["bad"],q["unknown"],q["miss"]) and abs(q["waitUs"]-wait*1000)<=.501
                for phase in [group,"all"]:
                    totals[phase,task,mode].update(dict(bad=bad,unknown=unknown,miss=16-success,waitUs=q["waitUs"],n=24))
        context=run["final"]["rule"].get("context")
        if not context:continue
        blocks=[];stop=context.get("observedStop",{});opening=context.get("opening")
        for i in range(13,len(events)+1,13):
            part=events[i-13:i];diffs=[t["stamp"]-s["stamp"] for s,t in zip(part,part[1:])][2 if i==13 else 0:]
            space=statistics.median(diffs);cost=statistics.median(t["sent"]-min(t["acquired"],t["stamp"]) for t in part)
            blocks.append(dict(frame=i,at=round(part[-1]["stamp"]-run["origin"],3),spacing=round(space,3),native=round(cost,3),mad=round(statistics.median(abs(x-space) for x in diffs),3)))
        kind=stop.get("reason","none");at=None
        if stop:at=round(events[stop["frame"]-1]["stamp"]-run["origin"],3)
        if kind=="drift":
            recent=next(b for b in blocks if b["frame"]==stop["frame"])
            kind="faster" if recent["spacing"]<opening["spacingMs"]-3 else "slower" if recent["spacing"]>opening["spacingMs"]+3 else "unstable"
        traces.append(dict(group=group,seed=run["seed"],size=run["size"],method=run["method"],context=context,kind=kind,at=at,blocks=blocks))
assert len(traces)==27
for (phase,key,mode),row in totals.items():
    w=p["profiles"][key];q=(replay["summary"] if phase=="all" else replay["batches"][phase])[key][mode]
    assert all(row[k]==q[k] for k in ("bad","unknown","miss","waitUs"))
    assert abs(100*(row["miss"]*w["miss"]+row["bad"]*w["false"]+row["waitUs"]/40000*w["latency"])/row["n"]-q["cost"])<.000001
out=base/"clocks.json"
if out.exists():assert load("clocks")==traces
else:
    with out.open("x",encoding="utf8") as f:json.dump(traces,f,indent=1,allow_nan=False)
print("verified",len(replay["windows"])*9,"projections",len(totals),"totals",collections.Counter((r["group"],r["kind"]) for r in traces))
