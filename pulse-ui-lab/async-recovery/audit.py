"""Rebuild the business result and verify the witness, generation and order independently."""
import sys,collections,copy
from pathlib import Path
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from common import cfg,load,save,loadraw,seal,source,identity,headers,other,quant,apps
crashes={"crashQueue":1,"crashAccepted":1,"crashPublished":1,"crashSecond":2,"crashThird":3}
cancelled={"stopQueue","changeQueue","priorRev"};inflight={"stopAccepted","stopPublished","changeAccepted","staleAfter"}
def position(rows,k):
    h=rows[0];field=other if "Record" in h else headers;assert len(h)==len(set(h))==6 and set(h)==set(field)
    cols=[h.index(n) for n in field];idx=[i for i in range(1,6) if rows[i][cols[0]]==k];assert len(idx)==1
    return idx[0],cols
def validate(r):
    s,kind=r["seed"],r["case"];label,expected,amount=cfg["cases"][kind]
    before,original=source(s,kind);assert before==r["before"] and r["firstKey"]==original
    key="K"+str(int(original[1:])%5+1) if kind=="changeQueue" else original
    assert key==r["key"] and r["status"]==expected and len(r["published"])==amount,(s,kind,expected,r["status"],amount,len(r["published"]))
    events=r["trace"];stages=[v["stage"] for v in events];times=[v["at"] for v in events]
    assert times==sorted(times) and stages[0]=="initial" and stages[-1]==expected
    assert [v["g"] for v in events]==sorted(v["g"] for v in events)
    assert stages.count("published")==amount and stages.count("receipt")==len(r["proof"]) and stages.count("queued")==len(r["requests"])
    plan={(v["operation"],v["step"],v["attempt"]):v for v in r["requests"]};assert len(plan)==len(r["requests"])
    assert len(set(v["token"] for v in plan.values()))==len(plan)
    for item in events:
        if item["stage"] in ("queued","accepted"):assert item["g"]==plan[item["op"],item["step"],item["attempt"]]["epoch"]
    proofs={t["token"]:t for t in r["proof"]};assert len(proofs)==len(r["proof"])
    fresh=2 if kind=="changeQueue" else 1;confirmed=0;late=0;post_stop=0;holds=0;intervals=[];readbacks=[]
    seq=[1,3] if kind=="branch" else list(range(1,amount+1));assert [v["step"] for v in r["published"]]==seq
    for i,v in enumerate(r["published"]):
        step=v["step"];app="word" if step==2 else "excel";field=3 if step==1 else 4;doc=before[app]
        assert (v["epoch"],v["key"],v["app"])==(fresh,key,app)
        req=next(t for t in r["requests"] if v["token"]==t["token"]);assert (req["step"],req["epoch"],req["operation"])==(step,fresh,"b" if fresh==2 else "a")
        row,cols=position(doc,key);instance=doc[row][cols[1]];assert instance==f"I{int(step==2)}-{s}-{key[1:]}"
        assert req["scope"]==identity([key,[f"I{a}-{s}-{key[1:]}" for a in range(2)]])
        want=f"OK-{s}-{fresh}-{step}";assert doc[row][cols[field]]!=want
        doc[row][cols[field]]=want;doc[row][cols[5]]="P43-"+req["token"];assert doc==v["rows"],(s,kind,step,"field mismatch")
        timeline=[e for e in events if e["step"]==step and e["op"]==req["operation"] and e["attempt"]==req["attempt"]]
        order=[x["stage"] for x in timeline];required=["queued","accepted","app_open","staged","published"]
        if kind!="expired":required.append("receipt")
        if kind not in ("expired","wrongReceipt"):required.append("settled")
        assert [p for p in order if p in required]==required,(kind,order)
        history=[x for x in events if x["at"]<timeline[order.index("accepted")]["at"]]
        if step>1:assert any((e["stage"]=="settled" and e["step"]==step-1) or (step==3 and e["stage"]=="skip" and kind=="branch") for e in history)
        witness=proofs.get(req["token"])
        if kind=="expired":assert witness is None and "settled" not in order
        else:
            assert witness=={**req,"operation":"other" if kind=="wrongReceipt" else req["operation"],"instance":instance,"value":identity(doc),"file":v["digest"],"state":"applied"}
            if kind=="wrongReceipt":assert "settled" not in order
            else:confirmed+=1;intervals.append(timeline[order.index("settled")]["at"]-timeline[order.index("accepted")]["at"])
        readbacks.append(timeline[order.index("staged")]["total"])
    if kind in ("conflict","replacement","drift","failBranch"):
        app="word" if kind=="failBranch" else "excel";doc=before[app];row,cols=position(doc,key)
        if kind=="conflict":doc[row%5+1][cols[0]]=key
        if kind=="replacement":doc[row][cols[1]]="new-instance"
        if kind=="drift":doc[row][cols[3]]="changed-elsewhere"
        if kind=="failBranch":doc[row][cols[4]]="branch-changed"
        assert r["mutations"]==[dict(app=app,reason=kind,rows=doc)]
    else:assert not r["mutations"]
    assert r["after"]==before and r["waitMs"]==cfg["waitsMs"][s%3]
    assert stages.count("skip")==int(kind=="branch") and stages.count("crash")==int(kind in crashes)
    if kind in crashes:
        assert stages.index("crash")<stages.index("reopen")<stages.index("duplicate_blocked")
        crash=events[stages.index("crash")];assert crash["step"]==crashes[kind]
        if kind=="crashPublished":assert stages.index("published")<stages.index("crash")<stages.index("receipt")
        if kind=="crashQueue":assert "accepted" not in stages
    if kind in cancelled:
        assert "cancelled" in stages and not any(t["op"]=="a" and t["stage"]=="accepted" for t in events)
    if kind in inflight:
        p=stages.index("stop");post_stop=sum(e["stage"]=="published" for e in events[p+1:]);late=sum(e["stage"]=="receipt" for e in events[p+1:])
        assert late==1 and post_stop==int(kind!="stopPublished") and "old_effect" in stages
        assert not any(e["stage"] in ("queued","accepted","grant") for e in events[p+1:])
    if kind in ("delayed","expired"):assert stages.index("timeout")<stages.index("published")
    if kind=="retry":assert stages.index("refused")<stages.index("negative")<stages.index("accepted") and [v["attempt"] for v in r["requests"][:2]]==[1,2]
    if kind=="lateLock":assert "locked" in stages and "published" not in stages
    if kind=="replay":assert stages.index("accepted")<stages.index("duplicate_blocked")<stages.index("published")
    if expected=="completed":assert confirmed==amount and (amount==3 or kind=="branch")
    return dict(case=kind,seed=s,status=expected,steps=amount,attempts=len(plan),confirmed=confirmed,timeout=stages.count("timeout"),
        rejected=stages.count("duplicate_blocked"),crashes=stages.count("crash"),late=late,afterStop=post_stop,skipped=stages.count("skip"),
        duration=r["ms"],service=intervals,office=readbacks,positions=[v["step"] for v in r["published"]])

def audit(group):
    m=load(group+"-capture");records=loadraw(group);seeds=cfg["seeds"] if group=="formal" else cfg["pilot"]
    assert len(records)==len(seeds)*len(cfg["cases"]) and {(r["seed"],r["case"]) for r in records}=={(s,k) for s in seeds for k in cfg["cases"]}
    assert m["pin"]==identity(load(group+"-lock"))
    if group=="formal":assert seal(load(group+"-lock"))==load(group+"-lock")
    graded=[validate(r) for r in records]
    def total(rows):
        return dict(n=len(rows),**{k:sum(v[k] for v in rows) for k in ("steps","confirmed","attempts","crashes","afterStop","late","skipped","timeout","rejected")},
            **{k:sum(v["status"]==k for v in rows) for k in ("completed","stopped","rejected_status","uncertain","review") if k!="rejected_status"},
            refused=sum(v["status"]=="rejected" for v in rows),duration=quant([v["duration"] for v in rows]),
            service=quant([q for v in rows for q in v["service"]]),office=quant([q for v in rows for q in v["office"]]))
    passes=[v["duration"] for v in graded if v["status"]=="completed" and v["steps"]==3]
    outcome=dict(totals=total(graded),completeLatency=quant(passes),three=len(passes),cases={k:total([v for v in graded if v["case"]==k]) for k in cfg["cases"]},rows=graded)
    save(group+"-audit",outcome);print(group,outcome["totals"],outcome["completeLatency"])
if __name__=="__main__":audit(sys.argv[1] if len(sys.argv)>1 else "formal")
