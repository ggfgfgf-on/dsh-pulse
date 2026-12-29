"""Offline verification of local workbook, Edge and isolated CPU evidence. No live application calls."""
import json
from pathlib import Path

if not __debug__:raise SystemExit("Keep assertions enabled")
base=Path(__file__).resolve().parents[2]/"results/field-63"

def read(name):
    return json.loads((base/(name+".json")).read_bytes())

def workbook():
    row=read("delivery-review");flags=row["sources"]
    assert row["inputsUnchanged"] and row["create"]["office"]=="Excel" and row["word"]["office"]=="Word"
    assert row["create"]["version"]==row["word"]["version"]=="16.0"
    assert row["word"]["checkedRows"]==row["exercise"]["delivered"]==1
    assert row["before"]["exit"]==71 and row["after"]["exit"]==72
    assert row["reopen"]["after"]=="pending" and row["reopen"]["before"]=="absent" and row["reopen"]["reissued"]==0
    assert row["ui-cancel"]==dict(runs=24,escapeBefore="no-file",escapeAfter="verified",responsive=True)
    assert row["receipts"]==dict(intents=4,completed=1,metadataOnly=True)
    assert all(flags[k] is True for k in ("excelSave","rereadUpdatedCell","originalRewritten","identicalReplacement","exclusiveLock",
        "expiredDialogBlocked","changedDialogBlocked","rename","unrelatedKept","freshReviewKept","staleOutputAbsent"))
    assert all(0<=flags[k]<6000 for k in ("rewriteWaitMs","swapWaitMs"))
    return dict(version=row["word"]["version"],cancelTests=row["ui-cancel"]["runs"],rewriteMs=flags["rewriteWaitMs"],swapMs=flags["swapWaitMs"])

def labels():
    doc=read("labels-live");summary=doc["summary"];rows=doc["rows"]
    expected={
        "candidate":"nested-zh ja-svg ko-icon ar-rtl fr-nfc full-width img-alt emoji hidden-sibling private-sibling moved",
        "ambiguous":"duplicate duplicate-pinned",
        "missing":"private hidden hidden-icon private-title editable input external-id conflicting-icons partial-left partial-top covered-later offscreen renamed",
        "unstable":"no-key no-instance", "replaced":"new-key replaced", "state":"busy disabled-parent",
        "incomplete":"truncated", "changing-snapshot":"revision"}
    cases={name:status for status,names in expected.items() for name in names.split()}
    assert len(cases)==len(rows)==len(set(r["name"] for r in rows))==34
    assert all(r["actual"]==r["wanted"]==cases[r["name"]] and r["authorized"] is False for r in rows)
    twice={"covered-later","renamed","new-key","replaced","revision"}
    assert all(r["reads"]==(2 if r["actual"]=="candidate" or r["name"] in twice else 1) for r in rows)
    assert summary==dict(scenarios=len(rows),candidates=sum(r["actual"]=="candidate" for r in rows),reads=sum(r["reads"] for r in rows),
        mismatches=0,privateTextReturned=False,structureOnlyLabelReturned=False,actions=0)
    return summary

def host(mode):
    src=read(mode+"/start");result=read(mode+"/"+mode);end=read(mode+"/end");injected=mode=="timeout-check"
    assert src["device"]=="cpu" and src["mode"]==mode and src["injected"] is injected and src["tickMs"]==80
    assert src["timeoutSource"]=="period.timeouts" and len(src["model"])==64 and len(src["pins"])>=8
    rows=[json.loads(s) for s in (base/mode/"samples.ndjson").read_bytes().splitlines()]
    assert rows[0]["frames"]==1 and all(r["periods"]==r["frames"] and r["adopted"]<=r["frames"] for r in rows)
    assert all(b["elapsedMs"]>a["elapsedMs"] and b["frames"]>a["frames"] for a,b in zip(rows,rows[1:]))
    assert all(result[k]==v for k,v in rows[-1].items()) and result["target"]==8000<=result["elapsedMs"]
    assert result["wallMs"]>=7500 and result["stops"]>=1 and result["maxStopMs"]<=1500 and result["adopted"]>0
    assert result["passed"] is True and result["continuous"] is False and not list((base/mode).glob("hours-*.json"))
    assert end["closed"] and end["completed"]==1 and end["exitCode"]==0 and end["frames"]==result["frames"]
    assert end["stops"]==result["stops"]+1 and end["maxStopMs"]<=1500
    assert result["timeouts"]==result["notices"]==result["errors"]==result["restarts"]==int(injected)
    events=[e for r in rows for e in r["events"]]
    if injected:
        late,restart=events
        assert late["kind"]=="timeout" and late["fixed"] and late["delta"]==1 and restart["kind"]=="worker-closed"
        assert all(late[k]==restart[k] for k in ("epoch","seq","frame"))
        marker=next(r for r in rows if r["frames"]==late["frame"])
        assert marker["timeouts"]==1 and result["postRecovery"]==result["adopted"]-marker["adopted"]>0
    else:assert not events and result["postRecovery"]==0
    return {k:result[k] for k in ("periods","timeouts","notices","restarts","postRecovery","maxStopMs")}

def scene():
    r=read("scene-duration");q=r["actual"];w=r["windows"]
    assert r["seconds"]==300 and r["hz"]==12 and 299850<=r["wallMs"]<=300500
    assert r["status"]=="ended" and r["firstFrame"]==1 and r["finalFrame"]==3600 and r["skipped"]==0
    assert q["frames"]==3600 and q["frames"]*2==q["expectedVisible"]+q["absent"]+q["ambiguous"]
    # The 360-frame source has 52 single losses, 43 joint losses and 14 duplicates.
    assert q["absent"]==(52+2*43)*10 and q["ambiguous"]==14*10
    assert q["expectedVisible"]>=q["found"]>=q["expectedVisible"]*.93 and r["afterLongLoss"]==[20,10]
    assert not any(q[k] for k in ("leaks","wrong","early","staleReturn","relationsDuringLoss"))
    assert not r["positionAtEnd"] and not r["retainedRelations"] and r["events"]<=64
    assert len(w)==r["sampled"]==10 and sum(a["frames"] for a in w)==q["frames"]
    for i,a in enumerate(w):
        assert a["fromMs"]==30000*i<=a["lastMs"]<30000*(i+1)
        assert a["frames"]==a["complete"]+a["mixed"]+a["withheld"] and a["withheld"]>=30 and a["mixed"]>=40
    assert sum(2*a["complete"]+a["mixed"] for a in w)==q["found"]
    return dict(frames=q["frames"],found=q["found"],withheldWhileVisible=q["expectedVisible"]-q["found"],intervals=len(w))

def clock():
    r=read("host-clock");tests=r["checks"]
    assert r["physicalDevicesVerified"] is False and r["dataReads"]==r["actions"]==0
    assert len(tests)==11 and all(t["count"]==6 and 0<=t["widthMs"]<=t["worstMs"]<=80 for t in tests)
    assert r["successfulProbes"]==sum(t["count"] for t in tests)==66
    assert r["rejected"]==["over-budget","sequence","id","rollback","jump","reconnect","stop"]
    assert r["issued"]==r["successfulProbes"]+2*(len(r["rejected"])-1)+1 and r["reconnected"]
    assert r["expiredAfterMs"]>=60000
    return dict(sameMachine=True,successfulProbes=66,refused=len(r["rejected"]),expiredAfterMs=r["expiredAfterMs"])

def runtime():
    rows=[]
    for prefix in ("worker-","worker-natural-"):
        a,b=read(prefix+"baseline"),read(prefix+"reused")
        assert a["model"]==b["model"] and a["source"]!=b["source"] and a["python"]==b["python"]
        assert a["frames"]==b["frames"]==16000 and a["budgetMs"]==b["budgetMs"]==40
        for sample in (a,b):
            assert ("initialState" in sample)==(prefix=="worker-natural-")
            assert sample["automaticCollections"][2]==len(sample["fullPauses"])
            assert all(0<n<=16000 and ms>0 and collected>=0 for n,ms,collected in sample["fullPauses"])
            assert sample["rssMedianUs"]>0 and 0<sample["used"]<=16000 and 0<sample["peakMiB"]<=1536
        rows.append([a["rssMedianUs"],b["rssMedianUs"]])
    failed=read("interrupted");assert failed["combined"] is False and len(failed["runs"])==3
    for r in failed["runs"]:
        assert not r["continuous"] and r["hourCheckpoints"]==[]
        assert 0<r["firstRestart"]["restarts"]<=r["last"]["restarts"]
        assert r["firstRestart"]["elapsedMs"]<=r["last"]["elapsedMs"]<8*3600000
        assert len(r["startSHA"])==len(r["logSHA"])==64
    assert failed["runs"][2]["firstRestart"]["events"][0]["fixed"] is True
    return dict(workingSetUs=rows,interrupted=[x["last"]["elapsedMs"]//60000 for x in failed["runs"]])

def voice():
    r=read("turn-order");assert r==dict(checkedCount=20,windows=32,transcriptsOnly=True,modelCalls=0,authorized=0)
    return r

if __name__=="__main__":
    a,b=read("smoke/start"),read("timeout-check/start")
    assert a["pins"]==b["pins"] and a["model"]==b["model"] and a["processId"]!=b["processId"]
    print(json.dumps(dict(scene=scene(),clock=clock(),voice=voice(),runtime=runtime(),office=workbook(),edge=labels(),smoke=host("smoke"),fault=host("timeout-check")),sort_keys=True))
