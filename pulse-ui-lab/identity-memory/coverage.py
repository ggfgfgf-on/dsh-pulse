"""Audit application-provided intervals independently of the notification tally."""
import json,gzip,hashlib,sys,collections,statistics
from pathlib import Path
base=Path(__file__).resolve().parent
def load(name):return json.loads((base/(name+".json")).read_bytes())
def read(entry):
    blob=(base/entry["file"]).read_bytes();assert hashlib.sha256(blob).hexdigest()==entry["hash"]
    return json.loads(gzip.decompress(blob))["run"]
old=[];current=[];checks=[];counter=load("counterfactual")["windows"]
for prefix,output in [("",old),("v",current)]:
    for group in ("fixed","move","hide"):
        for entry in load(prefix+group+"-capture"):
            if entry["method"]!="record":continue
            r=read(entry);events=r["events"];evidence={t["at"]:t for t in r["records"]};announced={t["ordinal"]:t for t in r["notices"]}
            used=partial=past=shifted=0;late=[];last=0
            for e in events:
                a=min(e["stamp"],e["acquired"]);end=max(e["stamp"],e["acquired"]);row=evidence.get(a)
                if not row:assert e["ordinal"] not in announced;continue
                used+=1;assert row["revision"]>=last;last=row["revision"]
                assert not any(k in row for k in ("terminal","eligible","mode","token","display","ack","fire","seed","mark"))
                if row["at"]>r["origin"]+1500:past+=1
                if prefix and row["views"] and row["views"][0][-1]!=[150,125,250,303]:shifted+=1
                if row["through"]<end:partial+=1
                if e["ordinal"] not in announced:continue
                if row["through"]<end:late.append(e["ordinal"])
                if prefix:
                    assert row["start"]<=a<=end<=row["through"]<=announced[e["ordinal"]]["at"]
                    assert row["complete"] and len(row["views"])==1 and e["hitBox"] and announced[e["ordinal"]]["at"]-a<40
            assert used==len(evidence);assert past>0
            if prefix:
                assert not late and not partial
                if group!="fixed":assert shifted>0
                w=next(w for w in counter if w["seed"]==r["seed"] and w["method"]=="record")
                for fire in announced:
                    # Measure the entire evidence interval even for a notification whose paint code cannot be assigned.
                    last=events[fire-1];located=next(x for c in w["clips"] for x in c["rows"] if x["n"]==fire and x["fire"])
                    matching=[c for c in w["clips"] if any(x["n"]==fire for x in c["rows"])];assert len(matching)==1
                    seq=matching[0]["rows"];stop=next(i for i,x in enumerate(seq) if x["n"]==fire)
                    first=max(i for i,t in enumerate(seq[:stop+1]) if t["evidence"]=="bound");chain=seq[first:stop+1]
                    assert chain[0]["stage"]==1 and all(t["evidence"]=="same" and not t["gap"] for t in chain[1:])
                    assert [x["n"] for x in chain]==list(range(chain[0]["n"],fire+1))
                    values=[]
                    for t in chain:
                        e=events[t["n"]-1];a=min(e["acquired"],e["stamp"]);record=evidence[a]
                        assert record["complete"] and len(record["views"])==1 and record["start"]<=a<=max(e["acquired"],e["stamp"])<=record["through"]
                        values.append(tuple(record["views"][0][:4]))
                    assert len(set(values))==1
                    if located["token"]:assert matching[0]["mode"]==1 and matching[0]["eligible"] and located["token"]==matching[0]["token"]
                    checks.append(dict(seed=r["seed"],token=located["token"],n=len(chain),last=fire))
            output.append(dict(group=group,seed=r["seed"],requests=used,after1500=past,shortIntervals=partial,notifications=len(announced),shortFinal=len(late),movedBoxes=shifted))
assert len(checks)==sum(t["notifications"] for t in current)
assert sum(t["shortFinal"] for t in old)==54 and sum(t["notifications"] for t in old)==120
stats=lambda values:{k:sum(t[k] for t in values) for k in ("requests","after1500","shortIntervals","notifications","shortFinal","movedBoxes")}
data=dict(early=old,verified=current,chains=checks,initial=stats(old),final=stats(current))
path=base/"coverage.json"
if path.exists():assert data==load("coverage")
else:
    with path.open("x") as f:json.dump(data,f,indent=1)
print(data["initial"],data["final"],"continuous records",len(checks))
