"""Offline audit of field evidence; do not infer deployment, identity or physical tests."""
from pathlib import Path
import json,math,sys,argparse
if not __debug__:raise SystemExit("Keep assertions enabled")
base=Path(__file__).resolve().parents[2]/"results/field-62"
def load(n):return json.loads((base/(n+".json")).read_bytes())
def audit():
    office=load("delivery");h=office["history"]
    assert office["inputsUnchanged"] and office["reopen"]["after"]=="pending" and office["reopen"]["before"]=="absent" and office["reopen"]["reissued"]==0
    assert len(set(office["exercise"]["refused"]))==8 and all(office["exercise"][n] for n in ("collision","swapped","altered","cancel","emptySelection"))
    assert office["before"]["exit"]==71 and office["after"]["exit"]==72 and office["reopen"]["copy"]=="changed"
    assert office["ui-cancel"]==dict(runs=24,escapeBefore="no-file",escapeAfter="verified",responsive=True)
    assert h["wideColumns"]==5 and h["wideMatches"]==2 and h["restored"]=="historical" and h["afterForget"]=="unknown"
    assert all(h[n] for n in ("sideEditBlocked","pendingRetained","backupEncrypted","overwriteBlocked","copyBlocked","damageBlocked"))
    assert load("turn")==dict(checkedCount=13,transcriptsOnly=True,modelCalls=0,authorized=0)
    g=load("generalization");cases=g["checks"]
    assert g["rowCounts"]==[2,3,4,5] and (g["training"],g["holdout"],len(cases))==(8,4,12) and g["allBlocked"]=="abstain" and not g["executedByModel"]
    assert sum(t["afterCorrection"] for t in cases)==6 and sum(t["reviews"] for t in cases)==24
    expected={"inspect":"checked","save":"stored","forward":"review","finalize":"stored"}
    for case in cases:
        assert [expected[k] for k in case["chosen"]]==case["actual"]==case["predicted"] and case["actual"][-1]=="stored"
    clock=load("clock");assert clock["checks"]==60 and clock["reopened"] and not clock["physicalDevicesVerified"] and len(set(clock["rejected"]))==5
    scene=load("scene");assert scene["paced"] and scene["frames"]==720 and 59<scene["wallSeconds"]<65
    assert scene["visible"]+scene["absent"]+scene["ambiguous"]==2*scene["frames"] and scene["found"]<=scene["visible"]
    assert not any(scene[k] for k in ("falseVisible","wrongPosition","duplicateClaims"))
    assert all(x[1]==i+1 for i,x in enumerate(scene["segments"])) and len(scene["segments"])>=12
    web=load("edge");stages=["icon","moved","title","duplicate","anonymous","covered","disabled","replacement","hidden","new-key"]
    assert len(web["rows"])==80
    for name in ("pulse","locator"):
        rows=[r for r in web["rows"] if r["method"]==name];s=web[name]
        assert sorted((r["stage"],r["run"]) for r in rows)==sorted((stage,i) for i in range(4) for stage in stages)
        assert all(r["wanted"]==("review" if r["stage"] in stages[:3] else None) for r in rows)
        assert sum(r["wanted"]==r["value"] for r in rows)==s["correct"]
        assert sum(bool(r["value"]) and r["wanted"]!=r["value"] for r in rows)==s["wrongTarget"]
        assert s["p95Ms"]==sorted(r["ms"] for r in rows)[37]
    pages=load("page");assert [s["id"] for s in pages["scenes"]]==list(range(8))
    result={}
    for name in ("fixed","sync","value","filter","auto","auto-rgb"):
        d=pages["policies"][name];hits=count=0
        for row,path in zip(pages["scenes"],d["paths"],strict=True):
            assert len(path)==13 and path[0]==0 and path[-1]==63 and all(2<=b-a<=8 for a,b in zip(path,path[1:]))
            if name=="fixed":assert path==[round(i*63/12) for i in range(13)]
            assert len(row["events"])==4 and len(row["sha256"])==64
            for a,b in row["events"]:
                assert 0<=a<b<=64;count+=1;hits+=any(a<=i<b for i in path)
        assert d["hits"]==hits and d["events"]==count==32 and d["reads"]==104;result[name]=hits
    return dict(orders=len(cases),reviewed=24,changes=6,uiCancels=24,readOnlyRestore=True,clockFaults=5,transcriptChecks=13,
        visible=scene["visible"],found=scene["found"],absent=scene["absent"],ambiguous=scene["ambiguous"],edge={p:web[p]["correct"] for p in ("pulse","locator")},page=result)
def soak(directory):
    folder=Path(directory);start=json.loads((folder/"start.json").read_bytes())
    raw=(folder/"samples.ndjson").read_bytes();rows=[json.loads(line) for line in raw.split(b"\n")[:-1] if line.strip()]
    host="stops" in rows[0] if rows else False
    if start["mode"] not in ("8","24","72") or start.get("injected"):raise ValueError("Not an endurance run")
    assert start["tickMs"]==80 and start["device"]=="cpu"
    samples=[r for r in rows if "elapsedMs" in r];assert samples and samples[0]["elapsedMs"]<60000
    for a,b in zip(samples,samples[1:]):
        assert b["elapsedMs"]>a["elapsedMs"] and b["frames"]>a["frames"] and b["periods"]<=b["frames"]
        assert all(b[k]>=a[k] for k in ("periods","adopted","errors","timeouts","restarts","suspend"))
        if host:assert all(b[k]>=a[k] for k in ("stops","maxStopMs"))
    stages={};last=samples[-1]
    faults=[k for k in ("errors","suspend","restarts") if last[k]]
    if last["peakWorkerMiB"]>1536:faults.append("memory")
    if host and last["timeouts"]:faults.append("timeouts")
    if host and last["maxStopMs"]>1500:faults.append("stop latency")
    for h in (8,24,72):
        path=folder/("hours-%s.json"%h);target=h*3600000
        if not path.exists():stages[h]="not-recorded";continue
        state=json.loads(path.read_bytes());assert state["elapsedMs"]>=target and state["target"]==target
        assert any(all(state[k]==v for k,v in s.items()) for s in samples)
        assert state["continuous"]==(not state["suspend"] and state["wallMs"]>=target-500 and state["frames"]>=.95*target/80 and state["adopted"]>0 and state["periods"]==state["frames"] and state["errors"]==state["restarts"]==0 and state["peakWorkerMiB"]<=1536)
        passed=state["continuous"]
        if host:
            passed=passed and state["timeouts"]==0 and state["stops"]>0 and state["maxStopMs"]<=1500
            assert state["passed"]==passed
        stages[h]="passed" if passed else "interrupted"
    return dict(version=start["version"],host=host,hours=stages,continuityFailures=faults,latest=last,ended=(folder/"end.json").exists())
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--soak");args=p.parse_args()
    print(json.dumps(soak(args.soak) if args.soak else audit(),sort_keys=True))
