from pathlib import Path
import json,gzip,hashlib,collections
root=Path(__file__).resolve().parent
def read(n):return json.loads((root/(n+".json")).read_bytes())
def observe(n):
    group=n.split("-")[0];rec=next(q for q in read(group+"-capture") if q["file"]==n+".run.gz")
    blob=(root/rec["file"]).read_bytes();assert hashlib.sha256(blob).hexdigest()==rec["hash"]
    return json.loads(gzip.decompress(blob))["run"]
def trace(n,token):
    v=observe(n);app=v["truth"];x=next(q for q in app["truth"] if q["token"]==token)
    px={t["acquired"]:t for t in v["samples"]};paints={s["serial"]:s for s in app["paints"]};ns={r["ordinal"] for r in v["notices"]}
    prev=0;rows=[]
    for e in v["events"]:
        t=px[e["acquired"]];a=e["acquired"]-v["origin"]-x["start"];p=paints.get(t["serial"],{})
        if -24<=a<=x["end"]-x["start"]+20:
            rows.append(dict(ordinal=e["ordinal"],ms=round(a,4),code=t["serial"],valid=t["valid"],display=p.get("display"),
                state=e["state"],quality=e["quality"],rejected=e.get("refMask"),dropped=e["skip"]-prev,notified=e["ordinal"] in ns))
        prev=e["skip"]
    return dict(name=n,token=token,plan=x,rows=rows)
events=[trace("second-1-two-0",18),trace("check-1-two-0",12),trace("check-2-two-0",20)]
stops=[]
for prefix in ("guard","check"):
    for variant in (1,2,3):
        v=observe(f"{prefix}-0-two-{variant}");ack=v["truth"]["receipts"][0]
        assert len(v["notices"])==1 and v["revoke"]>v["notices"][0]["at"] and v["after"]=="inactive"
        stops.append(dict(batch=prefix,variant=variant,issued=round(v["notices"][0]["at"]-v["revoke"],5),marked=round(ack["done"]+v["origin"]-v["revoke"],5)))
out=dict(events=events,stops=stops)
if (root/"witness.json").exists():assert read("witness")==out
else:
    with (root/"witness.json").open("x") as f:json.dump(out,f,indent=1)
for event in events:print(event["name"],[(e["ordinal"],e["code"],e["display"],e["state"],e["quality"],e["dropped"],e["notified"]) for e in event["rows"]])
