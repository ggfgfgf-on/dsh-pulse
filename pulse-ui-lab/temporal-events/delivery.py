"""Shared event ages, counted separately from first complete observation and trigger delivery."""
import sys,math,collections,numpy as np
from pathlib import Path
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from score import read,fetch,save,pct,sha
data=[];views=[];timing=[];recheck=read("evaluation-version");paths=["../../dsh-pulse/authoring/rules.js","../../dsh-pulse/authoring/event-preview.js"]
for g in ("verification","challenge"):
    for m,r in zip(read(g+"-capture"),read(g+"-scores"),strict=True):
        log=fetch(g,m);origin=log["origin"];receipts={f["acquired"]:f for f in log["receipts"] if f["status"]=="accepted"}
        first=next(f for f in log["out"] if f["at"] in receipts and all(v["region"] for v in f["targets"]))
        views.append([g,m["index"],m["size"],round(first["sent"]-log["request"],5),round(receipts[first["at"]]["at"]-log["request"],5)])
        times=[f for f in log["out"] if f["temporal"]["snapshot"]["matched"]]
        for p,f in zip(r["real"],times,strict=True):
            receipt=receipts[f["at"]];assert p["due"]<=f["sent"]-origin<=receipt["at"]-origin<p["until"] and receipt["alert"]
            timing.append(dict(group=g,seed=m["seed"],index=m["index"],n=f["n"],due=p["due"],source=f["at"]-origin,received=receipt["at"]-origin,age=receipt["at"]-origin-p["due"]))
        data.extend([[x["sent"]-x["at"],receipts[x["at"]]["at"]-x["at"]] for x in log["out"]])
assert len(data)==2148 and len(views)==45 and len(timing)==27
checked=read("probe");assert checked["cases"]==704 and checked["opened"]==0
version={p:sha((base/p).read_bytes()) for p in paths};before=recheck[paths[0]];after=(base/paths[0]).read_text(encoding="utf8").splitlines()
assert len(after)==len(before) and [i+1 for i,(a,b) in enumerate(zip(before,after)) if a!=b]==[6,101,114,180,312,315]
result=dict(integrity=version,delta=[6,101,114,180,312,315],post=pct([v[0] for v in data]),panel=pct([v[1] for v in data]),
    firstComplete=pct([v[4] for v in views]),before100=sum(v[4]<=100 for v in views),firstPost=pct([v[3] for v in views]),
    due=pct([v["age"] for v in timing]),within100=sum(v["age"]<=100 for v in timing),within200=sum(v["age"]<=200 for v in timing),
    within500=sum(v["age"]<=500 for v in timing),delays=timing,first=views,stress={k:sum(len(v[k]) for v in checked["report"]) for k in ("more","fewer","moved")})
save("delivery",result);print({k:v for k,v in result.items() if k not in ("integrity","delta","delays","first")})
