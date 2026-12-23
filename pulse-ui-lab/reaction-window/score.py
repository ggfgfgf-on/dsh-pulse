"""Score submissions against app timestamps and independently decoded frame ids."""
import collections,gzip,hashlib,json,sys
from pathlib import Path
import numpy as np
base=Path(__file__).resolve().parent
def read(n):return json.loads((base/(n+".json")).read_bytes())
def sha(s):return hashlib.sha256(s).hexdigest()
def save(n,data):
    f=base/(n+".json")
    if f.exists():assert read(n)==data,n
    else:
        with f.open("x",encoding="utf-8") as out:json.dump(data,out,ensure_ascii=False,indent=1,allow_nan=False)
def pct(values):return np.percentile(values,[50,95,100]).round(5).tolist() if values else [None]*3
cfg=read("plan");modes=cfg["methods"];durations=cfg["durations"]
def fetch(group):
    for rec in read(group+"-capture"):
        f=base/rec["file"];assert f.parent==base and f.name.startswith(group+"-") and f.suffix==".gz"
        b=f.read_bytes();assert sha(b)==rec["hash"];data=json.loads(gzip.decompress(b));r=data["run"]
        if not group.startswith("pilot"):assert data["lock"]==sha((base/("check-lock.json" if group=="check" else "live-lock.json")).read_bytes())
        for k in ["seed","size","method","variant"]:assert data[k]==rec[k]==r[k]
        yield r
def score(r,group):
    name=r["method"];variant=r["variant"];s=r["size"];o=r["origin"];truth=r["truth"];app=truth["receipts"];last=r["final"]
    assert [r["w"],r["h"]]==cfg["sizes"][s]==[truth["w"],truth["h"]]
    assert r["cpu"]["users"]==truth["inputs"]==truth["controls"]==r["late"]==r["other"]==0
    assert not r["drain"]["holding"] and not r["drain"]["users"] and not r["errors"]
    assert not last.get("actionable") and not last.get("identityVerified") and not last.get("region") and not last.get("uia")
    assert r["initial"]["status"]=="watching" and r["initial"]["frames"]>=1 and len(r["events"])<=cfg["seconds"]*120
    if name in ("rapid","quickCrop"):assert r["minimum"]==r["initial"]["intervalSettingMs"] and r["initial"]["requestedIntervalMs"]==4
    else:assert r["minimum"] is None
    pixels={p["acquired"]:p for p in r["samples"]};events=r["events"];paints={p["serial"]:p for p in truth["paints"]};schedule={e["token"]:e for e in truth["truth"]}
    assert len(pixels)==len(r["samples"]) and len(paints)==len(truth["paints"]) and len(schedule)==20
    assert all(a["serial"]==i+1 and a["begin"]<=a["submit"]<=a["at"] for i,a in enumerate(truth["paints"]))
    marks=collections.defaultdict(list);visual=collections.defaultdict(list);bad=unexpected=duplicates=foreign=wrong=0
    t0=-1;previous=None;stamps=[];reads=[];arrivals=[];flags={};events_by_ordinal={};prevmark=0
    for n,t in enumerate(events,1):
        a=t["acquired"];p=pixels[a];state=t["state"];serial=p["serial"];paint=paints.get(serial)
        assert a>t0 and t["ordinal"]==n and p["state"]==state and a<=t["ready"]<=t["sent"]<=t["received"]+.1
        assert t["edge"]==(previous=="absent" and state=="present");previous=state;t0=a
        assert not any(k in t for k in ("bytes","jpeg","serial","image","mark","pixels","region","title"))
        stamps.append(a-o);reads.append(t["ready"]-a);events_by_ordinal[n]=t
        if not p["valid"] or (serial and not paint):bad+=1;flags[n]=None;continue
        key=paint["mark"] if paint else 0;mode=paint["display"] if paint else 0
        if serial:arrivals.append(a-o-paint["at"])
        if p["seen"] and paint and p["seen"]==paint["ack"]:visual[p["seen"]].append(t["received"]-o)
        expected="present" if mode==1 else "ambiguous" if mode==4 else "absent"
        wrong+=int(state!=expected)
        if key and mode==1:marks[key].append(t)
        flags[n]=prevmark if variant==7 and state=="absent" else key
        prevmark=key if state=="present" else 0
    notices=r["notices"];accepted={};replies={m["seq"]:m for m in app};notified={};unverified=0
    assert len(replies)==len(app);assert all(m["seq"]<=len(notices) for m in app)
    for j,f in enumerate(notices,1):
        n=f["ordinal"];assert f["seq"]==j and n in events_by_ordinal
        t=events_by_ordinal[n];assert f["at"]>=t["received"]-.1 and (not r.get("revoke") or f["at"]<r["revoke"])
        key=flags[n];receipt=replies.get(j)
        if key is None:unverified+=1;continue
        if not key or schedule[key]["mode"]!=1:unexpected+=1;continue
        if key in notified:duplicates+=1;continue
        notified[key]=(f,t,receipt)
        if receipt and receipt["result"]=="marked":
            if receipt["current"]!=key:foreign+=1
            else:accepted[key]=receipt
    assert len(notified)+unexpected+unverified+duplicates==len(notices)
    assert not any(m["result"]=="duplicate" for m in app)
    if variant in (1,2):assert last["status"]==r["after"]=="inactive"
    else:assert last["rule"]["triggers"]==len(notices) and last["status"]=="ended",(name,variant,last)
    details=[]
    for key,e in schedule.items():
        if e["mode"]!=1:continue
        start=e["start"];end=e["end"];assert start<end
        matches=marks.get(key,[]);flag=notified.get(key);receipt=accepted.get(key);delay=roundtrip=done=receive=None
        timely=early=confirmed=False;steps=[];reason="miss"
        if flag:
            f,t,q=flag;time=f["at"]-o;delay=time-start;timely=start<=time<end;early=time<start
            ts=[o+start,t["acquired"],t["ready"],t["sent"],f["at"]];steps=[round(z-y,5) for y,z in zip(ts,ts[1:])]
            reason=q["result"] if q else "notice"
            if q:receive=q["received"]-start
            if receipt:
                done=receipt["done"]-start
                first=next((v for v in visual.get(f["seq"],[]) if v>=receipt["received"]),None)
                if first is not None:confirmed=True;roundtrip=first-start
        times=dict(wait=matches[0]["acquired"]-o-start if matches else None,delay=delay,receive=receive,markedMs=done,receiptMs=roundtrip)
        details.append(dict(token=key,span=e["span"],actual=round(end-start,5),seen=bool(matches),notified=bool(flag),timely=timely,early=early,
            late=bool(flag and not timely and not early),marked=bool(receipt),confirmed=confirmed,reason=reason,steps=steps,
            **{k:round(v,5) if v is not None else None for k,v in times.items()}))
    if variant==0:assert len(details)==16 and all(sum(t["span"]==d for t in details)==4 for d in durations)
    return dict(group=group,seed=r["seed"],size=s,method=name,variant=variant,minimum=r["minimum"],status=last["status"],reason=r["stop"]["reason"],
        n=len(details),details=details,frames=len(events),submitted=len(paints),skipped=events[-1]["skip"],signals=events[-1]["signals"],
        valid=len(events)-bad,bad=bad,wrong=wrong,unverified=unverified,unexpected=unexpected,duplicates=duplicates,foreign=foreign,
        appAccepted=sum(m["result"]=="marked" for m in app),gone=sum(m["result"]=="gone" for m in app),stale=sum(m["result"]=="stale" for m in app),
        firstValid=bool(pixels[events[0]["acquired"]]["valid"] and pixels[events[0]["acquired"]]["serial"]==0),
        notifications=len(notices),accepted=len(accepted),receipts=len(app),cooling=last.get("rule",{}).get("cooldownSkips",0),
        aged=last.get("rule",{}).get("oldFrames",0),conflicts=sum(v["state"]=="ambiguous" for v in events),
        cadence=pct(np.diff(stamps).tolist()),frameWait=pct(arrivals),capture=pct(reads),
        setup=r["initial"]["setupMs"],cpu=r["cpu"]["cpu"],memory=round(r["cpu"]["memory"]/1048576,4),handles=r["cpu"]["handles"])

def details(rows,spans=durations):return [e for r in rows for e in r["details"] if e["span"] in spans]
def measures(data):
    p={k:sum(int(v[k]) for v in data) for k in ("seen","notified","early","timely","late","marked","confirmed")}
    p.update(n=len(data),miss=len(data)-p["notified"])
    for k in ("actual","wait","delay","receive","markedMs","receiptMs"):p[k]=pct([e[k] for e in data if e[k] is not None])
    return p
def aggregate(rows):
    q={k:sum(v[k] for v in rows) for k in ("frames","submitted","skipped","signals","bad","wrong","unverified","unexpected","duplicates","foreign","notifications","accepted","receipts","appAccepted","gone","stale","cpu")}
    q.update(runs=len(rows),memory=pct([r["memory"] for r in rows]),setup=pct([r["setup"] for r in rows]),total=measures(details(rows)),
         short=measures(details(rows,[8,16])),longer=measures(details(rows,[33,66])),bins=[measures(details(rows,[d])) for d in durations])
    return q
def compute(groups):
    from_types=lambda rows:{m:aggregate([r for r in rows if r["method"]==m]) for m in modes}
    main=groups["first"]+groups["second"];assert len(main)==32
    data=from_types(main);batches={g:from_types(groups[g]) for g in ("first","second")}
    sizes=[from_types([r for r in main if r["size"]==i]) for i in range(4)]
    for m in modes:assert data[m]["runs"]==8 and data[m]["total"]["n"]==128
    gate={}
    for new,old in [("rapid","direct"),("quickCrop","crop")]:
        gate[new]=dict(short=all(batch[new]["short"]["timely"]>batch[old]["short"]["timely"] for batch in batches.values()),
             longer=data[new]["longer"]["timely"]>=data[old]["longer"]["timely"],verified=data[new]["total"]["confirmed"]>=data[old]["total"]["confirmed"],
             clean=not any(data[new][k] for k in ("unexpected","duplicates","foreign","unverified")))
    return dict(methods=data,batches=batches,sizes=sizes,gates=gate)
if __name__=="__main__":
    selected=sys.argv[1:] or ["first","second","guard"]
    groups={key:[score(r,key) for r in fetch(key)] for key in selected}
    for key,group in groups.items():
        print(key,[(v["method"],v["size"],v["variant"],v["frames"],v["notifications"],v["accepted"],v["bad"],v["wrong"],v["unexpected"]) for v in group])
    if "first" in groups and "second" in groups:
        report=compute(groups)
        for k,v in report["methods"].items():print(k,v["total"],v["short"]["timely"],v["longer"]["timely"],v["cpu"],v["bad"])
        print(report["gates"])
        if not sys.argv[1:]:save("summary",report);save("results",groups)
    if selected==["check"]:
        assert len(groups["check"])==16
        for m in modes:
            subset=[r for r in groups["check"] if r["method"]==m]
            for v in [0,5]:
                data=aggregate([r for r in subset if r["variant"]==v]);print(m,v,data["total"]["timely"],data["total"]["confirmed"],data["wrong"],data["bad"],data["unexpected"],data["unverified"])
        save("check-results",groups["check"])
