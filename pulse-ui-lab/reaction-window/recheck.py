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

def verify(r):
    app=r["truth"];state=r["rule"];v=r["variant"];expected=[];ready=False;pending=0;last=-100000
    notice={n["seq"]:n for n in r["notices"]};stamps={a["acquired"]:a for a in r["samples"]};rows={a["serial"]:a for a in app["paints"]}
    assert len(notice)==len(r["notices"]) and r["initial"]["frames"] and r["samples"][0]["valid"]
    assert not r["other"] and not r["late"] and not r["cpu"]["users"] and not app["inputs"] and not app["controls"]
    target="absent" if state.get("when")=="clear" else "present"
    for e in r["events"][:r["final"].get("frames",len(r["events"]))]:
        if e["received"]>r.get("revoke",float("inf")):continue
        if e["state"] in ("boundary","ambiguous"):ready=False;pending=0;continue
        if e["state"]!=target:ready=True;pending=0;continue
        if ready:
            pending+=1
            if pending>=state.get("confirmFrames",1):
                ready=False;pending=0
                if e["acquired"]-last>=state.get("cooldownMs",0):expected.append(e["ordinal"]);last=e["acquired"]
    assert expected==[n["ordinal"] for n in r["notices"]],(r["seed"],v,expected,r["notices"])
    assert v!=7 or not app["receipts"]
    if v in (1,2):assert r["after"]=="inactive" and all(n["at"]<r["revoke"] for n in notice.values())
    accepted=set();confirmed=0;uncertain=0;total=0;on_time=0
    truth={p["token"]:p for p in app["truth"]}
    for n in notice.values():
        event=r["events"][n["ordinal"]-1];frame=stamps[event["acquired"]];p=rows.get(frame["serial"])
        if not frame["valid"] or not p or p["display"]!=1:uncertain+=1;continue
        q=truth[p["mark"]];on_time+=int(q["start"]<=n["at"]-r["origin"]<q["end"])
    for a in app["receipts"]:
        seq=a["seq"];e=r["events"][notice[seq]["ordinal"]-1];px=stamps[e["acquired"]];p=rows.get(px["serial"])
        assert a["result"] in ("marked","gone","stale")
        if a["result"]!="marked":continue
        key=a["current"];assert key not in accepted;accepted.add(key)
        assert truth[key]["mode"]==1 and truth[key]["start"]<=a["received"]<=a["done"]<truth[key]["end"]
        if not px["valid"] or not p or p["mark"]!=key:continue
        total+=1
        seen=any(s["valid"] and s["seen"]==seq and rows.get(s["serial"],{}).get("ack")==seq and s["acquired"]-r["origin"]>=a["received"] for s in r["samples"])
        confirmed+=int(seen)
    return dict(frames=len(r["events"]),signals=len(notice),timely=on_time,marked=len(accepted),paired=total,confirmed=confirmed,
        invalid=sum(not t["valid"] for t in r["samples"]),uncertain=uncertain if v!=7 else 0,skips=r["events"][-1]["skip"])

with tempfile.TemporaryDirectory(prefix="pulse30-verify-") as tmp:
    root=Path(tmp)
    for name in ["score.py","paired.py","plan.json","live-lock.json","check-lock.json"]:shutil.copy2(base/name,root)
    groups=read("results");groups["check"]=read("check-results")
    for key in ("first","second","guard","check"):
        group=read(key+"-capture");shutil.copy2(base/(key+"-capture.json"),root);totals=collections.Counter()
        for rec,scored in zip(group,groups[key],strict=True):
            f=base/rec["file"];assert f.parent==base and f.suffix==".gz" and f.name.startswith(key+"-")
            contents=f.read_bytes();assert digest(contents)==rec["hash"];shutil.copy2(f,root)
            run=json.loads(gzip.decompress(contents))["run"];d=verify(run)
            assert d["signals"]==scored["notifications"] and d["marked"]==scored["appAccepted"]
            assert d["confirmed"]==sum(q["confirmed"] for q in scored["details"])
            if run["variant"]!=7:assert d["timely"]==sum(q["timely"] for q in scored["details"])
            totals.update(d)
        log[key]=dict(windows=len(group),**totals)
    for cmd in [["score.py"],["score.py","check"],["paired.py"]]:subprocess.run([sys.executable,"-I","-B",*cmd],cwd=root,timeout=35,check=True,stdout=subprocess.DEVNULL)
    for n in ["summary","results","check-results","paired"]:assert read(n)==json.loads((root/(n+".json")).read_bytes()),n
assert read("host-final")["rollback"]==1 and read("host-final")["toolCannotStart"]
path=base/"replay.json"
if path.exists():assert read("replay")==log
else:
    with path.open("x") as out:json.dump(log,out,indent=1)
print(log)
