"""Exact paired control frames: insert a competitor after acquiring the initial ROI."""
import json
import sys
from collections import Counter
from pathlib import Path

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from methods import METHODS
from score import require,sha
sys.path.insert(0,str(base.parent/"competition"))
from controls import CASES,inputs
from icons import sources,overlay
from split_search import LocalPose,doubled,to_native


def probes():
    for seed in range(9401,9431):
        for kind in CASES:
            before,changed,box=inputs(seed,kind)
            yield "texture",seed,kind,before,changed,box
    for trial,box,before,after in sources():
        for kind in ("twin","near","enlarged","other","background"):
            yield "glyph",trial,kind,before,overlay(after,box,kind),tuple(box)


def local_only(before,changed,box):
    # Offline ablation only. This code never obtains a publication ticket.
    tracker=LocalPose(doubled(before),tuple(2*x for x in box),1.)
    initial,tracker.model=tracker.propose(doubled(before),1.)
    require(to_native(initial)==box,"local seed")
    answer,pending=tracker.propose(doubled(changed),1.02)
    return "candidate" if pending is not None else answer


def check(method,before,changed,box):
    tracker=METHODS[method](before,box,1.)
    first,seed=tracker.observe(before,1.)
    if first!="match" or seed!=box:
        return {"status":"seed-error","published":False}
    status,candidate=tracker.observe(changed,1.02)
    after,_=tracker.observe(before,1.04)
    return {"status":status,"published":candidate is not None,"following":after,"box":candidate}


def run():
    out=[]
    for family,seed,kind,before,changed,box in probes():
        expected="ambiguous" if kind in ("twin","near","larger","enlarged") else "match"
        result={m:check(m,before,changed,box) for m in METHODS}
        out.append(dict(family=family,seed=seed,kind=kind,expected=expected,
                        local=local_only(before,changed,box),checks=result))
    return out


if __name__=="__main__":
    records=run()
    require(len(records)==330,"incomplete inputs")
    for f in ("texture","glyph"):
        for k in sorted({r["kind"] for r in records if r["family"]==f}):
            group=[r for r in records if r["family"]==f and r["kind"]==k]
            print(f,k,{method:dict(Counter(r["checks"][method]["status"] for r in group)) for method in METHODS},
                  "local",sum(r["local"]=="candidate" for r in group))
    if len(sys.argv)>1:
        file=base/sys.argv[1]
        require(file.parent==base and file.suffix==".json","name only")
        src=[Path(__file__),base/"methods.py",base.parent/"competition"/"icons.py",base.parent/"competition"/"controls.py",
             base.parents[1]/"dsh-pulse"/"visual"/"split_search.py",base.parent/"freshness"/"fresh01"/"manifest.json"]
        data=json.loads(json.dumps(dict(sources={f.name:sha(f) for f in src},records=records)))
        if file.exists():require(json.loads(file.read_text())==data,"controls changed")
        else:
            with file.open("x") as f:json.dump(data,f,indent=2)
