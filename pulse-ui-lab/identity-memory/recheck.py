"""Independently replay accepted state transitions and cross-check every marked receipt."""
from pathlib import Path
import json,gzip,hashlib,sys,shutil,subprocess,tempfile,collections
base=Path(__file__).resolve().parent
def read(name):return json.loads((base/(name+".json")).read_bytes())
def digest(b):return hashlib.sha256(b).hexdigest()
sys.path.insert(0,str(base))
from replay import check,simulate
plan=read("plan");log={};prior=read("capture-version")
assert read("previous-cases")["source"]==plan["prior"]==digest((base.parent/"stage-memory/release.json").read_bytes())
verified=read("verified-version")
for lock in ("live-lock","verified-lock","check-lock"):
    for file,expected in read(lock).items():
        blob=(base/file).read_bytes() if lock=="check-lock" else ("\n".join((verified if lock=="verified-lock" else prior)[file])+"\n").encode()
        assert digest(blob)==expected,(file,lock)
def verify(r,group):
    events=r["events"];notices=r["notices"];variant=r["variant"];rule=r["rule"]
    assert r["seed"]=={**plan["seeds"],"vfixed":38600,"vmove":38700,"vhide":38800,"vguard":38900}[group]+r["size"] and r["method"] in plan["methods"]
    stage=rule["pattern"]["stages"];assert all(stage[k]==v for k,v in plan["stages"].items())
    if variant in (4,5):
        assert r["stop"]["reason"]==("sampleReference" if variant==4 else "sampleGeometry") and not events and not notices
        assert not r["drain"]["holding"] and not r["drain"]["users"]
        return dict(signals=0,confirmed=0,timely=0,marked=0,refused=1)
    truth=r["truth"];plans={x["token"]:x for x in truth["truth"]};paints={x["serial"]:x for x in truth["paints"]}
    at={x["acquired"]:x for x in r["samples"]};notified={x["seq"]:x for x in notices};o=r["origin"]
    assert not any((r["cpu"]["users"],truth["inputs"],truth["controls"],r["late"],r["other"]))
    assert len(notified)==len(notices) and all(a["at"]<r.get("revoke",float("inf")) for a in notices)
    if variant in (1,2,3,6):assert r["after"]=="inactive"
    assert not any("evidence" in t or "instance" in t or "generation" in t or "window" in t for t in events)
    if r["method"]!="record":assert not r["records"]
    for stamp in r["records"]:assert set(stamp)=={"at","start","through","revision","complete","views"}
    check(r)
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

with tempfile.TemporaryDirectory(prefix="pulse38-verify-") as tmp:
    root=Path(tmp)
    for name in ["score.py","paired.py","plan.json","live-lock.json","verified-lock.json","check-lock.json","counterfactual.json"]:shutil.copy2(base/name,root)
    groups=read("results");groups["check"]=read("check-results");verified_results=read("verified-results")
    groups.update({"v"+k:v for k,v in verified_results.items()})
    for key in ("fixed","move","hide","guard","vfixed","vmove","vhide","vguard","check"):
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
            if key.removeprefix("v") in ("fixed","move","hide"):
                assert all(x["mode"]!=1 for x in scored["negative"])
                assert sum(1 for a in scored["details"] if a["prelude"])==16
            totals.update(d)
        log[key]=dict(windows=len(group),**totals)
    for cmd in [["score.py"],["score.py","check"],["paired.py"]]:subprocess.run([sys.executable,"-I","-B",*cmd],cwd=root,timeout=35,check=True,stdout=subprocess.DEVNULL)
    for n in ["verified-summary","verified-results","check-results","paired"]:assert read(n)==json.loads((root/(n+".json")).read_bytes()),n
host=read("host");assert all(host.get(k) for k in ("alternativeRevoked","prefaceRevoked","cannotStart","reopened","appendAndRollback","recovered","staleBlocked","isolated","readerRevoked","replacementBlocked","bound","missingReaderBlocked"))
path=base/"verification.json"
if path.exists():assert read("verification")==log
else:
    with path.open("x") as out:json.dump(log,out,indent=1)
print(log)
