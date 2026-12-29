"""Offline evidence check: no connection, app startup or data mutation."""
from collections import Counter
from pathlib import Path
import json, math, sys
if not __debug__:raise SystemExit("Keep assertions enabled")
folder=Path(__file__).resolve().parents[2]/"results/field-network"
def load(n):return json.loads((folder/(n+".json")).read_bytes())

def phases(part):
    parts=part["events"]
    actions=[r["op"] for r in parts if r["kind"]=="arrived"]
    assert len(actions)==part["connections"]
    assert set(actions)<={"read","dispatch","resolve","inspectStop","requestStop"}
    assert all(set(x)<={"kind","op","step","phase","state"} for x in parts)
    return [v.get("op",v["kind"]) for v in parts]

def ordered(seq,*marks):
    index=0
    for mark in marks:index=seq.index(mark,index)+1

def network(data):
    assert data["sameMachine"] and not data["externalBusinessVerified"]
    assert data["transport"]=="loopback HTTP/1.1, one connection per request"
    expected={
        "late-dispatch":("before-reservation","missing-receipt",[],["intent"]),
        "queued-dispatch":("after-reservation","no-application",["refused"],["refused"]),
        "applied-dispatch":("after-commit","already-applied",["applied"],["applied"]),
        "second-step":("after-reservation","already-applied",["applied","refused"],["applied","refused"]),
        "stop-dropped":(None,"no-application",["refused"],["refused"]),
        "applied-before-retry":(None,"already-applied",["applied"],["applied"]),
        "stop-reply-lost":(None,"no-application",["refused"],["refused"]),
        "owner-changed":(None,"owner-changed",["refused"],["intent"]),
        "lease-expired":("after-reservation","no-application",["refused"],["refused"]),
        "different-store":(None,"no-application",["refused"],["refused"])}
    assert len(data["rows"])==len(expected) and {r["name"] for r in data["rows"]}==set(expected)
    counts=Counter(cases=0,connections=0,writes=0,pending=0,resumedDispatches=0)
    for r in data["rows"]:
        key=r["name"];hold,decision,service,local=expected[key];db=r["db"]
        a,b=phases(r["firstSession"]),phases(r["resumed"])
        assert (r["phase"],r["final"],db["application"],db["ledger"])==(hold,decision,service,local),key
        assert r["prompts"]==db["charges"]==len(local)==a.count("dispatch") and a.count("requestStop")==1
        writes=service.count("applied");pending="intent" in local
        assert db["writes"]==writes and db["revision"]==10+writes and db["ownerReplaced"]==(key=="owner-changed")
        assert db["fences"]==db["localStops"]==1 and r["repeated"]==(service[-1] if service else "absent")
        assert r["completed"]==(None if pending else writes) and r["status"]==("pending" if pending else "stopped")
        assert a.count("committed")==writes and a.count("ticket-queued")==len(service)
        assert b[0]=="inspectStop" and "dispatch" not in b and not any(n in b for n in ("ticket-queued","committed"))
        retry=key in {"stop-dropped","applied-before-retry","different-store"}
        assert r["retry"]==retry and b.count("requestStop")==int(retry)
        assert a.count("fence-committed")+b.count("fence-committed")==1
        assert r["initial"]==("stop-unavailable" if retry or key=="stop-reply-lost" else decision)
        assert r["probed"]==("stop-unconfirmed" if retry else decision)
        assert r["alternate"]==("journal-changed" if key=="different-store" else None)
        assert r["submission"]==("deadline" if key=="lease-expired" else "cancelled" if hold else "missing-receipt")
        if hold:
            ordered(a,"dispatch","held","transport-closed","released")
            if key=="lease-expired":ordered(a,"released","late-settle","fence-committed")
            else:ordered(a,"held","fence-committed","released","late-denied" if key=="late-dispatch" else "late-settle")
            assert r["late"]==r["repeated"]
        if retry:
            ordered(a,"requestStop","drop-before-fence");ordered(b,"inspectStop","requestStop","fence-committed","inspectStop")
        if key=="applied-before-retry":ordered(a,"drop-before-fence","committed")
        if key=="stop-reply-lost":ordered(a,"requestStop","fence-committed","drop-after-fence")
        if key=="owner-changed":ordered(a,"owner-rotated","requestStop","fence-committed")
        if not pending:ordered(b,"inspectStop","read","resolve","read","verify-late","inspectStop","read","resolve","read")
        counts.update(cases=1,writes=writes,pending=int(pending),resumedDispatches=b.count("dispatch"),
            connections=r["firstSession"]["connections"]+r["resumed"]["connections"])
    assert dict(counts)==data["counts"]
    return dict(counts)

def budget(r):
    assert r["hostCount"]==1 and r["physicalHostsVerified"] is False
    b=r["race"];claims=b["results"]
    assert sorted(q["op"] for q in claims)==[64,65,66,67]
    assert b["before"]==dict(attempts=63,pending=0,applied=0,refused=63,scopes=[63])
    assert b["after"]==dict(attempts=64,pending=0,applied=1,refused=63,scopes=[64])
    assert all(c["approvals"]==1 and c["dispatches"]==c["writes"]==c["operations"] for c in claims)
    assert sorted((c["status"],c["reason"],c["dispatches"]) for c in claims)==[("advanced","verified",1)]+[("blocked","workspace-budget",0)]*3
    assert r["other"]["writes"]==r["other"]["approvals"]==1
    v=r["revision"];assert v["first"]["status"]==v["second"]["status"]=="refused"
    assert 0<=v["attemptGapMs"]<=250 and v["early"]["reason"]=="backoff"
    assert v["exhausted"]["reason"]==r["full"]["reason"]=="workspace-budget"
    for item in (r["full"],v["early"],v["exhausted"]):assert item["approvals"]==item["dispatches"]==item["writes"]==0
    assert r["steady"]==dict(attempts=67,pending=0,applied=2,refused=65,scopes=[1,2,64])
    for mark,item in zip((30000,60000,90000,120150),r["probes"],strict=True):
        at,wall=item["elapsedMs"],item["wallMs"];q=item["result"]
        assert math.isfinite(at) and mark<=at<mark+5000 and abs(wall-at)<500 and q["op"]==68
        if mark<120000:
            assert q["reason"]=="workspace-budget" and q["approvals"]==q["dispatches"]==q["writes"]==0
        else:
            assert wall>=120000 and q["reason"]=="verified" and q["approvals"]==q["dispatches"]==q["writes"]==1
    assert r["final"]==dict(attempts=68,pending=0,applied=3,refused=65,scopes=[1,1,2])
    return dict(contenders=len(claims),lastSlotDispatches=sum(c["dispatches"] for c in claims),
        maxCharges=b["after"]["attempts"],newApprovalAfterMs=r["probes"][-1]["elapsedMs"],physicalHostsVerified=False)

if __name__=="__main__":
    checked={"network":network(load("network-stop"))}
    if "--network-only" not in sys.argv:checked["budget"]=budget(load("budget"))
    print(json.dumps(checked,sort_keys=True))
