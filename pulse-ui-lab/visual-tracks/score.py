"""Judge only published measurements. The tracker never receives serials, identities or positions from the renderer."""
from pathlib import Path
import collections,gzip,hashlib,json,math,statistics,sys
import numpy as np
base=Path(__file__).resolve().parent
def read(name):return json.loads((base/(name+".json")).read_bytes())
def save(name,values):
    p=base/(name+".json")
    if p.exists():assert read(name)==values,name
    else:
        with p.open("x",encoding="utf-8") as f:json.dump(values,f,indent=1,ensure_ascii=False,allow_nan=False)
def pct(xs):return np.percentile(xs,[50,95,100]).round(5).tolist() if xs else [None]*3
cfg=read("plan");keys=cfg["policies"];modes=cfg["groups"]
def decode(meta):
    b=(base/meta["file"]).read_bytes();assert hashlib.sha256(b).hexdigest()==meta["hash"]
    r=json.loads(gzip.decompress(b));assert r["index"]==meta["index"] and r["seed"]==meta["seed"]
    return r
def assess(row):
    group=row["group"];ref=next(x for x in read(group+"-capture") if x["file"]==row["file"]);r=decode(ref)
    src=r["reference"];w,h,side=src["width"],src["height"],src["side"];n=r["count"];idx=r["index"]
    assert [w,h]==cfg["sizes"][row["size"]] and src["seed"]==r["seed"] and src["style"]==idx
    assert src["controls"]==src["inputs"]==r["audit"]["uia"]==r["afterStop"]==0
    assert len(r["frames"])<=cfg["hz"]*cfg["seconds"] and r["last"]["at"]>=r["origin"]
    assert not r["final"].get("targets") and all(not t.get("identityVerified") and not t.get("actionable") and not t.get("uia") and not t.get("canRecheck") for t in r["readouts"]+[r["final"]])
    assert len(row["rows"])==len(r["out"]) and len({o["n"] for o in r["out"]})==len(r["out"])
    if group in ("main","final","check"):assert r["last"]["reason"]=="end" and r["final"]["status"]=="ended"
    if idx==10:assert r["final"]["status"]=="inactive" and len(r["out"])==4
    if idx==11:assert r["last"]["reason"]=="scene"
    if idx==12:assert not r["out"] and r["last"]["reason"]=="missing"
    paints=dict(r["paints"]);truth={t["serial"]:t for t in src["marks"]};ticks={t["ordinal"]:t for t in r["frames"]}
    assert len(paints)==len(r["paints"]) and len(truth)==len(src["marks"])
    assert all(x["serial"]==i for i,x in enumerate(src["marks"]))
    stats=[collections.Counter() for k in keys];out=[];lat=[];work=[];times=[];lastId=[{} for k in keys];lost=[{} for k in keys];reappear=[{} for k in keys];recovery=[[] for k in keys];bad=0
    receipts={e["acquired"]:e for e in r.get("receipts",[])};drawn={e["acquired"]:e for e in r.get("rendered",[])}
    native=[];painted=[];verdicts=collections.Counter()
    if group in ("final","check","guard"):
        assert len(receipts)==len(r["receipts"]) and len(drawn)==len(r["rendered"])
        assert set(receipts).issubset({e["at"] for e in r["out"]}) and set(drawn).issubset(receipts)
    for event,visible in zip(row["rows"],r["out"],strict=True):
        q=ticks[event["n"]];at=q["acquired"];t=at-r["origin"];assert visible["n"]==event["n"] and visible["at"]==at and event["targets"][2]==visible["targets"]
        assert r["origin"]<=at<=q["ready"]<=q["sent"]<=q["arrival"]+.1 and q["arrival"]<=visible["sent"]<r["last"]["at"]+.1
        assert 0<=visible["sent"]-at<120;lat.append(visible["sent"]-at);work.append(visible["sent"]-q["arrival"]);times.append(t)
        receipt=receipts.get(at);panel=receipt["status"] if receipt else "unacknowledged";verdicts[panel]+=1
        if receipt:assert receipt["at"]>=visible["sent"]-.1 and panel in ("accepted","superseded","stale")
        if panel=="accepted":native.append(receipt["at"]-at)
        if at in drawn:
            frame=drawn[at];assert panel=="accepted" and frame["at"]>=receipt["at"] and frame["count"]==sum(t["region"] is not None for t in visible["targets"])
            painted.append(frame["at"]-at)
        serial=paints[at];draw=truth.get(serial)
        if draw is None:bad+=1;continue
        actors=draw["actors"];live=[a for a in actors if a["visible"]];flags={};sets=[]
        for a in actors:
            if a["initial"]==0:continue
            overlap=any(b is not a and abs(b["x"]-a["x"])<side and abs(b["y"]-a["y"])<side for b in live)
            flags[a["initial"]]="replaced" if a["replaced"] else "absent" if not a["visible"] else "merge" if overlap else "eligible"
        assert len(flags)==n
        for j,predicted in enumerate(event["targets"]):
            assert len(predicted)==n;used=set();labels=[];c=stats[j]
            for k,pred in enumerate(predicted,1):
                assert pred["slot"]==k and (pred["region"] is not None)==(pred["state"] in ("following","candidate"))
                available=flags[k];b=pred["region"];c[available]+=1
                if available in ("absent","merge"):lost[j][k]=True;reappear[j].pop(k,None)
                if available=="eligible" and k in lost[j]:reappear[j].setdefault(k,draw["at"])
                if b is None:
                    verdict="withheld" if available=="eligible" else "silent";c[verdict]+=1;labels.append([pred["state"],None,verdict]);continue
                x=(b[0]+b[2])*w/2000;y=(b[1]+b[3])*h/2000;dist=sorted((math.hypot(x-a["x"],y-a["y"]),i) for i,a in enumerate(live))
                actor=live[dist[0][1]] if dist and dist[0][0]<=.4*side and (len(dist)==1 or dist[1][0]-dist[0][0]>1) else None
                match=actor["initial"] if actor and not actor["replaced"] else 0 if actor else None
                if available!="eligible":
                    verdict={"absent":"phantom","merge":"duringMerge","replaced":"inherited"}[available]
                elif match is None or match in used:verdict="offset"
                elif match!=k:verdict="wrong"
                else:
                    verdict="correct"
                    if k in reappear[j]:
                        recovery[j].append(dict(slot=k,n=event["n"],delay=round(visible["sent"]-r["origin"]-reappear[j].pop(k),4)))
                        lost[j].pop(k,None)
                if match:
                    if available=="eligible" and k in lastId[j] and lastId[j][k]!=match:c["switches"]+=1
                    if available=="eligible":lastId[j][k]=match
                    used.add(match)
                c[verdict]+=1;labels.append([pred["state"],b,verdict])
            sets.append(labels)
        out.append(dict(n=event["n"],t=round(t,3),ms=round(draw["at"],3),serial=serial,delay=round(lat[-1],3),
            panel=panel,render=round(drawn[at]["at"]-at,3) if at in drawn else None,
            actors=[[a["initial"],a["x"],a["y"],a["style"],a["visible"],a["replaced"]] for a in actors],tracks=sets))
    for c in stats:
        assert c["eligible"]==sum(c[k] for k in ("correct","withheld","wrong","offset"))
        assert n*len(out)==sum(c[k] for k in ("eligible","merge","absent","replaced"))
    return dict(group=group,index=idx,size=row["size"],seed=r["seed"],w=w,h=h,side=side,count=n,reason=r["last"]["reason"],
        frames=len(r["frames"]),feedback=len(row["rows"]),bad=bad,cpu=r["audit"]["panelCpu"],memory=r["audit"]["workingDelta"]/1048576,
        delivery=dict(accepted=verdicts["accepted"],stale=verdicts["stale"],superseded=verdicts["superseded"],missing=verdicts["unacknowledged"],drawn=len(drawn),native=pct(native),paint=pct(painted)),
        delay=pct(lat),host=pct(work),interval=pct(np.diff(times).tolist()),stats=stats,recovery=recovery,rows=out)
def total(rs,j):
    q=collections.Counter();[q.update(t["stats"][j]) for t in rs]
    return {k:q[k] for k in ("eligible","correct","withheld","wrong","offset","switches","absent","phantom","merge","duringMerge","replaced","inherited","silent")}
if __name__=="__main__":
    name=sys.argv[1] if sys.argv[1:] else "all";inputs=read({"pilot":"pilot-policies","main":"first-policies","all":"policies"}[name]);runs=[assess(v) for v in inputs]
    main=[r for r in runs if r["group"]=="final"]
    for r in runs:print(r["group"],r["index"],r["size"],r["reason"],r["bad"],[(a["eligible"],a["correct"],a["wrong"],a["withheld"],a["inherited"],a["duringMerge"]) for a in r["stats"]])
    if name=="main":
        print("early diagnostics",[total(runs,j) for j in range(3)])
    if name=="all":
        assert len(main)==21 and len(runs)==36
        groups=[[total([r for r in main if r["index"]==k],j) for j in range(3)] for k in range(7)]
        totals=[total(main,j) for j in range(3)];print(totals)
        save("summary",dict(totals=totals,groups=groups,mainFrames=sum(r["feedback"] for r in main),bad=sum(r["bad"] for r in main)))
        save("results",runs)
