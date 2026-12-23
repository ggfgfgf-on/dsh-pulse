"""Check raw SQLite snapshots, request sequence and external mutations without calling the controller."""
import sys,math,statistics,hashlib,json,gzip,collections,copy
from pathlib import Path
base=Path(__file__).resolve().parent
def read(n):return json.loads((base/(n+".json")).read_bytes())
def sha(b):return hashlib.sha256(b).hexdigest()
def save(n,v):
    f=base/(n+".json")
    if f.exists():assert read(n)==v,n
    else:
        with f.open("x",encoding="utf8") as out:json.dump(v,out,indent=1,ensure_ascii=False,allow_nan=False)
def pct(values):return [round(float(x),4) for x in (statistics.median(values),sorted(values)[math.ceil(len(values)*.95)-1],max(values))] if values else [None]*3
plan=read("plan")
def raw(tag):
    capture=read(tag+"-capture");blob=(base/(tag+"-records.json.gz")).read_bytes();assert capture["hash"]==sha(blob)
    stamps=read(tag+"-lock")
    if tag=="formal":assert all(sha((base/n).read_bytes())==h for n,h in stamps.items())
    result=json.loads(gzip.decompress(blob));assert len(result)==capture["rows"];return result
def validate(r):
    seed=r["seed"];case=r["kind"];_,cut,phase,state,writes=plan["cases"][case]
    db=r["files"];events=r["trace"];names=[q["event"] for q in events];trace=[q["ms"] for q in events]
    assert trace==sorted(trace) and names[-1]=="final" and names[0]=="start"
    assert events[-1]["result"]==r["result"]==state,(seed,case,r["result"],state)
    runs=r["processes"];assert len(runs)==2+int(case=="again") and len({p["session"] for p in runs})==len(runs)
    assert len({p["owner"] for p in runs})==len(runs)==len(db["leases"])
    for n,p in enumerate(runs):
        assert p["round"]==n and len(set(p["pids"]))==3 and db["leases"][n]==dict(fence=n+1,owner=p["owner"],session=p["session"])
        if n==len(runs)-1:continue
        assert [q["pid"] for q in p["exits"]]==p["pids"] and [q["role"] for q in p["exits"]]==["host","controller","service"]
        assert all(t["code"]!=0 or t["signal"] for t in p["exits"])
        assert set(p["pids"]).isdisjoint(runs[n+1]["pids"])
    for e in ("all_down","restart","expired_permission"):assert names.count(e)==len(runs)-1
    assert names.count("stale_blocked")==((len(runs)-1) if phase!="empty" else 0)
    if case=="collision":assert next(x for x in events if x["event"]=="race")["winners"]==1
    if case=="duplicate":assert "duplicate_blocked" in names and "payload_blocked" in names
    src=db["source"][0];task=db["task"][0];spec=json.loads(task["plan"])
    assert task["owner"]==src["owner"]==runs[-1]["owner"] and task["fence"]==src["fence"]==len(runs)
    assert src["ws"]==("wrong" if case=="cross" else "warehouse") and src["revision"]==(2 if case=="rollback" else 1)
    signal="stop" if case in ("stop","stopBefore","stopLast") else "change" if case=="reroute" else "run"
    assert task["signal"]==signal;observed=[x for x in events if x["event"]=="query" and x["round"]>0]
    assert observed and all(x["signal"]==signal for x in observed) and observed[-1]["result"]==state
    assert not any(x["event"] in ("grant","intent","accepted") for x in events[names.index("all_down"):] if signal!="run")
    if phase=="transaction":
        assert observed[0]["server"][-1]=="accepted" and "rollback_seen" in names
        assert observed[0]["values"]!=next(q["values"] for q in events if q["event"]=="inside")
    if phase in ("transaction","pending"):assert observed[0]["result"]=="waiting" and names.count("resume_service")==1
    if case=="offline":assert observed[0]["server"] is None
    if phase=="negative":assert observed[0]["reason"]=="denied" and names.count("denied")==1+int(case=="limit")
    assert names.count("grant")==names.count("intent")==len(db["intents"])+int(phase=="negative")
    identity="batch"+str(seed);job="order"+str(seed);a=17+seed%11;m=seed%4+1;z=0 if case=="branch" else m
    desired=[[a,0,0,0,0],[a-m,m,0,0,0],[a-m,m,z,0,0],[a-m,0,z,m,0],[a-m,0,0,m,1]]
    assert spec["instance"]==identity and spec["job"]==job and spec["initial"]==desired[0] and spec["workspace"]=="warehouse"
    assert spec["plan"]==[dict(key=job+"_"+str(i),after=desired[i]) for i in range(1,5)]
    actual=db["journal"];cols=["Qty","Held","Checked","Moved","Finished"]
    def check_event(v,old,new):
        assert v["id"]==2 and [v["old"+k] for k in cols]==old and [v["new"+k] for k in cols]==new
    steps=[1,3,4] if case=="branch" else list(range(1,writes+1))
    assert len(actual)==writes+int(case=="drift") and names.count("applied")==writes
    assert [x["step"] for x in events if x["event"]=="applied"]==steps and names.count("skipped")==int(case=="branch")
    for j,k in enumerate(steps):check_event(actual[j],desired[k-1],desired[k])
    final=desired[steps[-1] if steps else 0].copy()
    if case=="drift":
        original=final.copy();final[1]+=2;check_event(actual[-1],original,final)
    assert len(db["catalog"])==6
    for i,v in enumerate(db["catalog"]):
        assert v["id"]==i and v["instance"]==(("other" if case=="changed" else identity) if i==2 else "旁路"+str(i))
        assert [v[k.lower()] for k in cols]==(final if i==2 else [40+i,0,0,0,0]),(i,case)
    by_key={r["bkey"]:json.loads(r["payload"]) for r in db["receipts"]};assert len(by_key)==len(db["receipts"])==writes+int(case=="branch")-int(case=="missing")
    assert len(db["operations"])==writes+int(case in ("limit","branch"))
    assert len(db["intents"])==len(db["operations"])+int(case=="intent")
    for j,v in enumerate(db["intents"],1):
        assert v["step"]==j and v["bkey"]==job+"_"+str(j) and v["owner"]==runs[v["fence"]-1]["owner"]
        assert v["attempt"]==1+int(j==1 and phase=="negative")
        assert v["verified"]==int(j<=sum(t["verified"] for t in db["intents"]))
    for j,item in enumerate(db["operations"],1):
        key=job+"_"+str(j);intent=db["intents"][j-1];result="denied" if case=="limit" else "skipped" if case=="branch" and j==2 else "applied"
        want=dict(job=job,instance=identity,key=key,revision=1,attempt=intent["attempt"],step=j,before=desired[j-1],after=desired[j])
        assert item["bkey"]==key and item["state"]==result and json.loads(item["body"])==want and item["fence"]==intent["fence"]
        if result=="denied" or (case=="missing" and j==cut):assert key not in by_key;continue
        if case=="wrong" and j==cut:want["instance"]="other"
        if case=="fork" and j==2:want["step"]=7
        assert by_key[key]=={**want,"state":result}
    if state=="done":assert all(v["verified"] for v in db["intents"]) and len(db["intents"])==4 and final==desired[4]
    return dict(seed=seed,kind=case,status=state,writes=writes,cycles=len(runs)-1,oldBlocked=names.count("stale_blocked"),skips=names.count("skipped"),
      retried=int(phase=="negative"),handoff=observed[0]["result"],prefix=observed[0]["prefix"],checkpoint=observed[0]["verified"],steps=len(events),
      initial=desired[0],final=final,query=observed[0]["elapsed"],events=names,full=round(observed[0]["ms"]-next(t["ms"] for t in events if t["event"]=="all_down"),4))
def summarize(vals):
    return dict(count=len(vals),**{k:sum(v["status"]==k for v in vals) for k in ("done","unknown","review","stopped")},
        **{k:sum(v[k] for v in vals) for k in ("writes","cycles","oldBlocked","skips","retried","steps")},full=pct([x["full"] for x in vals]),query=pct([x["query"] for x in vals]))
def audit(group):
    rows=raw(group);seeds=plan["pilot" if group=="pilot" else "seeds"];assert len(rows)==len(seeds)*len(plan["cases"])
    assert len({(v["kind"],v["seed"]) for v in rows})==len(rows);assert all(v["seed"] in seeds for v in rows)
    vals=[validate(r) for r in rows];out=dict(summary=summarize(vals),cases={k:summarize([v for v in vals if v["kind"]==k]) for k in plan["cases"]},details=vals)
    save(group+"-audit",out);print(group,out["summary"])
if __name__=="__main__":audit(sys.argv[1] if len(sys.argv)>1 else "formal")
