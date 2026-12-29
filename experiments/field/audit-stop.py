"""Verify stored stop/cancel traces, using no Office, profile, network or browser."""
from pathlib import Path
from collections import Counter
import json
if not __debug__:raise SystemExit("Keep assertions enabled")
base=Path(__file__).resolve().parents[2]/"results/stop-transport"
expected={
    "before-fence":(82,False,"pending",True,"no-application","refused",1,0,1),
    "settled-offline":(82,False,"pending",True,"already-applied","applied",1,1,1),
    "after-fence":(83,False,"stopped",False,"no-application","refused",1,0,1),
    "settled-first":(0,True,"stopped",False,"already-applied","applied",1,1,1),
    "partly-written":(0,True,"stopped",False,"already-applied","refused",2,1,1),
    "cancel-before-send":(0,False,"stopped",False,"no-reservation","no-request",0,0,0),
    "database-replaced":(0,False,"pending",True,"no-application","refused",1,0,1),
}
def verify(data,extended):
    rows=data["rows"];names=set(expected)
    if not extended:names.remove("settled-offline")
    assert {r["name"] for r in rows}==names and len(rows)==len(names)
    totals=Counter()
    for r in rows:
        n=r["name"];events=r["afterRestart"]
        actual=tuple(r[k] for k in ("exit","firstFence","probe","retry","final","late","operations","writes","fences"))
        assert actual==expected[n],n
        assert r["approvals"]==r["operations"] and 0<=r["writes"]<=r["operations"]
        assert set(events)<={"read","resolve","requestStop","inspectStop","settle","totals"}
        assert events.count("requestStop")==int(r["retry"]) and events.count("settle")==1
        if r["retry"]:assert events.index("inspectStop")<events.index("requestStop")<events.index("settle")
        if r["fences"]:
            assert events.count("inspectStop")>=2 and events.count("resolve")>=2*r["operations"]
        for k in ("approvals","operations","writes","fences","retry"):totals[k]+=r[k]
        totals["redispatches"]+=events.count("dispatch")
        totals["cases"]+=1
    return dict(totals)
def verify_advice(data):
    assert data["approvals"]=="fixture only" and data["host"]=="isolated DSH" and data["input"]=="generated orders"
    assert (data["training"],data["holdout"],len(data["rows"]))==(8,4,8)
    corrected=0;read_count=0
    for i,row in enumerate(data["rows"]):
        changed=row["corrected"];assert changed==(i%2==1)
        corrected+=changed;read_count+=2*(3+int(changed))
        assert row["revisions"]==[int(changed)+k for k in range(3)]
        expected=["checked","stored"] if row["steps"]==["inspect","save"] else ["review","stored"]
        assert row["steps"] in (["inspect","save"],["forward","finalize"]) and row["terminal"]=="already-at-goal"
        assert row["observed"]==row["predictions"]==expected
        if changed:assert data["rows"][i-1]["steps"]!=row["steps"]
    assert data["faults"]=={k:("expired-plan" if k=="stop" else "stale-or-replaced") for k in ("same-revision","replaced","generation","reregister","stop")}
    read_count+=2*(2*len(data["faults"])-1)
    assert read_count==data["reads"]==74
    return dict(orders=len(data["rows"]),corrections=corrected,reads=read_count,abstentions=len(data["faults"]))

if __name__=="__main__":
    initial=verify(json.loads((base/"runs.json").read_bytes()),False)
    extended=verify(json.loads((base/"replay.json").read_bytes()),True)
    live=verify_advice(json.loads((base/"advice.json").read_bytes()))
    print(json.dumps({"initial":initial,"extended":extended,"live":live}))
