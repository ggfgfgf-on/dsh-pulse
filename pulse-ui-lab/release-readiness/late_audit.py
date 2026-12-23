"""Reconstruct each mutation without trusting the writer or summary."""
from pathlib import Path
from collections import Counter
import sys,copy
sys.path.insert(0,str(Path(__file__).resolve().parent))
from package_review import root,load,sha,store
p=load("late-plan")
def verify(r):
    k,m,s=r["case"],r["mode"],r["seed"];phase=p["cases"][k][1];choice=p["cases"][k][3];signal=p["cases"][k][2]
    assert r["status"]==p["expected"][k][list(p["variants"]).index(m)],(k,m,r["status"])
    state=["Draft",s%11+1,s%7+1];assert r["first"]==state;events=r["trace"];initial=state[:];mutations=0;late=0;prior=0;pending=True
    steps=[e["step"] for e in events];assert steps[:2]==["open","open"] and steps.count("release")==1
    early=k in ("early","decline","between","aba","handoff");assert (steps.index("release")<steps.index("handover"))==early
    assert (steps.index("read")<steps.index("release"))==(k=="later")
    assert steps.count("handover")==1+int(k=="handoff") and steps.count("read")==1+int(early)
    assert steps.count("edit")==int(k in ("after","same","stopped","changed","between"))+2*int(k=="aba")
    for i,e in enumerate(events):
        a=e["step"];assert e["ms"]>=prior;prior=e["ms"];count=None
        assert e["actor"]==("old" if i==0 or a=="release" else "new")
        if a=="handover":state[2]+=1;count=1
        elif a=="edit":
            state[0]="Ready" if k=="same" or k=="aba" and mutations==1 else "Revised";state[1]+=1;count=1;mutations+=1
        elif a=="release":
            assert pending;pending=False;count=int(m=="plain" or initial[:2]==state[:2] and (m=="version" or initial[2]==state[2]))
            if count:
                if not early:late+=1
                state[0]="Ready";state[1]+=1
        else:assert a in ("open","read")
        assert e["snapshot"]==state and e["count"]==count,(k,m,i)
    assert r["final"]==state and not pending
    app=events[steps.index("read")]["snapshot"];desk=events[max(steps.index("release"),steps.index("read"))]["snapshot"]
    projection=r["projection"];assert projection["signal"]==signal and projection["observed"]==app[0] and projection["file"]==(None if k=="missing" else desk[0])
    assert projection["revision"]==(None if m=="plain" else app[1])
    assert r["review"]["canOffer"]==early and not r["review"]["canResend"]
    if early:
        out=r["choice"];assert out["status"]==r["status"] and not out["actionable"] and not out["canResend"] and r["replay"]["status"]=="expired"
        assert out["ifValueOnly"]==(k in ("early","aba"))
    else:assert r["choice"]==r["replay"]==None and r["status"]==r["review"]["status"]
    return Counter(runs=1,early=int(early),late=late,rejected=int(not early)-late,overwritten=int(late and k in ("after","stopped","changed")),same=int(late and k=="same"),stopLate=int(late and signal!="run"),aba=int(k=="aba" and r["choice"]["ifValueOnly"]),adopted=int(r["status"]=="adopted"),replay=int(early))
def audit():
    data=load("late-records");assert data["distinctProcesses"]==4 and data["unrelatedChanges"]==0
    for n,h in data["locks"].items():assert sha((root/n).read_bytes())==h,n
    rows=data["rows"];assert len(rows)==144 and {(r["seed"],r["case"],r["mode"]) for r in rows}=={(s,k,m) for s in p["seeds"] for k in p["cases"] for m in p["variants"]}
    totals={k:Counter() for k in p["variants"]};states={k:Counter() for k in totals}
    for r in rows:totals[r["mode"]].update(verify(r));states[r["mode"]][r["status"]]+=1
    failures=0
    for k in p["cases"]:
        for f in ("count","owner","status","revision"):
            r=copy.deepcopy(next(r for r in rows if r["case"]==k));e=next(t for t in r["trace"] if t["step"]=="release")
            if f=="count":e["count"]=1-e["count"]
            if f=="owner":e["snapshot"][2]+=1
            if f=="status":r["status"]="forced"
            if f=="revision":r["projection"]["revision"]=-3
            try:verify(r)
            except AssertionError:failures+=1
            else:raise AssertionError((k,f))
    report=dict(totals=totals,states=states,mutations=failures,runs=len(rows));store("late-audit",report);print(report)
if __name__=="__main__":audit()
