import json,sys,hashlib
from pathlib import Path
import numpy as np
from collections import Counter

root=Path(__file__).resolve().parent
def read(n):return json.loads((root/(n+".json")).read_bytes())
def sha(file):return hashlib.sha256((root/file).read_bytes()).hexdigest()
def metrics(seq):
    q=np.percentile(seq,[50,95,99]).round(3).tolist()
    return dict(mean=round(float(np.mean(seq)),3),p50=q[0],p95=q[1],p99=q[2])

raw=read("live-reads");events=raw["events"]
assert len(events)==72 and all(sha(k)==v for k,v in raw["frozen"].items())
for a,b in zip(events[::2],events[1::2],strict=True):
    assert a["policy"]!=b["policy"]
    for key in ("seed","condition","action","state"):assert a[key]==b[key]
for r in events:
    summary=r["summary"];truth=r["outcome"];samples=r["samples"]
    assert summary["checks"]==summary["seen"]==len(samples)==truth["reads"] and 1<=len(samples)<=2
    assert truth["calls"]==1 and not summary["verified"] and summary["mode"]=="pull"
    assert all(s["atMs"]==s["frame"]["readyMs"]<=truth["at"] for s in samples)
    if len(samples)>1:
        wait=summary["trace"][0]["afterMs"]
        assert samples[1]["frame"]["atMs"]>=samples[0]["frame"]["readyMs"]+wait-.5
    value=summary["value"]
    if value and value["outcome"] in ("applied","refused"):
        assert truth["report"]==value["outcome"] and value["receiptMs"]<=samples[-1]["atMs"]
        assert (truth["Start"]>=0)==(value["outcome"]=="applied")
    if r["policy"]=="wait100":assert len(samples)==2
out={"source":sha("live-reads.json")}
for kind in ("adaptive","wait100"):
    items=[r for r in events if r["policy"]==kind];assert len(items)==36
    pulls=sum(s["outcome"]["reads"] for s in items)
    waits=[e["samples"][-1]["atMs"]-e["samples"][0]["atMs"] for e in items]
    errs=[];counts=Counter();distribution=Counter()
    for e in items:
        delivery=e["summary"];v=delivery["value"]
        counts[v["outcome"] if v else delivery["reason"]]+=1
        distribution[str(delivery["trace"][0].get("afterMs",0))]+=1
        pred=v["estimateX"] if v else e["state"]["x"]+.4*e["state"]["v"]
        errs.append(abs(pred-e["outcome"]["view"]["x"]))
    out[kind]=dict(trials=len(items),reads=pulls,extra=pulls-len(items),additionalTimeMs=metrics(waits),
        wallMs=metrics([r["elapsed"] for r in items]),errors=metrics(errs),answers=counts,requested=distribution)
path=root/"live-score.json"
if path.exists():assert read("live-score")==out
else:
    with path.open("x") as f:json.dump(out,f,indent=2)
print(json.dumps(out))
