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
cfg=read("plan");chosen=read("choices");modes=list(chosen["strategies"]);durations=cfg["spans"]
def fetch(group):
    for rec in read(group+"-capture"):
        f=base/rec["file"];assert f.parent==base and f.name.startswith(group+"-") and f.suffix==".gz"
        b=f.read_bytes();assert sha(b)==rec["hash"];data=json.loads(gzip.decompress(b));r=data["run"]
        if not group.startswith("pilot"):assert data["lock"]==sha((base/("check-lock.json" if group=="check" else "live-lock.json")).read_bytes())
        for k in ["seed","size","method","variant"]:assert data[k]==rec[k]==r[k]
        yield r
def score(r,group):
    name=r["method"];variant=r["variant"];size=r["size"];events=r["events"];notices=r["notices"];reason=r["stop"]["reason"]
    assert r["late"]==r["other"]==0
    assert r["seed"]==cfg["seeds"]["pilot" if group.startswith("pilot") else group]+r["size"]
    assert r["recommended"]==[p for p,alias in chosen["aliases"].items() if alias==name]
    if variant==5:assert [e["message"] for e in r["errors"]]==["sampleGeometry"]
    else:assert not r["errors"]
    if "unavailable" in r:
        assert not events and not notices and not r["samples"],(name,reason)
        return dict(group=group,seed=r["seed"],method=name,size=size,variant=variant,reason=reason,frames=0,details=[],negative=[],
            notifications=0,accepted=0,wrong=0,bad=0,unknown=0,rejected=0,refused=True,expected=reason=={4:"sampleReference",5:"sampleGeometry"}.get(variant))
    o=r["origin"];app=r["truth"];final=r["final"];readings=app["receipts"];rule=r["rule"]
    assert cfg["sizes"][size]==[app["w"],app["h"]]==[r["w"],r["h"]]
    assert r["reused"] and rule["target"]=="示范图案";pattern=rule["pattern"];refs=len(pattern["refs"])
    assert refs==2 and pattern["radius"]==cfg["radius"]
    assert pattern["evidence"]=="both"
    auto=pattern.get("adaptive");setting=chosen["strategies"][name]
    assert r["rule"].get("contextProfile")== (name if name in cfg["profiles"] else None)
    context=final.get("rule",{}).get("context")
    if variant not in (1,2,3):
        assert bool(context)==(name in cfg["profiles"])
        if context:assert context["profile"]==name and context["initial"]==setting["budgetMs"] and context["budgetMs"]==final["rule"]["budgetMs"]
    assert auto==(setting if setting and "budgetMs" in setting else None)
    if name=="review":assert pattern["review"]==dict(withinMs=cfg["withinMs"],recover=True)
    else:assert not pattern.get("review")
    assert app["inputs"]==app["controls"]==r["cpu"]["users"]==r["drain"]["users"]==0 and not r["drain"]["holding"]
    assert not final.get("region") and not final.get("actionable") and not final.get("identityVerified") and not final.get("uia")
    assert r["initial"]["frames"]>=1 and r["initial"]["status"]=="watching" and r["minimum"]==r["initial"]["intervalSettingMs"]
    assert r["initial"]["requestedIntervalMs"]==4 and len(events)<=120*cfg["seconds"]
    pixels={p["acquired"]:p for p in r["samples"]};paints={p["serial"]:p for p in app["paints"]};truth={q["token"]:q for q in app["truth"]}
    assert len(pixels)==len(r["samples"]) and len(paints)==len(app["paints"]) and len(truth)==24
    assert all(p["serial"]==i+1 and p["begin"]<=p["submit"]<=p["at"] for i,p in enumerate(app["paints"]))
    flag={};hits={};noise={};first={};seen=collections.defaultdict(list);visual=collections.defaultdict(list);uncertain=[]
    bad=diff=unknown=duplicate=foreign=qualityWrong=flat=changed=0;last=-1;armed=False;marks=[];cost=[];reads=[];stateCounts=collections.Counter()
    for n,t in enumerate(events,1):
        a=t["acquired"];px=pixels[a];st=t["state"];other=t.get("other");quality=t.get("quality","ok")
        assert t["ordinal"]==n and a>last and a<=t["ready"]<=t["sent"]<=t["received"]+.1 and px["state"]==st
        assert ("quality" in t)==bool(refs) and "other" not in t
        assert bool(auto)==("grade" in t)
        if auto:assert t["grade"] in (("strong","normal") if st=="present" else ("other","partial") if st=="ambiguous" and not t.get("rejectedBy") else ("other",))
        assert not any(k in t for k in ("pixels","serial","mark","ack","jpeg","image","region","bits","box","patches","detail","chroma","transitions"))
        assert t["edge"]==(armed and st=="present");armed=st=="absent" and quality=="ok";last=a
        flat+=int(quality=="flat");changed+=int(quality=="changed");stateCounts[st]+=1
        marks.append(a-o);reads.append(t["ready"]-a);cost.append(t["sent"]-t["ready"])
        serial=px["serial"];p=paints.get(serial);flag[n]=None
        if not px["valid"] or serial and not p:bad+=1;continue
        key=p["mark"] if p else 0;mode=p["display"] if p else 0
        if p and px["seen"] and p["ack"]==px["seen"]:visual[px["seen"]].append(t["received"]-o)
        wanted="changed" if mode in (5,6) or mode==7 and p["changed"] else "ok"
        qualityWrong+=int(quality!=wanted)
        if quality=="ok" and (mode==0 or mode==1):diff+=int((st=="present")!=(mode==1))
        if key:seen[key].append((mode,quality,st,t.get("rejectedBy")))
        if key and mode in (1,):first.setdefault(key,t)
        flag[n]=(key,mode)
    replies={q["seq"]:q for q in readings};assert len(replies)==len(readings) and all(0<k<=len(notices) for k in replies)
    for i,f in enumerate(notices,1):
        n=f["ordinal"];t=events[n-1];assert i==f["seq"] and f["at"]>=t["received"]-.1 and f["at"]<r.get("revoke",float("inf"))
        a=flag[n];receipt=replies.get(i)
        assert f["route"] in ("direct","review","recovered","multi") if auto else f["route"] is None
        if f["route"]=="direct":assert t["grade"]=="strong" and t["quality"]=="ok"
        if not a or not a[0] or a[1]==0:
            unknown+=1;uncertain.append(dict(ordinal=n,reason="unreadable" if not a else "no-target",reply=receipt and receipt["result"]));continue
        key,mode=a;q=truth[key];valid=q["mode"] in (1,) and mode==q["mode"]
        bucket=hits if valid else noise
        if key in bucket:duplicate+=1;continue
        bucket[key]=(f,t,receipt)
        if receipt and receipt["result"]=="marked" and (not valid or receipt["current"]!=key):foreign+=1
    assert len(hits)+len(noise)+unknown+duplicate==len(notices)
    if refs:
        assert all((t["quality"]=="ok")== (t["refMask"]==0) and 0<=t["refMask"]<1<<refs for t in events)
        if variant not in (1,2,3):assert final["rule"]["referenceRejects"]==[sum(int(bool(t["refMask"]&(1<<idx))) for t in events[:final["frames"]]) for idx in range(refs)]
    if variant in (1,2,3):assert final["status"]==r["after"]=="inactive"
    else:
        assert final["status"]=="ended" and final["rule"]["triggers"]==len(notices),(group,name,variant,final)
        assert final["rule"].get("rejectedFrames",0)==sum(t.get("quality","ok")!="ok" for t in events[:final["frames"]])
        if auto:
            paths=collections.Counter(x["route"] for x in notices);stat=final["rule"]
            assert stat["single"]==paths["direct"] and stat["reviewed"]==len(notices)-paths["direct"]
            assert stat["multiRecovered"]==paths["multi"] and stat["recovered"]==paths["multi"]+paths["recovered"]
        for feature in ("color","edge"):assert final["rule"].get(feature+"Rejects",0)==sum(t.get("rejectedBy") in (feature,"both") for t in events[:final["frames"]])
    details=[];negative=[]
    for key,e in truth.items():
        start=e["start"];end=e["end"];assert end>start
        if e["mode"] not in (1,):
            evidence=seen[key];report=noise.get(key)
            negative.append(dict(token=key,mode=e["mode"],changedMs=round(e["changedMs"],4),frames=len(evidence),
                route=report[0]["route"] if report else None,
                color=sum(v in ("color","both") for _,_,_,v in evidence),edges=sum(v in ("edge","both") for _,_,_,v in evidence),
                veto=sum(q!="ok" for _,q,_,_ in evidence),fired=bool(report),reply=(report[2] or {}).get("result") if report else None));continue
        hit=hits.get(key);early=timely=marked=confirmed=False;delay=arrive=done=readback=None;reason="miss"
        if hit:
            f,t,receipt=hit;sent=f["at"]-o;delay=sent-start;timely=start<=sent<end;early=sent<start
            if receipt:
                reason=receipt["result"];arrive=receipt["received"]-start
                if reason=="marked" and receipt["current"]==key:
                    marked=True;done=receipt["done"]-start
                    v=next((x for x in visual.get(f["seq"],[]) if x>=receipt["received"]),None)
                    if v is not None:confirmed=True;readback=v-start
            else:reason="no-receipt"
        times=dict(wait=first[key]["acquired"]-o-start if key in first else None,delay=delay,receive=arrive,markedMs=done,receiptMs=readback)
        issue="confirmed" if confirmed else "noFrame" if key not in first else "noNotice" if not hit else "late" if not timely else "notMarked" if not marked else "noReadback"
        details.append(dict(issue=issue,token=key,shift=e["shift"],dx=e["dx"],dy=e["dy"],span=e["span"],actual=round(end-start,5),seen=key in first,notified=bool(hit),
            prelude=e["prelude"],partialMs=round(e["partialMs"],4),unclear=sum(phase==10 and st=="ambiguous" for phase,_,st,_ in seen[key]),
            route=hit[0]["route"] if hit else None,ordinal=hit[0]["ordinal"] if hit else None,
            present=sum(phase==1 and st=="present" for phase,_,st,_ in seen[key]),
            early=early,timely=timely,late=bool(hit and not timely and not early),marked=marked,confirmed=confirmed,reason=reason,
            **{k:round(x,5) if x is not None else None for k,x in times.items()}))
    if variant==0:
        assert len(details)==16 and len(negative)==8
        assert sorted(t["mode"] for t in negative)==list(range(2,10))
        for e in details:assert e["prelude"]==((9 if e["span"]<40 else 22) if e["shift"]==2 else 0)
        assert sorted((t["span"],t["shift"]) for t in details)==sorted((ms,d) for ms in durations for d in cfg["shifts"])
    return dict(group=group,seed=r["seed"],size=size,method=name,variant=variant,status=final["status"],reason=r["stop"]["reason"],refused=False,
        context=context,losses=dict(collections.Counter(t["issue"] for t in details)),
        ambiguous=stateCounts["ambiguous"],screened=sum(t["screened"] for t in events),
        single=sum(m["route"]=="direct" for m in notices),reviewed=sum(m["route"] in ("review","recovered","multi") for m in notices),
        multi=sum(m["route"]=="multi" for m in notices),limit=final.get("rule",{}).get("limitHits",0),
        recovered=final.get("rule",{}).get("recovered",0),interrupted=final.get("rule",{}).get("interrupted",0),
        color=final.get("rule",{}).get("colorRejects",0),edge=final.get("rule",{}).get("edgeRejects",0),
        frames=len(events),bad=bad,wrong=diff,guardDiff=qualityWrong,flat=flat,changed=changed,unknown=unknown,unexpected=len(noise),
        notifications=len(notices),duplicate=duplicate,foreign=foreign,accepted=sum(t["result"]=="marked" for t in readings),
        rejected=sum(t["result"]=="rejected" for t in readings),skipped=events[-1]["skip"],firstValid=pixels[events[0]["acquired"]]["valid"],
        cpu=r["cpu"]["cpu"],memory=round(r["cpu"]["memory"]/1048576,4),setup=r["initial"]["setupMs"],capture=pct(reads),
        processing=pct(cost),cadence=pct(np.diff(marks).tolist()),timeouts=final.get("rule",{}).get("timeouts",0),
        gaps=final.get("rule",{}).get("gapResets",0),details=details,negative=negative,uncertain=uncertain)

def details(rows,spans=durations):return [e for r in rows for e in r["details"] if e["span"] in spans]
def measures(data):
    p={k:sum(int(v[k]) for v in data) for k in ("seen","notified","early","timely","late","marked","confirmed")}
    p.update(n=len(data),miss=len(data)-p["notified"])
    for k in ("actual","wait","delay","receive","markedMs","receiptMs"):p[k]=pct([e[k] for e in data if e[k] is not None])
    return p
def aggregate(rows):
    q={k:sum(r[k] for r in rows) for k in ("frames","skipped","ambiguous","single","reviewed","multi","limit","color","edge","recovered","interrupted","bad","wrong","guardDiff","flat","changed","unknown","unexpected","notifications","duplicate","foreign","accepted","rejected","cpu")}
    q.update(runs=len(rows),memory=pct([r["memory"] for r in rows]),setup=pct([r["setup"] for r in rows]),total=measures(details(rows)),
        short=measures(details(rows,[16,33])),longer=measures(details(rows,[66,100])),bins=[measures(details(rows,[d])) for d in durations],
        shifts=[measures([e for e in details(rows) if e["shift"]==d]) for d in cfg["shifts"]],
        moved=measures([e for e in details(rows) if e["shift"]>0]),
        negatives=[sum(e["fired"] for r in rows for e in r["negative"] if e["mode"]==mode) for mode in range(2,10)])
    q["losses"]={k:sum(x["issue"]==k for r in rows for x in r["details"]) for k in ("noFrame","noNotice","late","notMarked","noReadback","confirmed")}
    assert sum(q["losses"].values())==16*len(rows)
    return q
def compute(groups):
    compare=lambda rs:{m:aggregate([r for r in rs if r["method"]==m]) for m in modes}
    main=groups["first"]+groups["second"]+groups["drift"];assert len(main)==9*len(modes)
    totals=compare(main);batches={g:compare(groups[g]) for g in ("first","second","drift")};sizes=[compare([r for r in main if r["size"]==s]) for s in range(3)]
    for k in modes:assert totals[k]["runs"]==9 and totals[k]["total"]["n"]==144
    return dict(methods=totals,batches=batches,sizes=sizes)
if __name__=="__main__":
    selected=sys.argv[1:] or ["first","second","drift","guard"]
    groups={g:[score(v,g) for v in fetch(g)] for g in selected}
    for group,rows in groups.items():print(group,[(v["method"],v["size"],v["variant"],v["frames"],v["notifications"],v["accepted"],v["bad"],v["wrong"],v["unknown"]) for v in rows])
    if all(k in groups for k in ("first","second","drift")):
        report=compute(groups)
        for m,q in report["methods"].items():print(m,q["total"]["timely"],q["total"]["confirmed"],q["unexpected"],q["unknown"],q["negatives"],q["cpu"])
        if not sys.argv[1:]:save("summary",report);save("results",groups)
    if selected==["check"]:save("check-results",groups["check"])
