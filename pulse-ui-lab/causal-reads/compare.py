import json,re,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from audit import load,store,sample,run,p,grade,clock
from collections import Counter
run();trials=sample("strict");base=sample("formal");report={}
assert len(trials)==len(base)==224
for method in p["order"]:
    counts=Counter();sets={};allrows=[x for x in trials if x["method"]==method]
    for k in p["scenes"]:
        rows=[t for t in allrows if t["k"]==k];tally=Counter()
        for t in rows:
            tally.update(grade(t))
            prev=next(q for q in base if q["k"]==k and q["method"]==method and q["seed"]==t["seed"]-50)
            assert prev["observed"]==t["observed"] and prev["kind"]==t["kind"]
            for e in t["logs"]:
                if e["event"]=="result" and e["kind"]=="success":assert ("兼容核验" in e["text"])==(method=="legacy")
        counts.update(tally);sets[k]={**tally,"n":len(rows),"result":rows[0]["observed"],"ms":clock([r["elapsed"] for r in rows])}
    normal=[r for r in allrows if r["k"] in ("normal","gap","shift","jitter")];faults=[r for r in allrows if r["k"] in p["faults"]]
    report[method]=dict(n=len(allrows),cases=sets,rapid=clock([x["elapsed"] for x in normal]),normal=len(normal),faults=len(faults),rejected=sum(x["kind"]=="error" for x in faults),**counts)
assert report["ordered"]["rejected"]==36 and report["ordered"]["lateOwner"]==0 and report["legacy"]["lateOwner"]==8
store("strict-audit",report);print({m:{k:v for k,v in r.items() if k!="cases"} for m,r in report.items()})
