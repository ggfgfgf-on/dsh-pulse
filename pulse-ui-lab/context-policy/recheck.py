"""Independently replay accepted state transitions and cross-check every marked receipt."""
from pathlib import Path
import json,gzip,hashlib,sys,shutil,subprocess,tempfile,collections
base=Path(__file__).resolve().parent
def read(name):return json.loads((base/(name+".json")).read_bytes())
def digest(b):return hashlib.sha256(b).hexdigest()
prior=read("capture-version");log={}
history=read("history");frozen=read("choices");assert history["source"]==read("plan")["history"];simulated=read("shadow")["windows"]
assert digest((base/"../../dsh-pulse/authoring/context-policy.json").read_bytes())==frozen["model"]
assert digest((base/"fit.mjs").read_bytes())==frozen["fit"] and digest((base/"plan.json").read_bytes())==frozen["plan"]
assert frozen["protocol"]==digest((base/"PROTOCOL.zh.md").read_bytes()) and len(history["records"])==42
for lock in ("live-lock","check-lock"):
    for file,expected in read(lock).items():
        data=("\n".join(prior[file])+"\n").encode() if lock=="live-lock" else (base/file).read_bytes()
        assert digest(data)==expected,(lock,file)

def check_context(events,r,profile,raw=False):
    import statistics,math
    def quant(x):return math.floor(x*1000+.5)/1000
    def block(a,initial):
        gaps=[t["stamp"]-s["stamp"] for s,t in zip(a,a[1:])][2 if initial else 0:]
        mid=statistics.median(gaps);deviation=statistics.median(abs(t-mid) for t in gaps)
        return dict(spacingMs=quant(mid),madMs=quant(deviation),regular=all(4<=x<=30 for x in gaps),
            nativeMs=quant(statistics.median(t["sent"]-min(t["acquired"],t["stamp"]) for t in a)))
    initial=read("plan")["baselines"][profile];env=dict(profile=profile,initial=initial,opening=None,cell=None,selected=None,budgetMs=initial,reason="warming",revertedAt=None)
    before=0;drift=0;previous=None;timeline=[];done=False
    for i,e in enumerate(events,1):
        if done:timeline.append(initial);continue
        flag=None;gap=e["skip"]!=before;before=e["skip"];age=e["received"]-min(e["acquired"],e["stamp"])
        if gap:flag="gap"
        elif age>=120:flag="stale"
        elif previous is not None and e["stamp"]<=previous:flag="clock"
        elif i<=13 and (e["quality"]!="ok" or e["state"]!="absent" or e.get("rejectedBy")):flag="interference"
        elif i==13:
            opening=block(events[:i],True);env["opening"]=opening;d=opening["spacingMs"];c=opening["nativeMs"]
            if not opening["regular"] or opening["madMs"]>4.5 or not 10<=d<=18.75 or not .45<=c<=6:flag="range"
            else:
                env["cell"]="slow" if d>=14.5 else "light" if c<1.6 else "medium" if c<3.15 else "heavy"
                v=history["fitted"][profile][env["cell"]];env["budgetMs"]=v["best" if raw else "budgetMs"]
                env["reason"]=("same" if env["budgetMs"]==initial else "selected") if raw else v["reason"]
                if env["reason"]=="selected":env["selected"]=env["budgetMs"]
        elif i%13==0:
            q=block(events[i-13:i],False)
            unstable=abs(q["spacingMs"]-d)>3 or abs(q["nativeMs"]-c)>2.5 or q["madMs"]>4.5
            drift=drift+1 if unstable else 0
            if drift>=2:flag="drift"
        if flag:
            done=True;env["budgetMs"]=initial
            if env["cell"] and env["selected"] is None:env["observedStop"]=dict(frame=i,reason=flag)
            else:
                env["reason"]=flag
                if env["selected"] is not None:env["revertedAt"]=i
        previous=e["stamp"];timeline.append(env["budgetMs"])
    return env,timeline

def verify(r,group):
    events=r["events"];notices=r["notices"];variant=r["variant"];rule=r["rule"]
    assert r["reused"] and r["rule"]["target"]=="示范图案"
    choice=read("choices");setting=choice["strategies"][r["method"]]
    assert r["recommended"]==[k for k,v in choice["aliases"].items() if v==r["method"]]
    assert (rule["pattern"].get("adaptive") or rule["pattern"].get("review"))==setting
    assert r["seed"] not in set(row["seed"] for row in history["records"])
    if variant in (4,5):
        assert r["stop"]["reason"]==("sampleReference" if variant==4 else "sampleGeometry") and not events and not notices
        assert not r["drain"]["holding"] and not r["drain"]["users"]
        return dict(signals=0,confirmed=0,timely=0,marked=0,refused=1)
    truth=r["truth"];plans={x["token"]:x for x in truth["truth"]};paints={x["serial"]:x for x in truth["paints"]}
    at={x["acquired"]:x for x in r["samples"]};notified={x["seq"]:x for x in notices};o=r["origin"]
    assert not any((r["cpu"]["users"],truth["inputs"],truth["controls"],r["late"],r["other"]))
    assert len(notified)==len(notices) and all(a["at"]<r.get("revoke",float("inf")) for a in notices)
    if variant in (1,2,3):assert r["after"]=="inactive"
    adaptive=rule["pattern"].get("adaptive")
    active=events[:r["final"].get("frames",len(events))]
    profile=rule.get("contextProfile");assert profile==(r["method"] if r["recommended"] else None)
    schedule=[adaptive["budgetMs"]]*len(active)
    if profile and variant not in (1,2,3):
        context,schedule=check_context(active,r,profile)
        assert context==r["final"]["rule"]["context"],(r["method"],r["seed"],context,r["final"]["rule"]["context"])
    if group in ("first","second","drift"):
        case=next(q for q in simulated if q["method"]==r["method"] and q["seed"]==r["seed"])
        for name,results in case["results"].items():
            for mode in ("guarded","candidate"):
                expected,_=check_context(active,r,name,mode=="candidate")
                assert expected==results[mode]["context"],(r["seed"],name,mode,expected,results[mode]["context"])
    if adaptive:
        import statistics
        paths=[];seq=[];recent=[];last=None;baseline=[];pending=[];partial=[];previous=0
        for e in events[:r["final"].get("frames",len(events))]:
            if e["received"]>=r.get("revoke",float("inf")):continue
            dropped=previous!=e["skip"];previous=e["skip"];stamp=e["stamp"];age=e["received"]-min(e["acquired"],stamp)
            cost=e["sent"]-min(e["acquired"],stamp);st=e["state"];grade=e["grade"]
            invalid=age>=rule.get("maxAgeMs",120) or e["quality"]!="ok" or e.get("rejectedBy") or st=="boundary"
            predicted=statistics.median(recent) if len(recent)==5 else None
            if predicted is not None and sum(abs(v-predicted)<=4.5 for v in recent)<4:predicted=None
            if last is None or dropped or invalid or not 4<=stamp-last<=30:recent=[]
            else:recent=(recent+[stamp-last])[-5:]
            last=stamp
            if dropped or invalid:baseline=[];pending=[];partial=[]
            if invalid:continue
            if st=="absent":
                baseline=(baseline[-1:]+[stamp] if baseline and stamp-baseline[-1]<=24 and not partial and not pending else [stamp]);pending=[];partial=[];continue
            if not baseline:continue
            elapsed=stamp-(partial or pending or baseline[-1:])[0]
            if elapsed>adaptive["withinMs"]:baseline=[];continue
            if st=="ambiguous":
                if grade=="partial" and not pending and len(partial)<adaptive["maxUncertain"]:partial.append(stamp)
                else:baseline=[]
                continue
            assert st=="present"
            budget=schedule[e["ordinal"]-1]
            direct=not pending and not partial and grade=="strong" and len(baseline)==2 and stamp-baseline[-1]<=24 and predicted is not None and max(age,cost)<budget<cost+predicted
            pending.append(stamp)
            if not direct and stamp-pending[0]<4:continue
            paths.append("direct" if direct else "multi" if len(partial)>1 else "recovered" if partial else "review")
            seq.append(e["ordinal"]);baseline=[];pending=[];partial=[]
        assert paths==[q["route"] for q in notices],(group,r["seed"],variant,paths)
        revived=sum(v in ("recovered","multi") for v in paths)
    else:
        armed=False;previous=0;seq=[];pending=[];review=rule["pattern"].get("review");revived=0;waiting=None;absent=None
        for e in events[:r["final"].get("frames",len(events))]:
            if e["received"]>=r.get("revoke",float("inf")):continue
            gap=e["skip"]!=previous;previous=e["skip"]
            if gap:armed=False;pending=[];waiting=None
            st=e["state"];stamp=e["stamp"];age=e["received"]-min(e["stamp"],e["acquired"])
            if e["quality"]!="ok" or e.get("rejectedBy") or age>=120 or st=="boundary":
                armed=False;pending=[];waiting=None;continue
            if st=="absent":armed=True;absent=stamp;pending=[];waiting=None;continue
            if not armed:continue
            if st=="ambiguous":
                if review and review["recover"] and not pending and waiting is None and 0<stamp-absent<=review["withinMs"]:waiting=stamp
                else:armed=False;pending=[];waiting=None
                continue
            if review:
                pending.append(stamp)
                if stamp-(waiting if waiting is not None else pending[0])>review["withinMs"]:
                    armed=False;pending=[];waiting=None;continue
                if len(pending)<2 or stamp-pending[0]<4:continue
                revived+=int(waiting is not None)
            seq.append(e["ordinal"]);armed=False;pending=[];waiting=None
    assert seq==[n["ordinal"] for n in notices],(group,r["seed"],variant,seq)
    if variant not in (1,2,3):assert revived==r["final"]["rule"].get("recovered",0)
    accepted=set();paired=set();timely=0;valid=0;unknown=0;unexpected=0;confirmed=0
    for n in notices:
        e=events[n["ordinal"]-1];px=at[e["acquired"]];p=paints.get(px["serial"])
        if not px["valid"] or not p or not p["mark"] or not p["display"]:unknown+=1;continue
        a=plans[p["mark"]]
        if a["mode"]!=p["display"] or a["mode"] not in (1,):unexpected+=1;continue
        valid+=1;timely+=int(a["start"]<=n["at"]-o<a["end"])
    for ack in truth["receipts"]:
        code=ack["seq"];e=events[notified[code]["ordinal"]-1];px=at[e["acquired"]];p=paints.get(px["serial"])
        assert ack["result"] in ("marked","gone","rejected","stale")
        if ack["result"]!="marked":continue
        key=ack["current"];assert key not in accepted and plans[key]["mode"] in (1,);accepted.add(key)
        a=plans[key];assert a["start"]<=ack["received"]<=ack["done"]<a["end"]
        if not px["valid"] or not p or p["mark"]!=key or p["display"]!=a["mode"]:continue
        paired.add(key)
        if any(t["valid"] and t["seen"]==code and paints.get(t["serial"],{}).get("ack")==code and t["acquired"]-o>=ack["received"] for t in r["samples"]):confirmed+=1
    return dict(frames=len(events),signals=len(notices),notified=valid,timely=timely,marked=len(accepted),confirmed=confirmed,
        unexpected=unexpected,unknown=unknown,rejected=sum(t["result"]=="rejected" for t in truth["receipts"]),
        firstValid=int(r["samples"][0]["valid"]),skips=events[-1]["skip"])

with tempfile.TemporaryDirectory(prefix="pulse36-verify-") as tmp:
    root=Path(tmp)
    for name in ["score.py","paired.py","choices.json","shadow.json","plan.json","live-lock.json","check-lock.json"]:shutil.copy2(base/name,root)
    groups=read("results");groups["check"]=read("check-results")
    for key in ("first","second","drift","guard","check"):
        group=read(key+"-capture");shutil.copy2(base/(key+"-capture.json"),root);totals=collections.Counter()
        train=read(key+"-training");assert train["explicitDetail"] and train["flatRejected"] and train["selected"]==3 and train["pickIds"]==[1,2,3,4]
        for rec,scored in zip(group,groups[key],strict=True):
            f=base/rec["file"];assert f.parent==base and f.suffix==".gz" and f.name.startswith(key+"-")
            contents=f.read_bytes();assert digest(contents)==rec["hash"];shutil.copy2(f,root)
            run=json.loads(gzip.decompress(contents))["run"];d=verify(run,key)
            spec=run["rule"]["pattern"];assert spec["sample"]==train["keys"][0] and spec["refs"]==train["keys"][1:1+len(spec["refs"])]
            assert all("bits" not in t and "region" not in t and "box" not in t and "detail" not in t and "chroma" not in t for t in run["events"])
            assert d.get("unknown",0)==scored["unknown"] and d.get("unexpected",0)==scored.get("unexpected",0)
            assert d["signals"]==scored["notifications"] and d["marked"]==scored["accepted"]
            assert d["confirmed"]==sum(q["confirmed"] for q in scored["details"])
            assert d["timely"]==sum(q["timely"] for q in scored["details"])
            if key in ("first","second","drift"):
                assert all(x["mode"]!=1 for x in scored["negative"])
                assert sum(1 for a in scored["details"] if a["prelude"])==4
            totals.update(d)
        log[key]=dict(windows=len(group),**totals)
    for cmd in [["score.py"],["score.py","check"],["paired.py"]]:subprocess.run([sys.executable,"-I","-B",*cmd],cwd=root,timeout=35,check=True,stdout=subprocess.DEVNULL)
    for n in ["summary","results","check-results","paired"]:assert read(n)==json.loads((root/(n+".json")).read_bytes()),n
latest=read("host-final");assert latest["contextQuery"] and latest["readOnly"] and latest["preservedActive"] and latest["revoked"]
path=base/"replay.json"
if path.exists():assert read("replay")==log
else:
    with path.open("x") as out:json.dump(log,out,indent=1)
print(log)
