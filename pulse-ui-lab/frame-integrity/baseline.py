import json,gzip,hashlib,collections
from pathlib import Path
base=Path(__file__).resolve().parent;prev=base.parent/"reaction-window"
report={}
for group in ("first","second","check"):
    c=collections.Counter();bad=[]
    for rec in json.loads((prev/(group+"-capture.json")).read_bytes()):
        b=(prev/rec["file"]).read_bytes();assert hashlib.sha256(b).hexdigest()==rec["hash"]
        r=json.loads(gzip.decompress(b))["run"];p={a["serial"]:a for a in r["truth"]["paints"]};z={a["acquired"]:a for a in r["samples"]};sent={n["ordinal"] for n in r["notices"]}
        for u in r["events"]:
            t=z[u["acquired"]];v=p.get(t["serial"],{});err="invalid" if not t["valid"] else "different" if (v.get("display")==1)!=(u["state"]=="present") else None
            if err:
                c[err]+=1
                if u["ordinal"] in sent:bad.append(dict(file=rec["file"],ordinal=u["ordinal"],reason=err))
    report[group]=dict(counts=dict(c),notices=bad)
out=base/"baseline.json"
if out.exists():assert json.loads(out.read_bytes())==report
else:
    with out.open("x") as f:json.dump(report,f,indent=1)
print([(k,len(q["notices"])) for k,q in report.items()])
