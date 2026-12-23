"""Independently replay accepted state transitions and cross-check every marked receipt."""
from pathlib import Path
import json,gzip,hashlib,sys,shutil,subprocess,tempfile,collections
base=Path(__file__).resolve().parent
def read(name):return json.loads((base/(name+".json")).read_bytes())
def digest(b):return hashlib.sha256(b).hexdigest()
prior=read("capture-version");log={}
for lock in ("live-lock","check-lock"):
    for file,expected in read(lock).items():
        data=("\n".join(prior[file])+"\n").encode() if lock=="live-lock" else (base/file).read_bytes()
        assert digest(data)==expected,(lock,file)

def verify(r,group):
    events=r["events"];notices=r["notices"];variant=r["variant"];rule=r["rule"]
    if variant in (8,9):
        assert r["stop"]["reason"]==("anchorFlat" if variant==8 else "anchorSize") and not events and not notices
        assert not r["drain"]["holding"] and not r["drain"]["users"]
        return dict(signals=0,confirmed=0,timely=0,marked=0,refused=1)
    truth=r["truth"];plans={x["token"]:x for x in truth["truth"]};paints={x["serial"]:x for x in truth["paints"]}
    at={x["acquired"]:x for x in r["samples"]};notified={x["seq"]:x for x in notices};o=r["origin"]
    assert not any((r["cpu"]["users"],truth["inputs"],truth["controls"],r["late"],r["other"]))
    assert len(notified)==len(notices) and all(a["at"]<r.get("revoke",float("inf")) for a in notices)
    if variant in (1,2):assert r["after"]=="inactive"
    if group=="check" and variant==10:
        assert r["final"]["rule"]["otherBoundary"]>0 and r["final"]["boundaryFrames"]>0
    phase="reset";previous=0;count=0;seq=[];leader=None;what=rule.get("pair",{}).get("mode")
    for e in events[:r["final"].get("frames",len(events))]:
        if e["received"]>=r.get("revoke",float("inf")):continue
        states=[e["state"]]+([e["other"]] if what else []);clock=e["stamp"] if group=="check" else e["acquired"]
        if e["skip"]!=previous and (what or rule.get("anchor")):phase="reset";leader=None;count=0
        previous=e["skip"]
        if e.get("quality","ok")!="ok" or any(s not in ("present","absent") for s in states):
            phase="reset";count=0;leader=None;continue
        if what=="then":
            if leader is not None and clock-leader>rule["pair"]["withinMs"]:phase="reset";leader=None
            if leader is not None:
                if states[1]=="present":seq.append(e["ordinal"]);leader=None;phase="reset"
            elif phase=="ready" and states==["present","absent"]:leader=clock;phase="lead"
            else:phase="ready" if states==["absent","absent"] else "reset"
        elif not all(s=="present" for s in states):phase="ready";count=0
        elif phase=="ready":
            count+=1
            if count==rule.get("confirmFrames",1):seq.append(e["ordinal"]);phase="reset";count=0
    assert seq==[n["ordinal"] for n in notices],(group,r["seed"],variant,seq)
    accepted=set();paired=set();timely=0;valid=0;unknown=0;unexpected=0;confirmed=0
    for n in notices:
        e=events[n["ordinal"]-1];px=at[e["acquired"]];p=paints.get(px["serial"])
        if not px["valid"] or not p or not p["mark"] or not p["display"]:unknown+=1;continue
        a=plans[p["mark"]]
        if a["mode"]!=p["display"] or a["mode"] not in (1,11):unexpected+=1;continue
        valid+=1;timely+=int(a["start"]<=n["at"]-o<a["end"])
    for ack in truth["receipts"]:
        code=ack["seq"];e=events[notified[code]["ordinal"]-1];px=at[e["acquired"]];p=paints.get(px["serial"])
        assert ack["result"] in ("marked","gone","rejected","stale")
        if ack["result"]!="marked":continue
        key=ack["current"];assert key not in accepted and plans[key]["mode"] in (1,11);accepted.add(key)
        a=plans[key];assert a["start"]<=ack["received"]<=ack["done"]<a["end"]
        if not px["valid"] or not p or p["mark"]!=key or p["display"]!=a["mode"]:continue
        paired.add(key)
        if any(t["valid"] and t["seen"]==code and paints.get(t["serial"],{}).get("ack")==code and t["acquired"]-o>=ack["received"] for t in r["samples"]):confirmed+=1
    return dict(frames=len(events),signals=len(notices),notified=valid,timely=timely,marked=len(accepted),confirmed=confirmed,
        unexpected=unexpected,unknown=unknown,rejected=sum(t["result"]=="rejected" for t in truth["receipts"]),
        firstValid=int(r["samples"][0]["valid"]),skips=events[-1]["skip"])

with tempfile.TemporaryDirectory(prefix="pulse31-verify-") as tmp:
    root=Path(tmp)
    for name in ["score.py","paired.py","plan.json","live-lock.json","check-lock.json"]:shutil.copy2(base/name,root)
    groups=read("results");groups["check"]=read("check-results")
    for key in ("first","second","guard","check"):
        group=read(key+"-capture");shutil.copy2(base/(key+"-capture.json"),root);totals=collections.Counter()
        for rec,scored in zip(group,groups[key],strict=True):
            f=base/rec["file"];assert f.parent==base and f.suffix==".gz" and f.name.startswith(key+"-")
            contents=f.read_bytes();assert digest(contents)==rec["hash"];shutil.copy2(f,root)
            run=json.loads(gzip.decompress(contents))["run"];d=verify(run,key)
            assert d["signals"]==scored["notifications"] and d["marked"]==scored["accepted"]
            assert d["confirmed"]==sum(q["confirmed"] for q in scored["details"])
            assert d["timely"]==sum(q["timely"] for q in scored["details"])
            totals.update(d)
        log[key]=dict(windows=len(group),**totals)
    for cmd in [["score.py"],["score.py","check"],["paired.py"]]:subprocess.run([sys.executable,"-I","-B",*cmd],cwd=root,timeout=35,check=True,stdout=subprocess.DEVNULL)
    for n in ["summary","results","check-results","paired"]:assert read(n)==json.loads((root/(n+".json")).read_bytes()),n
assert read("host")["rollback"]==1 and read("host")["toolCannotStart"]
path=base/"replay.json"
if path.exists():assert read("replay")==log
else:
    with path.open("x") as out:json.dump(log,out,indent=1)
print(log)
