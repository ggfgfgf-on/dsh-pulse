"""Independent, offline checks for the captured Office and transcript experiments."""
from pathlib import Path
from statistics import median
from copy import deepcopy
import hashlib, json, math, sys

if not __debug__: raise SystemExit("Keep assertions enabled")
ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT/"results/flow-dev"
def digest(path): return hashlib.sha256(path.read_bytes()).hexdigest()
def read(name): return json.loads((BASE/name).read_bytes())

SAVES = [("copy",1,"report",1,"verified1"),("intake",1,"inbox",2,"ready2"),
         ("rebound",1,"inbox",4,"ready4"),("rebound",2,"inbox",6,"ready6"),
         ("difference",1,"report",2,"ready2"),("difference",2,"report",6,"ready6")]
PHASES = ["excel-word","negative-controls","change-instruction","reordered-page-excel","crash-recovery","two-books-word"]
ORDERS = {"base":[1,2,3,4,5,6], "inbox":[3,2,5,6,4,1], "report":[2,6,4,1,5,3]}
REASONS = {"confirm":None, "voiceOnly":"declined", "stop":"stopped", "replace":"invalid-frame",
           "replan":"replan", "late":"stale-transcript", "hidden":"incomplete", "ambiguous":"ambiguous",
           "stopAndConfirm":"stopped", "drift":"source-changed"}

def measure(xs):
    assert xs and all(math.isfinite(x) and x>=0 for x in xs)
    return {"min":min(xs), "median":round(median(xs),3), "max":max(xs), "n":len(xs)}

def check_scene(log, order):
    assert [e["seq"] for e in log]==list(range(1,len(log)+1))
    actions=[e["action"] for e in log if e["action"]!="read"]
    assert actions==["reorder"]*order+["duplicate","restore","hide","restore","replace","restore","restore",
                                      "reorder","correct","reorder","reorder"]
    keys=list(range(1,7));bad=None;revision=1
    for frame in log:
        a=frame["action"]
        if a=="reorder": keys.append(keys.pop(0))
        if a=="correct": revision=2
        if a in ("replace","duplicate","hide"): bad=a
        if a=="restore": bad=None
        current=keys.copy()
        if bad=="duplicate": current.insert(2,current[1])
        ids=[f"r{n}" for n in current]
        if bad=="replace": ids[1]="replacement"
        assert frame["keys"]==[f"K0{n}" for n in current] and frame["instances"]==ids
        assert frame["revision"]==revision and frame["visible"] is (bad!="hide") and frame["complete"] is (bad!="duplicate")

def check_run(r):
    assert r["source"]=="self-created" and r["nativeBusinessReceipt"] is False and r["transcriptOnly"] is True
    assert r["excel"]==r["word"]=="16.0" and r["schema"]==1
    initial,final=r["initial"],r["final"]
    assert set(initial)==set(final)==set(ORDERS)
    for app,keys in ORDERS.items():
        assert initial[app]["binding"]==dict(instance=app,version="v1",context="local") and initial[app]["revision"]==1
        assert len(initial[app]["rows"])==6
        for n,row in zip(keys,initial[app]["rows"]):
            v=("ready4" if n==4 else "blank"+str(n)) if app=="report" else ("verified1" if app=="inbox" and n==1 else "base"+str(n))
            assert row==dict(key=f"K0{n}",instance=f"r{n}",value=v)
    expected=deepcopy(initial)
    assert r["journal"]==len(r["saves"])==6
    for s,(op,step,app,n,value) in zip(r["saves"],SAVES):
        table=expected[app];index=ORDERS[app].index(n);table["revision"]+=1
        assert (s["operation"],s["step"],s["app"],s["key"],s["saved"])==(op,step,app,f"K0{n}",value)
        assert s["row"]==index+1 and s["revision"]==table["revision"] and s["reopened"] is True
        assert s["sideCells"]==89 and 0<s["elapsedMs"]<=r["elapsedMs"]
        assert table["rows"][index]["value"]!=value
        table["rows"][index]["value"]=value
    assert final==expected and r["previousTurn"]=="stopped"
    approvals=r["approvals"]
    assert len(approvals)==11 and all(a["scripted"] is True and (not a["fresh"] or a["accepted"]) for a in approvals)
    assert [(a["operation"],a["step"],a["key"]) for a in approvals if a["fresh"]]==[(op,i,f"K0{n}") for op,i,_,n,_ in SAVES]
    assert [(a["operation"],a["step"]) for a in approvals if not a["fresh"]]==[("negative-"+q,1) for q in ("duplicate","hide","replace","stop")]+[("intake",2)]
    assert [(f["action"],f["reason"],f["writes"]) for f in r["faults"]]==[("duplicate","incomplete",0),("hide","incomplete",0),("replace","invalid-frame",0),("stop","stopped",0)]
    check_scene(r["timeline"],r["order"])
    statuses=r["recovery"]
    assert statuses["hardKill"] is True
    for k,status,count,sent in [("pending","pending",0,False),("recovered","advanced",1,False),("complete","done",2,True)]:
        row=statuses[k]
        assert (row["status"],row["completed"],row["total"],row["dispatched"])==(status,count,2,sent)
    assert statuses["pending"]["reason"]=="missing-receipt"
    receipts=[(q["operation"],q["step"],q["available"]) for q in r["queries"]]
    assert [q for q in receipts if not q[2]]==[("difference",1,False)]
    assert receipts.index(("difference",1,False))<receipts.index(("difference",1,True))<receipts.index(("difference",2,True))
    assert {(op,n) for op,n,available in receipts if available}=={s[:2] for s in SAVES}
    assert [p["id"] for p in r["phases"]]==PHASES and [p["saves"] for p in r["phases"]]==[1,1,2,4,5,6]
    assert 0<sum(p["ms"] for p in r["phases"])<=r["elapsedMs"]<=r["runner"]["wallMs"]

def check_events(replay):
    assert replay["microphone"] is False and replay["synthetic"] is True and replay["transcripts"] is True and replay["businessWrites"]==0
    rows=replay["rows"]
    assert [(r["kind"],r["phase"]) for r in rows]==[(k,j) for k in REASONS for j in range(4)]
    for r in rows:
        k=r["kind"];assert r["allowed"] is (k=="confirm") and r["reason"]==REASONS[k]
        assert r["click"] is (k!="voiceOnly") and 0<r["forecasts"]<r["frames"]

def negatives(rows,replay):
    count=0
    for path,value in [("saves.0.row",1),("saves.2.app","report"),("saves.4.reopened",False),("saves.4.sideCells",88),
                       ("saves.5.step",1),("previousTurn","done"),("final.base.rows.0.value","drift"),("journal",7),
                       ("recovery.recovered.dispatched",True),("recovery.pending.status","done"),("faults.2.writes",1),
                       ("approvals.6.fresh",True),("timeline.0.revision",2),("nativeBusinessReceipt",True),
                       ("rows.4.allowed",True),("rows.8.reason",None),("rows.12.kind","confirm"),("microphone",True)]:
        event=path.startswith(("rows.","microphone"));bad=deepcopy(replay if event else rows[0]);node=bad
        fields=path.split(".")
        for key in fields[:-1]:node=node[int(key) if key.isdecimal() else key]
        node[fields[-1]]=value
        try:(check_events if event else check_run)(bad)
        except AssertionError:count+=1
        else:raise RuntimeError("undetected mutation: "+path)
    return count

def audit():
    raw=read("runs.json");replay=read("replay.json");rows=raw["runs"]
    assert len(raw["files"])==14
    for path,pin in raw["files"].items():
        assert (ROOT/path).resolve().is_relative_to(ROOT) and digest(ROOT/path)==pin,path
    assert [r["order"] for r in rows]==[0,1,3,5]
    for r in rows:check_run(r)
    check_events(replay)
    saves=[s for r in rows for s in r["saves"]]
    return dict(runs=len(rows),saved=len(saves),unchangedChecks=sum(s["sideCells"] for s in saves),
        suppressed=sum(len(r["faults"]) for r in rows),crashes=sum(r["recovery"]["hardKill"] for r in rows),
        undispatchedRecoveries=sum(not r["recovery"]["recovered"]["dispatched"] for r in rows),
        replayCases=len(replay["rows"]),reviewsAllowed=sum(r["allowed"] for r in replay["rows"]),
        mutationsRejected=negatives(rows,replay),
        measurements={k:measure([r["runner"][k] for r in rows]) for k in ("wallMs","cpuMs","peakRssKiB")},
        phaseMs={name:measure([r["phases"][i]["ms"] for r in rows]) for i,name in enumerate(PHASES)},
        saveMs=measure([s["elapsedMs"] for s in saves]),stopMs=measure([r["faults"][3]["elapsedMs"] for r in rows]),
        artifacts={p.name:digest(p) for p in [BASE/"runs.json",BASE/"replay.json",Path(__file__).with_name("replay.mjs")]})

if __name__=="__main__":
    result=audit()
    if sys.argv[1:]==["--record"]:
        with (BASE/"audit.json").open("x",encoding="utf8",newline="\n") as f:
            json.dump(result,f,indent=1,allow_nan=False);f.write("\n")
    assert read("audit.json")==result
    print(json.dumps(result,ensure_ascii=True))
