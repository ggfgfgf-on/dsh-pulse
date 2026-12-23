"""Independently replay accepted state transitions and cross-check every marked receipt."""
from pathlib import Path
import json,gzip,hashlib,sys,shutil,subprocess,tempfile,collections
base=Path(__file__).resolve().parent
def read(name):return json.loads((base/(name+".json")).read_bytes())
def digest(b):return hashlib.sha256(b).hexdigest()
prior=read("capture-version");log={}
plan=read("plan");audit=read("audit36");assert audit["source"]==plan["source"]==digest((base.parent/"context-policy/release.json").read_bytes())
assert len(audit["misses"])==38 and len(set((r["seed"],r["method"],r["token"]) for r in audit["misses"]))==38
snapshot2=read("check-version")
snapshot3=read("final-version")
for lock in ("live-lock","check-lock","final-lock","strong-lock"):
    for file,expected in read(lock).items():
        data=(base/file).read_bytes() if lock=="strong-lock" else ("\n".join({"live-lock":prior,"check-lock":snapshot2,"final-lock":snapshot3}[lock][file])+"\n").encode()
        assert digest(data)==expected,(lock,file)

def replay_stages(events,spec,age_limit):
    # Independent parser: discard the incomplete prefix on every forbidden transition.
    n=len(spec["samples"]);history=[];hidden_at=None;used=False;active=False;prev=0;fired=[];routes=[];last=None
    for e in events:
        t=e["stamp"];s=e["stage"];state=e["state"];gap=e["skip"]!=prev;prev=e["skip"]
        assert last is None or t>last;last=t
        bad=gap or e["quality"]!="ok" or e["received"]-min(t,e["acquired"])>=age_limit or e.get("rejectedBy") or not s and state!="absent"
        timed=bool(history and t-history[0][1]>spec["withinMs"])
        if bad or timed:
            history=[];active=not bad and state=="absent";used=False;hidden_at=None;continue
        first_ok=spec.get("firstFrames",1)==1 or (history and history[-1][1]-history[0][1]>=4)
        if not s:
            if first_ok and history and history[-1][0]<=n and (not used or hidden_at is not None) and t-history[-1][1]<=spec["hideMs"]:
                hidden_at=history[-1][1];used=True;continue
            history=[];active=True;used=False;hidden_at=None;continue
        if not active:continue
        expected=history[-1][0] if history else 0
        if hidden_at is not None and (t-hidden_at>spec["hideMs"] or s!=expected):
            history=[];hidden_at=None;active=False;continue
        hidden_at=None
        if expected==1 and s!=1 and not first_ok:history=[];active=False;continue
        if s<=n:
            if s not in (expected,expected+1):history=[];active=False;continue
            history.append((s,t));continue
        if expected==n:history.append((s,t));continue
        if expected==s:
            if t-history[-1][1]<4:continue
            fired.append(e["ordinal"]);routes.append("primary" if s==n+1 else "alternative")
        history=[];active=False
    return fired,routes

def verify(r,group):
    events=r["events"];notices=r["notices"];variant=r["variant"];rule=r["rule"]
    assert r["reused"] and r["rule"]["target"]=="示范图案"
    assert r["seed"]==(37700 if group=="strong" else 37600 if group=="final" else plan["seeds"][group])+r["size"] and r["method"] in plan["methods"]
    pattern=rule["pattern"];stage=pattern.get("stages");assert bool(stage)==(r["method"]!="legacy")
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
    if variant in (1,2,3):active=[e for e in active if e["received"]<r["revoke"]]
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
            budget=adaptive["budgetMs"]
            direct=not pending and not partial and grade=="strong" and len(baseline)==2 and stamp-baseline[-1]<=24 and predicted is not None and max(age,cost)<budget<cost+predicted
            pending.append(stamp)
            if not direct and stamp-pending[0]<4:continue
            paths.append("direct" if direct else "multi" if len(partial)>1 else "recovered" if partial else "review")
            seq.append(e["ordinal"]);baseline=[];pending=[];partial=[]
        assert paths==[q["route"] for q in notices],(group,r["seed"],variant,paths)
        assert seq==[n["ordinal"] for n in notices]
    else:
        seq,paths=replay_stages(active,stage,rule.get("maxAgeMs",120))
        assert list(zip(seq,paths))==[(x["ordinal"],x["route"]) for x in notices],(group,r["seed"],r["method"],variant,seq)
    accepted=set();paired=set();timely=0;valid=0;unknown=0;unexpected=0;confirmed=0
    for n in notices:
        e=events[n["ordinal"]-1];px=at[e["acquired"]];p=paints.get(px["serial"])
        if not px["valid"] or not p or not p["mark"] or not p["display"]:unknown+=1;continue
        a=plans[p["mark"]]
        if a["mode"]!=1 or a["terminal"]!=p["display"]:unexpected+=1;continue
        if stage:assert (p["display"],e["stage"],n["route"]) in ((1,3,"primary"),(13,4,"alternative"))
        valid+=1;timely+=int(a["start"]<=n["at"]-o<a["end"])
    for ack in truth["receipts"]:
        code=ack["seq"];e=events[notified[code]["ordinal"]-1];px=at[e["acquired"]];p=paints.get(px["serial"])
        assert ack["result"] in ("marked","gone","rejected","stale")
        if ack["result"]!="marked":continue
        key=ack["current"];assert key not in accepted and plans[key]["mode"] in (1,);accepted.add(key)
        a=plans[key];assert a["start"]<=ack["received"]<=ack["done"]<a["end"]
        if not px["valid"] or not p or p["mark"]!=key or p["display"]!=a["terminal"]:continue
        assert a["start"]<=notified[code]["at"]-o<a["end"]
        paired.add(key)
        if any(t["valid"] and t["seen"]==code and paints.get(t["serial"],{}).get("ack")==code and t["acquired"]-o>=ack["received"] for t in r["samples"]):confirmed+=1
    return dict(frames=len(events),signals=len(notices),notified=valid,timely=timely,marked=len(accepted),confirmed=confirmed,
        unexpected=unexpected,unknown=unknown,rejected=sum(t["result"]=="rejected" for t in truth["receipts"]),
        firstValid=int(r["samples"][0]["valid"]),skips=events[-1]["skip"])

with tempfile.TemporaryDirectory(prefix="pulse37-verify-") as tmp:
    root=Path(tmp)
    for name in ["score.py","paired.py","plan.json","live-lock.json","check-lock.json","final-lock.json","strong-lock.json"]:shutil.copy2(base/name,root)
    groups=read("results");groups["check"]=read("check-results");groups["final"]=read("final-results");groups["strong"]=read("strong-results")
    for key in ("first","second","covered","guard","check","final","strong"):
        group=read(key+"-capture");shutil.copy2(base/(key+"-capture.json"),root);totals=collections.Counter()
        train=read(key+"-training");assert train["explicitDetail"] and train["flatRejected"] and train["selected"]==6 and train["pickIds"]==[[1,2,3,4],[1],[1],[1]]
        for rec,scored in zip(group,groups[key],strict=True):
            f=base/rec["file"];assert f.parent==base and f.suffix==".gz" and f.name.startswith(key+"-")
            contents=f.read_bytes();assert digest(contents)==rec["hash"];shutil.copy2(f,root)
            run=json.loads(gzip.decompress(contents))["run"];d=verify(run,key)
            spec=run["rule"]["pattern"];assert spec["sample"]==train["keys"][0] and spec["refs"]==train["keys"][1:1+len(spec["refs"])]
            if "stages" in spec:
                st=spec["stages"];assert st["samples"]==[train["keys"][4],train["keys"][3]]
                assert st["alternatives"]==([] if rec["method"]=="ordered" else train["keys"][5:])
            assert all("bits" not in t and "region" not in t and "box" not in t and "detail" not in t and "chroma" not in t for t in run["events"])
            assert d.get("unknown",0)==scored["unknown"] and d.get("unexpected",0)==scored.get("unexpected",0)
            assert d["signals"]==scored["notifications"] and d["marked"]==scored["accepted"]
            assert d["confirmed"]==sum(q["confirmed"] for q in scored["details"])
            assert d["timely"]==sum(q["timely"] for q in scored["details"])
            if key in ("first","second","covered"):
                assert all(x["mode"]!=1 for x in scored["negative"])
                assert sum(1 for a in scored["details"] if a["prelude"])==16
            totals.update(d)
        log[key]=dict(windows=len(group),**totals)
    for cmd in [["score.py"],["score.py","check"],["score.py","final"],["score.py","strong"],["paired.py"]]:subprocess.run([sys.executable,"-I","-B",*cmd],cwd=root,timeout=35,check=True,stdout=subprocess.DEVNULL)
    for n in ["summary","results","check-results","final-results","strong-results","paired"]:assert read(n)==json.loads((root/(n+".json")).read_bytes()),n
host=read("host");assert all(host.get(k) for k in ("alternativeRevoked","prefaceRevoked","cannotStart","reopened","appendAndRollback","recovered","staleBlocked","isolated"))
path=base/"complete-replay.json"
if path.exists():assert read("complete-replay")==log
else:
    with path.open("x") as out:json.dump(log,out,indent=1)
print(log)
