"""Verify decisions with the published, de-identified projection and replay the exact source frames."""
import sys,json,hashlib,gzip,collections
from pathlib import Path
base=Path(__file__).resolve().parent
def get(n):return json.loads((base/(n+".json")).read_bytes())
def write(n,value):
    dest=base/(n+".json")
    if dest.exists():assert get(n)==value,n
    else:
        with dest.open("x",encoding="utf8") as f:json.dump(value,f,indent=1,allow_nan=False)

def overlap(a,b):
    x,y,c,d=a;l,t,r,g=b
    shared=max(0,min(c,r)-max(x,l))*max(0,min(d,g)-max(y,t))
    return shared/((c-x)*(d-y)+(r-l)*(g-t)-shared)>=.45

def simulate(r,with_record,return_frames=False):
    current_box=None;strict=r["seed"]>=38500
    events=r["events"][:r["final"].get("frames",len(r["events"]))];origin=r["origin"]
    snapshots={x["at"]:x for x in r["records"]};assert len(snapshots)==len(r["records"])
    index={x["acquired"]:x for x in r["samples"]};paints={x["serial"]:x for x in r["truth"]["paints"]};plans={x["token"]:x for x in r["truth"]["truth"]}
    opened=False;start=None;seen=None;phase=0;held=False;used=False;reference=None;firstFinal=None;endType=None;prior=0;priorStamp=None;fires=[];frames=[];usedSnapshots=set();stats=collections.Counter()
    def reset(arm=False):
        nonlocal opened,start,seen,phase,held,used,reference,firstFinal,endType,current_box
        current_box=None
        opened=arm;start=None;seen=None;phase=0;held=used=False;reference=None;firstFinal=endType=None
    for e in events:
        if e["received"]>=r.get("revoke",float("inf")):break
        stamp=e["stamp"];point=min(stamp,e["acquired"]);s=e["stage"];gap=e["skip"]!=prior;prior=e["skip"]
        assert priorStamp is None or stamp>priorStamp;priorStamp=stamp
        px=index[e["acquired"]];d=paints.get(px["serial"]) if px["valid"] else None
        needed=phase>0 or (opened and s==1);reason="idle";changed=False
        if with_record and needed:
            if strict and s:current_box=e["hitBox"]
            snap=snapshots.get(point);reason="unknown";usedSnapshots.add(point)
            until=max(stamp,e["acquired"]) if strict else e["acquired"]
            if snap and snap["complete"] and origin<=snap["start"]<=point and snap["through"]>=until and snap["through"]-point<=40:
                matches=[q for q in snap["views"] if not strict or current_box and overlap(q[4],current_box)]
                if len(matches)>1:reason="ambiguous"
                elif len(matches)==1:
                    row=matches[0][:4]
                    if reference is None:reference=row;reason="bound"
                    elif reference==row:reason="same"
                    else:reason="changed"
            changed=reason not in ("bound","same");stats[reason]+=1
        fire=False;why="waiting"
        if gap or changed or e["quality"]!="ok" or e.get("travel")=="jump" or e.get("rejectedBy") or (not s and e["state"]!="absent") or e["received"]-point>=120:
            why=reason if changed else "gap" if gap else "reference" if e["quality"]!="ok" else "jump" if e.get("travel")=="jump" else "uncertain";reset()
        elif start is not None and stamp-start>180:reset(not s);why="expired"
        elif not s:
            if phase and endType is None and (held or not used) and stamp-seen<=48:held=True;used=True;why="hidden"
            else:reset(True);why="armed"
        elif opened:
            if held and (s!=phase or stamp-seen>48):reset();why="resumeFailed"
            elif s<=2 and (endType is not None or s not in (phase,phase+1)):reset();why="order"
            elif s<=2:
                if start is None:start=stamp
                held=False;phase=s;seen=stamp;why="stage"
            elif phase!=2 or (endType is not None and endType!=s):reset();why="order"
            elif endType is None:firstFinal=stamp;endType=s;why="verify"
            elif stamp-firstFinal>=4:
                target=d["mark"] if d and d["display"] else 0;job=plans.get(target);good=job and job["mode"]==1 and d["display"]==job["terminal"]
                fires.append(dict(n=e["ordinal"],token=target,correct=bool(good),route="primary" if s==3 else "alternative"));reset();why="fired";fire=True
            else:why="verify"
        if return_frames:frames.append(dict(n=e["ordinal"],at=stamp-origin,stage=s,state=e["state"],travel=e.get("travel"),evidence=reason,quality=e["quality"],gap=gap,why=why,fire=fire,token=d["mark"] if d else None,phase=d["display"] if d else None))
    return fires,frames,dict(stats)

def check(r):
    linked=r["method"]=="record";fires,frames,stats=simulate(r,linked,True)
    actual=[(n["ordinal"],n["route"]) for n in r["notices"]];expected=[(n["n"],n["route"]) for n in fires]
    assert expected==actual,(r["seed"],r["method"],r["variant"],expected,actual,stats,r["final"].get("rule",{}).get("association"))
    if linked and not r.get("revoke"):
        for key in ("bound","unknown","changed","ambiguous"):assert stats.get(key,0)==r["final"]["rule"]["association"][key],(r["seed"],key,stats,r["final"]["rule"]["association"])
    return fires,frames,stats

if __name__=="__main__":
    groups=sys.argv[1:] or ["vfixed","vmove","vhide","check"];main=[];windows=[]
    for g in groups:
        for rec in get(g+"-capture"):
            b=(base/rec["file"]).read_bytes();assert hashlib.sha256(b).hexdigest()==rec["hash"];r=json.loads(gzip.decompress(b))["run"]
            if r.get("unavailable"):continue
            fires,frames,stats=check(r);clips=[];ref=r["method"]=="record"
            raw=simulate(r,False)[0] if ref else fires
            ids=lambda values:{x["token"] for x in values if x["token"]}
            for e in r["truth"]["truth"]:
                rows=[dict(x,at=round(x["at"]-e["start"],4)) for x in frames if e["start"]-e["partialMs"]-18<=x["at"]<e["end"]+10]
                clips.append(dict(token=e["token"],mode=e["mode"],eligible=e["eligible"],visual=e["token"] in ids(raw),fired=e["token"] in ids(fires),rows=rows))
            windows.append(dict(group=g.removeprefix("v"),seed=r["seed"],size=r["size"],variant=r["variant"],method=r["method"],clips=clips))
            if ref and g in ("vfixed","vmove","vhide"):
                target=lambda seq:sum(x["correct"] for x in seq);noise=lambda seq:{x["token"] for x in seq if not x["correct"] and x["token"]}
                main.append(dict(group=g.removeprefix("v"),seed=r["seed"],raw=target(raw),checked=target(fires),visualNoise=len(noise(raw)),recordNoise=len(noise(fires)),extraNoise=len(noise(fires)-noise(raw)),unknown=sum(not x["token"] for x in fires)))
    if not sys.argv[1:]:
        assert len(windows)==45 and len(main)==9;write("counterfactual",dict(main=main,windows=windows))
    print(len(windows),"windows",len(main),"record pairs",sum(len(c["rows"]) for w in windows for c in w["clips"]),"frame records")
