"""Offline verification of the save-to-witness gap; reads only the retained records."""
from pathlib import Path
from itertools import product
from statistics import median
from copy import deepcopy
import hashlib, json, math, sys

if not __debug__: raise SystemExit("Run with assertions enabled")
ROOT=Path(__file__).resolve().parents[2]
DATA=ROOT/"results/save-gap-dev"
MATRIX=list(product(("excel","word"),("A","B"),("lost","late","wrong","takeover")))
EXPECTED={"lost":("pending","missing-receipt",2),"late":("done","verified",2),
          "wrong":("done","verified",3),"takeover":("pending","owner-changed",1)}
SOURCES={"authoring/save-guard.js","authoring/handoff-ledger.js","authoring/handoff.js",
         "authoring/sense/structured.js","experiments/flow/office.py","package-lock.json"}
SOURCES.update("experiments/save-gap/"+s for s in ("run.mjs","cut.mjs","host.mjs","office.py","GapOffice.cs","PROTOCOL.zh.md"))
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def load(n):return json.loads((DATA/n).read_bytes())

def check_trial(trial, index):
    app,layout,kind=MATRIX[index]
    assert trial["serial"]==index+1 and (trial["app"],trial["layout"],trial["condition"])==MATRIX[index]
    assert trial["approvals"]==trial["dispatches"]==1
    status,reason,lookups=EXPECTED[kind]
    assert trial["queries"]==lookups
    original=trial["created"]
    assert len(original)==5 and all(len(row)==5 for row in original)
    head=original[0]
    assert head==(["key","instance","guard","check","value"] if layout=="A" else ["check","value","instance","key","guard"])
    order=[2,3,1,4] if layout=="A" else [4,1,3,2]
    for i,n in enumerate(order,1):
        assert dict(zip(head,original[i]))==dict(key=f"K{n}",instance=f"R{n}",value=f"old{n}",check=f"line{n}",guard=f"retain{n}")
    r,c=1+order.index(2),head.index("value")
    expected=deepcopy(original);expected[r][c]="saved2"
    assert expected==trial["reopened"]==trial["final"]
    trace=trial["trace"]
    seq=["reserved","disk-before-witness","interrupted","reopened","missing","renamed"]
    if kind=="wrong":seq.extend(["mismatch","after-mismatch"])
    if kind!="lost":seq.append("released")
    seq.append("recheck")
    if status=="pending":seq.append("held")
    seq.append("final")
    assert [x["phase"] for x in trace]==seq
    ticks=[x["at"] for x in trace]+[trial["elapsedMs"]]
    assert all(math.isfinite(t) and t>=0 for t in ticks) and ticks==sorted(ticks)
    z={x["phase"]:x for x in trace}
    assert z["disk-before-witness"]["witness"]==z["reopened"]["witness"]==0
    assert (z["disk-before-witness"]["row"],z["disk-before-witness"]["column"])==(r+1,c+1)
    out=z["interrupted"]["exit"];assert out["signal"] in ("SIGTERM","SIGKILL") or out["code"] not in (None,0)
    if kind!="lost":assert z["released"]["owner"]==(8 if kind=="takeover" else 7)
    def verdict(key,state,expected_reason):
        v=z[key]["result"]
        assert v["status"]==state and v["reason"]==expected_reason and v["dispatched"] is False
        assert v["completed"]==int(state=="done") and v["total"]==int(state!="blocked")
    verdict("missing","pending","missing-receipt")
    for key in ("renamed","held","after-mismatch"):
        if key in z:verdict(key,"blocked","document-pending")
    if "mismatch" in z:verdict("mismatch","pending","receipt-mismatch")
    verdict("recheck",status,reason)
    assert z["final"]["ledger"]==("applied" if status=="done" else "intent")
    assert z["final"]["witness"]==int(kind!="lost")
    return {"id":index+1,"app":app,"layout":layout,"case":kind,"cell":chr(65+c)+str(r+1),
            "state":status,"reason":reason,"side":sum(a==b for x,y in zip(original[1:],expected[1:]) for a,b in zip(x,y)),
            "ms":trial["elapsedMs"],"recoveryMs":round(z["recheck"]["at"]-z["reopened"]["at"],3)}

def check_report(raw):
    assert raw["schema"]==1 and raw["scripted"] is True and raw["nativeBusinessReceipt"] is raw["smoke"] is False
    assert raw["versions"]==dict(excel="16.0",word="16.0",ready=True)
    assert len(raw["rows"])==len(MATRIX)
    return [check_trial(r,i) for i,r in enumerate(raw["rows"])]

def compare(doc):
    assert doc["mode"]=="isolated-in-memory-adapter" and len(doc["rows"])==3
    for row,key in zip(doc["rows"],("same-value","changed-value","binding-refresh")):
        n=int(key!="same-value")
        assert row["prior"]==dict(variant=key,status="pending" if n else "done",reason="missing-receipt" if n else "no-differences",extraWrites=n,extraApprovals=n)
        assert row["current"]==dict(variant=key,status="blocked",reason="document-pending",extraWrites=0,extraApprovals=0)

def tampering(raw,against):
    changed=[("smoke",True),("nativeBusinessReceipt",True),("rows.0.serial",2),("rows.0.app","word"),
             ("rows.4.layout","A"),("rows.0.created.2.0","K2"),("rows.0.final.1.3","drift"),
             ("rows.6.reopened.4.1","old2"),("rows.1.dispatches",2),("rows.3.approvals",2),
             ("rows.1.trace.1.witness",1),("rows.1.trace.3.witness",1),("rows.1.trace.2.exit",{"code":0,"signal":None}),
             ("rows.1.trace.1.column",2),("rows.1.trace.2.at",0),("rows.1.trace.5.result.dispatched",True),
             ("rows.2.trace.6.result.reason","verified"),("rows.3.trace.6.owner",7),
             ("rows.0.trace.6.result.status","done"),("rows.3.trace.7.result.completed",1),
             ("rows.1.trace.8.ledger","intent"),("rows.2.queries",1)]
    for path,value in changed:
        bad=deepcopy(raw);keys=path.split(".");node=bad
        for key in keys[:-1]:node=node[int(key) if key.isdigit() else key]
        key=keys[-1];node[int(key) if key.isdigit() else key]=value
        try:check_report(bad)
        except AssertionError:continue
        raise RuntimeError("undetected mutation: "+path)
    for field in ("extraWrites","extraApprovals"):
        bad=deepcopy(against);bad["rows"][1]["current"][field]=1
        try:compare(bad)
        except AssertionError:continue
        raise RuntimeError("undetected comparison change")
    return len(changed)+2

def summarize():
    raw=load("runs.json");against=load("comparison.json")
    assert set(raw["files"])==SOURCES
    for path,pin in raw["files"].items():assert sha(ROOT/path)==pin,path
    rows=check_report(raw);compare(against)
    return dict(samples=len(rows),sideChecks=sum(r["side"] for r in rows),
                verified=sum(r["state"]=="done" for r in rows),pending=sum(r["state"]=="pending" for r in rows),
                firstMissing=sum(r["trace"][4]["result"]["reason"]=="missing-receipt" for r in raw["rows"]),
                renamedBlocked=sum(r["trace"][5]["result"]["reason"]=="document-pending" for r in raw["rows"]),
                extraWrites=sum(r["dispatches"]-1 for r in raw["rows"]),extraApprovals=sum(r["approvals"]-1 for r in raw["rows"]),
                rejectedMutations=tampering(raw,against),medianMs={app:round(median(x["ms"] for x in rows if x["app"]==app),3) for app in ("excel","word")},
                hashes={n:sha(DATA/n) for n in ("runs.json","comparison.json")},rows=rows)

if __name__=="__main__":
    result=summarize()
    if sys.argv[1:]==["--record"]:
        with (DATA/"audit.json").open("x",encoding="utf8",newline="\n") as f:
            json.dump(result,f,indent=1,allow_nan=False);f.write("\n")
    assert result==load("audit.json")
    print(json.dumps(result))
