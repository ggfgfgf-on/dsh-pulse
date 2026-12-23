"""Check raw SQLite snapshots, network sequence and external mutations without calling the controller."""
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
columns=["available","reserved","batch","checked","approved","boxed","staged","shipped"]
boundary={"ttlBefore":59,"ttlExact":60,"ttlLater":179,"ttlGone":180,"purgeRetry":181}
def validate(r):
    kind=r["kind"];seed=r["seed"];_,cut,expected,n=plan["cases"][kind];db=r["files"];tr=r["trace"];wire=r["wire"];service=r["serviceTrace"];run=r["sessions"]
    assert sorted(v["ms"] for v in tr)==[v["ms"] for v in tr];assert tr[-1]["type"]=="end" and tr[-1]["status"]==r["status"]==expected,(kind,r["status"],expected)
    def get(tag):return [e for e in tr if e["type"]==tag]
    prior_pending=kind=="stopOffline" and seed in plan["pilot"]
    if prior_pending:n=1
    if kind=="stopOffline" and not prior_pending:
        q=get("read_paused");w=get("independent_settlement");assert len(w)==1 and len(q)==2 and q[0]["ms"]<=w[0]["ms"]<=q[1]["ms"]
    sessions={h["session"] for h in run};owners={h["owner"] for h in run};exits=get("exit")
    rounds={"many":3,"claimGap":2,"plain":0}.get(kind,1);assert len(owners)==len(sessions)==len(run)==rounds+1
    assert len(exits)==len(get("revoked"))==rounds and [h["round"] for h in run]==list(range(rounds+1))
    for i,e in enumerate(exits):
        assert e["roles"]==(["host","controller"] if i==1 and kind=="claimGap" else ["host","controller","service"])
        assert e["hard"]==len(e["roles"]) and all(run[i][p]!=run[i+1][p] for p in e["roles"])
    assert all(v["status"] in ("snapshot","duplicate","applied","skipped","fenced","marker","past_step","denied","accepted","won","lost") for v in service)
    # Every forwarded, complete message must have an independent counterpart. No synthetic success for half packets.
    collect=collections.Counter((e["op"],e["request"],e["status"],e["step"],e["fence"],e["serial"]) for e in service)
    actual=collections.Counter((e["kind"],e["request"],e["reply"],e["step"],e["fence"],e["version"]) for e in wire if e.get("reply") not in (None,"cache"))
    assert collect==actual,(kind,collect-actual,actual-collect)
    messages=[v for v in wire if v["kind"]=="deliver" and v["mode"] not in ("late","duplicate")];sent=get("send")
    assert [(x["step"],x["request"]) for x in sent]==[(x["step"],x["request"]) for x in messages]
    assert len(set(x["request"] for x in sent))==len(sent)
    assert len(sent)==len(db["intents"])+int(kind in ("refused","limit"))
    assert len(get("drafted"))+len(get("draft_restored"))==len(sent)+int(kind=="outbox")
    assert not db["draft"] and len(get("not_sent"))==len(get("draft_restored"))==int(kind=="outbox")
    for s,w in zip(sent,messages,strict=True):
        assert s["status"]=={"hold":"closed","cut":"closed","timeout":"timeout","partial":"truncated","drop":"closed","half":"closed"}.get(w["mode"],w.get("reply")),(kind,w)
        if w["mode"] in ("half","drop"):assert not any(z["request"]==w["request"] for z in service)
        if w["mode"] in ("cut","timeout","partial"):assert w.get("reply") in ("applied","accepted")
        receipt=[q for q in tr if q["ms"]<=s["ms"] and q["round"]==s["round"] and q["type"]=="activated"];assert len(receipt)==1 and receipt[0]["fence"]==w["fence"]
    mode={"drop":"drop","incomplete":"half","acceptLost":"cut","commitLost":"cut","partialReply":"partial","lastLost":"cut","timeout":"timeout","oldFirst":"hold","newFirst":"hold","many":"cut"}.get(kind)
    special=[v for v in messages if v["mode"]!="normal"];assert len(special)==(3 if kind=="many" else int(bool(mode))) and all(v["mode"]==mode for v in special)
    control=db["control"][0];task=db["task"][0];spec=json.loads(task["plan"]);clock=boundary.get(kind,0);assert control["clock"]==clock and control["ttl"]==60 and control["dedup"]==180
    signal={"pendingStop":"stop","stopOffline":"stop","changed":"change"}.get(kind,"run");assert task["signal"]==signal
    if signal!="run":assert not [v for v in tr if v["type"] in ("send","drafted") and v["round"]>0]
    won=[x for x in service if x["op"]=="claim" and x["status"]=="won"];assert [x["fence"] for x in won]==list(range(1,len(won)+1))
    assert len(won)==control["fence"]==1+rounds-int(kind=="claimBefore") and task["owner"]==control["owner"] and task["fence"]==control["fence"]
    assert len(db["leases"])==len(get("activated"))==len(won)-int(kind=="claimGap")
    for l,a in zip(db["leases"],get("activated"),strict=True):
        s=run[a["round"]];assert l==dict(owner=s["owner"],session=s["session"],fence=a["fence"])
    if kind=="double":assert len(get("race"))==1 and get("race")[0]["won"]==1 and sum(e["status"]=="lost" for e in service)==1
    if kind in ("claimLost","claimBefore"):assert get("claim")[1]["reply"]=="unconfirmed"
    if kind in ("newFirst","oldFirst"):
        q=next(t for t in wire if t["mode"]=="late");assert q["reply"]==("applied" if kind=="oldFirst" else "fenced")
        assert (wire.index(q)<[i for i,x in enumerate(wire) if x["kind"]=="claim"][1])==(kind=="oldFirst")
    if kind in ("replay","ttlLater","purgeRetry"):assert get("duplicate")[0]["status"]=={"replay":"duplicate","ttlLater":"marker","purgeRetry":"past_step"}[kind]
    queries=get("query");failed=[q for q in queries if q["reason"] in ("offline","stale_reply")]
    assert len(failed)==len(get("read_paused"))=={"readLost":1,"offline":2,"stopOffline":2,"stale":1,"onlyStale":2,"delayed":1}.get(kind,0)
    for v in queries:
        if v["reason"]=="stale_reply":assert not v["matched"] or v["version"]<v["minimum"]
        elif v["reason"]=="offline":assert v["actual"] is None and v["error"]
        else:assert v["matched"] and v["minimum"]<=v["version"]
        if v["result"]!="confirm":assert v["next"] is None
        else:assert v["next"]==v["prefix"]+1 and v["signal"]=="run"
    for v in failed:assert v["result"]=="unknown" and not v["prefix"]
    assert all(q["signal"]==signal for q in queries if q["round"]>0)
    if kind=="claimBefore":assert len(get("unconfirmed"))==1 and not [q for q in queries if q["round"]]
    else:assert queries[-1]["result"]==expected
    if clock>=60:assert queries[-1]["reason"]==("forgotten" if clock>=180 else "expired")
    x=40+seed%17;m=1+seed%5;a=x-m;special=kind=="branch";z=0 if special else m;b=0 if special else 1
    values=[[x,0,0,0,0,0,0,0],[a,m,0,0,0,0,0,0],[a,m,1,0,0,0,0,0],[a,m,1,z,0,0,0,0],[a,m,1,z,b,0,0,0],[a,0,1,z,b,m,0,0],[a,0,1,z,b,0,m,0],[a,0,1,z,b,0,0,m],[a,0,2,z,b,0,0,m]]
    job="job"+str(seed);lot="client"+str(seed);assert spec["instance"]==control["instance"]==lot and spec["job"]==control["job"]==job
    assert spec["plan"]==[dict(key=job+"_"+str(i),after=values[i]) for i in range(1,9)]
    count=n+2 if special else n;assert control["water"]==count
    commits=[v for v in service if v["op"]=="deliver" and v["status"] in ("applied","skipped","accepted")]
    assert [v["step"] for v in commits]==list(range(1,count+1+int(prior_pending)))
    assert len(get("settle"))==int(kind in ("acceptLost","changed","pendingStop"))
    assert sum(e["status"]=="skipped" for e in commits)==2*special
    assert sum(e["status"]=="denied" for e in service)=={"limit":2,"refused":1}.get(kind,0)
    clockRows=db["ledger"];assert len(clockRows)==(0 if clock>=180 else count+int(kind=="limit" or prior_pending))
    for i,v in enumerate(db["intents"],1):
        assert v["step"]==i and v["bkey"]==job+"_"+str(i) and v["attempt"]==1+int(i==cut and kind in ("refused","limit"))
        assert any(p["owner"]==v["owner"] and p["fence"]==v["fence"] for p in db["leases"])
        assert v["verified"]==int(i<=sum(t["verified"] for t in db["intents"]))
    for i,v in enumerate(clockRows,1):
        key=job+"_"+str(i);assert v["step"]==i and v["bkey"]==key and v["attempt"]==db["intents"][i-1]["attempt"]
        state="skipped" if special and i in (3,4) else "denied" if i>count and kind=="limit" else "accepted" if i>count else "applied"
        assert v["state"]==state
        if clock>=60:assert v["body"] is None;continue
        body=json.loads(v["body"]);assert body==dict(job="other" if kind=="wrong" and i==cut else job,key=key,instance=lot,step=i,attempt=v["attempt"],revision=1,before=values[i-1],after=values[i])
    changes=db["business"];assert len(changes)==n+int(kind=="drift")
    order=[i for i in range(1,count+1) if values[i]!=values[i-1]]
    for t,i in zip(changes[:n],order,strict=True):
        assert t["item"]==3 and t["stock0"]==values[i-1][0] and t["stock1"]==values[i][0] and json.loads(t["afterState"])==values[i]
    final=values[count].copy()
    if kind=="drift":final[0]+=1;assert json.loads(changes[-1]["afterState"])==final
    assert len(db["items"])==7
    for i,item in enumerate(db["items"]):
        assert item["id"]==i and item["lot"]==(("other" if kind=="replaced" else lot) if i==3 else "side"+str(i))
        assert [item[k] for k in columns]==(final if i==3 else [50+i]+[0]*7)
    if kind=="outbox":assert [x["step"] for x in sent].count(cut)==1 and get("draft_restored")[0]["round"]==1
    if kind in ("refused","limit"):assert [v["step"] for v in sent].count(cut)==2
    if kind=="claimBefore":assert not any(x["round"]==1 for x in sent)
    if kind=="claimGap":assert [v["fence"] for v in get("activated")]==[1,3]
    if kind=="many":assert [t["step"] for t in exits]==[2,5,7]
    if clock:
        exp=get("expiry")[0];assert exp["tick"]==clock and exp["complete"]==(cut if clock<60 else 0) and exp["markers"]==(cut if clock<180 else 0)
    for q in queries:
        if q["result"] in ("confirm","waiting","done","stopped"):assert q["actual"]==values[q["prefix"]]
    assert sorted(e["serial"] for e in service)==[e["serial"] for e in service]
    if expected=="done":assert len(db["intents"])==8 and all(v["verified"] for v in db["intents"]) and queries[-1]["actual"]==final
    recovery=[]
    for e in exits:
        stops=[x for x in tr if x["round"]==e["round"]+1 and x["type"] in ("query","unconfirmed","exit")]
        if stops and stops[0]["type"]=="query":recovery.append(round(stops[0]["ms"]-e["ms"],3))
    return dict(kind=kind,seed=seed,state=expected,steps=len(tr),writes=n,skip=2*int(special),sends=len(sent),queries=len(queries),lost=len(failed),
      sessions=len(run),hard=sum(x["hard"] for x in exits),serviceCalls=len(service),proxyCalls=len(wire),resumed=rounds,
      expired=clock>=60,initial=values[0],final=final,prefix=queries[-1]["prefix"] if kind!="claimBefore" else None,
      queryTimes=[q["cost"] for q in queries if q["matched"] and q["reason"]!="stale_reply"],recovery=recovery,duration=tr[-1]["ms"])
def total(rows):
    return dict(n=len(rows),**{k:sum(r[k] for r in rows) for k in ("steps","writes","skip","sends","queries","lost","hard","sessions","resumed","serviceCalls","proxyCalls","expired")},
      **{st:sum(r["state"]==st for r in rows) for st in ("done","review","unknown","stopped")},duration=pct([r["duration"] for r in rows]),query=pct([t for r in rows for t in r["queryTimes"]]),recovery=pct([t for r in rows for t in r["recovery"]]))
def audit(tag):
    data=raw(tag);seeds=plan["pilot" if tag=="pilot" else "seeds"]
    assert len(data)==len(seeds)*len(plan["cases"]) and {(v["kind"],v["seed"]) for v in data}=={(k,s) for s in seeds for k in plan["cases"]}
    values=[]
    for v in data:
        try:values.append(validate(v))
        except Exception:print("invalid",v["kind"],v["seed"]);raise
    out=dict(total=total(values),details=values,cases={k:total([v for v in values if v["kind"]==k]) for k in plan["cases"]})
    save(tag+"-audit",out);print(tag,out["total"])
if __name__=="__main__":audit(sys.argv[1] if len(sys.argv)>1 else "formal")
