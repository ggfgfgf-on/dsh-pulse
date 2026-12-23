"""Reconcile exact notifications with published projections, independent of the experiment labels."""
import gzip,json,sys,hashlib,collections
from pathlib import Path
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from replay import get,write,check
results=get("verified-results");phases=("fixed","move","hide");notes=[];why=collections.Counter();uncovered=[]
for group in phases:
    for meta in get("v"+group+"-capture"):
        if meta["method"]!="record":continue
        raw=(base/meta["file"]).read_bytes();assert hashlib.sha256(raw).hexdigest()==meta["hash"];r=json.loads(gzip.decompress(raw))["run"]
        matches,frames,_=check(r);row=next(t for t in results[group] if t["seed"]==r["seed"] and t["method"]=="record")
        for t in row["details"]:
            if t["confirmed"]:continue
            local=[f for f in frames if f["token"]==t["token"]]
            first=next((x for x in local if x["why"] in ("gap","ambiguous","unknown","jump","uncertain","reference","changed","resumeFailed","expired","order")),None)
            code="missing" if not t["eligible"] else first["why"] if first else "noEvidence"
            if code=="noEvidence":
                neighbor=next((n for n in matches if n["token"]==0 and local[0]["n"]<n["n"]<local[-1]["n"]),None)
                if neighbor:code="unattributed";uncovered.append(dict(seed=r["seed"],n=neighbor["n"]))
            notes.append(dict(group=group,seed=r["seed"],size=r["size"],token=t["token"],code=code,ordinal=first["n"] if first else None));why[code]+=1
assert len(notes)==144-get("verified-summary")["methods"]["record"]["total"]["confirmed"]
write("losses",dict(examples=notes,counts=dict(why),unattributed=uncovered))
print(len(notes),why,uncovered)
