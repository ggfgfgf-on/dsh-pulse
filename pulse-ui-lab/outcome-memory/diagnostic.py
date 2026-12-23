"""Supplementary comparisons, defined after the two held batches. No fitting."""
from pathlib import Path
import sys,json
sys.path.insert(0,str(Path(__file__).resolve().parent))
from score import read,category,pair,plan,params,root

def analyze(name):
    truth=read(name+"-labels")["records"];scores=read(name+"-results")["runs"]
    rows=[];high=0;incorrect=0
    for g,(labels,answers) in enumerate(zip(truth,scores,strict=True)):
        for facts,result in zip(labels,answers,strict=True):
            matched=0
            for k,r in enumerate(result["history"]):
                s=plan["symbols"].index(r["symbol"]);y=category(facts,r["at"])
                if max(r["p"])>=.90:
                    high+=1;incorrect+=int(r["p"].index(max(r["p"]))!=y)
                rows.append(dict(group=g,label=y,raw=params["raw"][k][s][matched],current=params["current"][k][s],
                                 at=r["at"],calibrated=r["p"]))
                matched=int(bool(matched or s==3))
    return dict(rawVsCurrent=pair(rows,"raw","current"),
                lastVsCurrent=pair([r for r in rows if r["at"]==380],"calibrated","current"),
                atLeast90=high,wrongAmongHigh=incorrect)

results={name:analyze(name) for name in ("first","second")}
if "--record" in sys.argv:
    with (root/"diagnostic.json").open("x") as out:json.dump(results,out,indent=2)
else:assert read("diagnostic")==results
print(json.dumps(results))
