"""Verify final source identity and the extra post-review live measurements."""
import sys,collections,json,math
from pathlib import Path
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from score import sha,read,save,pct,fetch,summarize
previous=read("guard-lock");now=read("confirm-lock");version=read("confirm-version")
assert set(now)==set(version)
for key,want in now.items():
    assert want==sha((base/key).read_bytes())==sha(("\n".join(version[key])+"\n").encode()),key
changed=sorted(k for k,v in previous.items() if now.get(k)!=v)
assert set(changed)=={"../../dsh-pulse/"+n for n in ["index.js","authoring/rules.js","authoring/patterns.js","authoring/live-follow.js","visual/view_bank.py"]}
rows=read("confirm-scores");assert len(rows)==11 and len({(x["seed"],x["index"]) for x in rows})==11
assert read("confirm-training")["views"]==read("main-training")["views"]
accepted=painted=total=0;result=[]
for m,w in zip(read("confirm-capture"),rows,strict=True):
    t=fetch("confirm",m);idx=w["index"];assert t["seed"]==w["seed"] and t["index"]==idx and t["afterStop"]==0
    seen={v["acquired"]:v for v in t["receipts"] if v["status"]=="accepted"};drawn={v["acquired"]:v for v in t["rendered"]};codes=dict(t["paints"])
    assert len(drawn)==sum(bool(x["region"]) for x in t["out"]) and len(seen)==len(t["out"])
    assert not t["out"][0]["region"] and not t["final"].get("region")
    for k,v in enumerate(t["out"]):
        entry=t["reference"]["marks"][codes[v["at"]]];actors=entry["actors"]
        assert bool(v["region"])==(v["at"] in drawn);assert v["at"] in seen and abs(v["sent"]-v["at"])<120
        if len(actors)!=1:assert v["region"] is None
        if v["region"]:
            assert k>0 and (t["out"][k-1]["region"] or t["out"][k-1]["reason"]=="confirming")
            assert actors[0]["original"] or idx==6
        assert v["n"]==w["rows"][k]["n"] and v["region"]==w["rows"][k]["pred"][-1][1]
    if idx in (8,9):assert w["sent"]==4 and t["final"]["status"]=="inactive"
    if idx==3:assert w["recovery"] is not None
    q=w["counts"][-1];result.append([idx,w["seed"],q["correct"],q["eligible"],q["competition"],q["twin"],q["impostor"],q["replaced"],w["reason"]])
    total+=len(t["out"]);accepted+=len(seen);painted+=len(drawn)
assert read("summary")["main"]["sent"]+read("summary")["check"]["sent"]+read("summary")["guard"]["sent"]==2025
report=dict(verifiedSource=len(now),changed=changed,original=2025,total=total,accepted=accepted,drawn=painted,summary=summarize(rows),windows=result)
save("confirmation",report);print(len(rows),total,accepted,painted,report["summary"]["counts"][-1]);print(result)
