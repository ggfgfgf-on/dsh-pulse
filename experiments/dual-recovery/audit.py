"""Offline check of the original tables, dual-worker barriers, identity transitions and read counts."""
from pathlib import Path
from copy import deepcopy
from itertools import product
from statistics import median
import hashlib, json, math, sys

if not __debug__:raise SystemExit("Assertions must be enabled")
ROOT=Path(__file__).resolve().parents[2]
DATA=ROOT/"results/dual-recovery-dev"
CASES=("lost","delayed","published","takeover")
MATRIX=list(product(("excel","word"),("A","B"),CASES))
ORDER="reserved saved before-kill both-exited native-reopen new-pair aliases renamed-job initial-check release final-check final".split()
SOURCES={"authoring/"+s for s in ["file-witness.js","recover-document.js","handoff.js","handoff-ledger.js","save-guard.js","sense/structured.js"]}
SOURCES.update(["experiments/save-gap/GapOffice.cs","experiments/save-gap/office.py","experiments/flow/office.py","package-lock.json"])
SOURCES.update("experiments/dual-recovery/"+s for s in ["worker.mjs","run.py","PROTOCOL.zh.md"])
def sha(f):return hashlib.sha256(f.read_bytes()).hexdigest()

def check_row(row,index):
    app,layout,case=MATRIX[index]
    assert row["serial"]==index+1 and (row["app"],row["layout"],row["case"])==(app,layout,case)
    assert row["approvals"]==row["dispatches"]==1
    matrix=row["initial"];head=matrix[0]
    cols="key instance guard check value" if layout=="A" else "check value instance key guard"
    assert head==cols.split() and len(matrix)==5 and all(len(line)==5 for line in matrix)
    for j,n in enumerate([2,3,1,4] if layout=="A" else [4,1,3,2],1):
        assert dict(zip(head,matrix[j]))==dict(key=f"K{n}",instance=f"R{n}",value=f"old{n}",guard=f"retain{n}",check=f"line{n}")
    expected=deepcopy(matrix);r,c=(1,4) if layout=="A" else (4,1);expected[r][c]="saved2"
    assert row["reopened"]==row["final"]==expected
    track=row["trace"];assert [x["phase"] for x in track]==ORDER
    times=[x["ms"] for x in track]
    assert all(math.isfinite(t) and t>0 for t in times) and times==sorted(times)
    z={x["phase"]:x for x in track}
    assert (z["saved"]["row"],z["saved"]["column"])==(r+1,c+1)
    changed=z["saved"]["changedObject"];assert type(changed) is bool
    both=z["both-exited"]["exitCodes"]
    assert len(both)==2 and all(type(code) is int and code!=0 for code in both)
    assert z["new-pair"]["fresh"] is True and z["native-reopen"]["sameLink"] is True
    before={"lost":"accepted","delayed":"saved","published":"published","takeover":"saved"}[case]
    for k in ("before-kill","new-pair"):
        assert z[k]["controller"]=="intent" and z[k]["witness"]==before and z[k]["sealed"] is (case!="lost")
    aliases=z["aliases"];unbound=case=="lost" and changed
    assert aliases["link"]==aliases["renamed"]==("unrecognized-file" if unbound else "matched")
    assert aliases["copyDistinct"] is aliases["copyEqual"] is True
    assert aliases["copy"]==("unrecognized-file" if unbound else "path-replaced")
    assert z["renamed-job"]["result"]==dict(status="blocked",reason="document-pending",completed=0,total=0,dispatched=False)
    if case=="takeover":release={"blocked":"binding-changed"}
    elif unbound:release={"blocked":"unrecognized-file"}
    else:release={"published":case!="lost"}
    assert z["release"]["outcome"]==release
    for k in ("initial-check","final-check"):
        ok=case=="published" or case=="delayed" and k=="final-check"
        reason="verified" if ok else "identity-unresolved" if unbound else "owner-changed" if case=="takeover" else "missing-receipt"
        assert z[k]["result"]==dict(status="done" if ok else "pending",reason=reason,completed=int(ok),total=1,dispatched=False)
        assert (z[k]["reads"],z[k]["queries"])==((2,1) if ok else (0,0) if case=="takeover" or unbound else (1,1))
    done=case in ("delayed","published")
    assert z["final"]["witness"]==("published" if done else before)
    assert z["final"]["sealed"] is (case!="lost") and z["final"]["controller"]==("applied" if done else "intent")
    side=sum(x==y for a,b in zip(matrix[1:],row["final"][1:]) for x,y in zip(a,b))
    assert side==19
    return dict(id=index+1,app=app,layout=layout,case=case,cell=chr(65+c)+str(r+1),first=z["initial-check"]["result"]["reason"],
                last=z["final-check"]["result"]["reason"],alias=aliases["link"],copy=aliases["copy"],side=side,
                totalMs=times[-1],recoveryMs=round(z["final-check"]["ms"]-z["new-pair"]["ms"],3))

def check(raw):
    assert raw["fixtureOnly"] is True and raw["smoke"] is False and raw["schema"]==1
    assert raw["versions"]==dict(excel="16.0",word="16.0",ready=True)
    assert len(raw["rows"])==16
    return [check_row(row,i) for i,row in enumerate(raw["rows"])]

def mutations(raw):
    changes=[("smoke",True),("fixtureOnly",False),("rows.0.serial",3),("rows.1.case","published"),
      ("rows.3.layout","B"),("rows.5.initial.4.1","saved2"),("rows.3.reopened.1.4","old2"),
      ("rows.6.final.2.0","drift"),("rows.2.dispatches",2),("rows.2.approvals",2),
      ("rows.0.trace.1.row",4),("rows.1.trace.1.column",2),("rows.1.trace.2.sealed",False),
      ("rows.0.trace.3.exitCodes.0",0),("rows.0.trace.3.exitCodes.1",0),("rows.2.trace.4.ms",0),
      ("rows.2.trace.5.fresh",False),("rows.3.trace.5.witness","published"),("rows.3.trace.6.link","unrecognized-file"),
      ("rows.2.trace.6.renamed","unrecognized-file"),("rows.4.trace.6.copy","matched"),("rows.4.trace.6.copyDistinct",False),
      ("rows.5.trace.7.result.dispatched",True),("rows.5.trace.8.result.status","done"),("rows.5.trace.8.reads",0),
      ("rows.6.trace.8.queries",0),("rows.6.trace.9.outcome.published",False),("rows.7.trace.9.outcome.blocked","none"),
      ("rows.4.trace.10.result.reason","verified"),("rows.5.trace.10.result.completed",0),
      ("rows.7.trace.11.controller","applied"),("rows.7.trace.11.witness","published")]
    for path,new in changes:
        sample=deepcopy(raw);node=sample;keys=[int(x) if x.isdigit() else x for x in path.split(".")]
        for k in keys[:-1]:node=node[k]
        assert node[keys[-1]]!=new;node[keys[-1]]=new
        try:check(sample)
        except AssertionError:continue
        raise RuntimeError("mutation not detected: "+path)
    return len(changes)

def audit():
    raw=json.loads((DATA/"runs.json").read_bytes());rows=check(raw)
    assert set(raw["sourceHashes"])==SOURCES
    for n,h in raw["sourceHashes"].items():assert sha(ROOT/n)==h,n
    return dict(samples=len(rows),pairsRestarted=sum(t["trace"][5]["fresh"] for t in raw["rows"]),
      changedObject=sum(t["trace"][1]["changedObject"] for t in raw["rows"]),
      sideChecks=sum(r["side"] for r in rows),firstVerified=sum(r["first"]=="verified" for r in rows),
      finalVerified=sum(r["last"]=="verified" for r in rows),pending=sum(r["last"]!="verified" for r in rows),
      matchedAliases=sum(r["alias"]=="matched" for r in rows),copiesRejected=sum(r["copy"]!="matched" for r in rows),
      renamedBlocked=sum(t["trace"][7]["result"]["status"]=="blocked" for t in raw["rows"]),
      extraApprovals=sum(t["approvals"]-1 for t in raw["rows"]),extraWrites=sum(t["dispatches"]-1 for t in raw["rows"]),
      rejectedMutations=mutations(raw),medianMs={a:round(median(r["totalMs"] for r in rows if r["app"]==a),3) for a in ("excel","word")},
      rawSHA256=sha(DATA/"runs.json"),rows=rows)

if __name__=="__main__":
    result=audit();p=DATA/"audit.json"
    if sys.argv[1:]==["--record"]:
        with p.open("x",encoding="utf8",newline="\n") as f:json.dump(result,f,indent=1,allow_nan=False);f.write("\n")
    assert json.loads(p.read_bytes())==result
    print(json.dumps(result))
