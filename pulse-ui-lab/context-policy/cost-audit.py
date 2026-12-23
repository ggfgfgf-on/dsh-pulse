"""Independent cost audit: use actual receipts and independently decoded pixels."""
import json,hashlib,gzip,sys,collections,math
from pathlib import Path
base=Path(__file__).resolve().parent
def read(name):return json.loads((base/(name+".json")).read_bytes())
def record(name,data):
    dst=base/(name+".json")
    if dst.exists():assert read(name)==data,name
    else:
        with dst.open("x",encoding="utf8") as f:json.dump(data,f,indent=1,ensure_ascii=False)
plan=read("plan");choice=read("choices");summary=read("summary");paired=read("paired")["profiles"]
orders=[];stops=[];training={r["seed"] for r in read("history")["records"]};all_rows=[]
for group in ["first","second","drift","guard","check"]:
    entries=read(group+"-capture");assert len(entries)=={"first":18,"second":18,"drift":18,"guard":6,"check":17}[group]
    for meta in entries:
        blob=(base/meta["file"]).read_bytes();assert hashlib.sha256(blob).hexdigest()==meta["hash"]
        r=json.loads(gzip.decompress(blob))["run"];assert not r["late"] and r["seed"] not in training
        m=r["method"];auto=choice["strategies"][m]
        assert r["recommended"]==[name for name,key in choice["aliases"].items() if key==m]
        if r.get("unavailable"):assert r["variant"] in [4,5];continue
        if r.get("revoke"):
            assert len(r["notices"])==1 and r["after"]=="inactive" and r["notices"][0]["at"]<r["revoke"]
            stops.append(dict(group=group,variant=r["variant"],issuedMs=round(r["notices"][0]["at"]-r["revoke"],5),commitMs=[round(q["done"]+r["origin"]-r["revoke"],5) for q in r["truth"]["receipts"]]))
        if group not in ["first","second","drift"]:continue
        truth=r["truth"];events={v["ordinal"]:v for v in r["events"]};px={x["acquired"]:x for x in r["samples"]}
        display={t["serial"]:t for t in truth["paints"]};jobs={t["token"]:t for t in truth["truth"]};notices={n["seq"]:n for n in r["notices"]}
        assert len(jobs)==24 and sum(q["mode"]==1 for q in jobs.values())==16
        known={};reasons=collections.Counter();bad=0;cost=0;accepted=[]
        for seq,n in notices.items():
            e=events[n["ordinal"]];s=px[e["acquired"]];d=display.get(s["serial"]) if s["valid"] else None
            if not d or d["display"]!=1 or not d["mark"] or jobs[d["mark"]]["mode"]!=1 or d["mark"] in known.values():
                bad+=1;reasons["unverified" if not d or not d["mark"] else "unwanted"]+=1;continue
            known[seq]=d["mark"]
        for receipt in truth["receipts"]:
            seq=receipt["seq"];token=known.get(seq);received=receipt["received"]
            if token is None or receipt["current"]!=token or receipt["result"]!="marked":continue
            target=jobs[token];assert target["start"]<=received<=receipt["done"]<target["end"]
            if not any(s["valid"] and s["seen"]==seq and display.get(s["serial"],{}).get("ack")==seq and s["acquired"]-r["origin"]>=received for s in px.values()):continue
            assert token not in accepted;accepted.append(token);cost+=min(40,received-target["start"])/40
        row=dict(batch=group,seed=r["seed"],method=m,accepted=len(accepted),miss=16-len(accepted),bad=bad,latency=round(cost,6),unknown=reasons["unverified"])
        for k,w in plan["profiles"].items():
            value=(w["miss"]*row["miss"]+w["false"]*bad+w["latency"]*cost)*100/24
            expected=paired[k]["risks"][m]["windows"][read("paired")["seeds"].index(r["seed"])]
            assert math.isclose(value,expected,abs_tol=.00003),(value,expected)
            row[k]=round(value,6)
        all_rows.append(row)
assert len(all_rows)==54 and len(stops)==6
for name,t in summary["methods"].items():
    rows=[q for q in all_rows if q["method"]==name]
    assert len(rows)==9 and sum(q["accepted"] for q in rows)==t["total"]["confirmed"]
    assert sum(q["bad"] for q in rows)==t["unknown"]+t["unexpected"]+t["duplicate"]
record("cost-audit",dict(windows=all_rows,stops=stops))
print("verified",len(all_rows),"windows",3*len(all_rows),"costs",len(stops),"cancellations")
