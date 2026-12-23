"""Exploratory fixed-lifetime sweep on the unchanged long trace, not live trials."""
import json
import sys
from pathlib import Path
from unittest.mock import patch

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
import same_stream
from assess import check_manifest
from score import rows,load,require,sha


class Fixed:
    def __init__(self,ms):
        self.ms=ms

    def limit(self,stamp,box):
        return self.ms,"fixed"


def sweep(folder):
    check_manifest(folder)
    check=load(folder/"same-stream.json")
    require(check["source"]==sha(base/"same_stream.py"),"modified clipping code")
    cases=("burst","move","turn","tempo")
    paired=list(zip(rows(folder/"app.jsonl"),rows(folder/"observations.jsonl"),strict=True))
    streams=[(a,t) for a,t in paired if a["scene"] in cases and t["rule"]=="long"]
    results={}
    for limit in (8,10,12,14,16,20,24,28,32,36,40,50,75,"adaptive"):
        context=patch.object(same_stream,"Validity",Fixed if limit!="adaptive" else same_stream.Validity)
        with context:
            results[str(limit)]={}
            for scene in (*cases,"combined"):
                selected=[same_stream.estimate(a,t,limit) for a,t in streams if scene in ("combined",a["scene"])]
                result=same_stream.total(selected)
                results[str(limit)][scene]=result
                if scene!="combined" and limit in (12,75,"adaptive"):
                    ref={12:"short",75:"long","adaptive":"adaptive"}[limit]
                    require(result==check["groups"][scene][ref],"mismatched control")
    return dict(script=sha(Path(__file__)),source=sha(folder/"same-stream.json"),groups=results)


if __name__=="__main__":
    folder=Path(sys.argv[1])
    data=sweep(folder)
    target=folder/"sweep.json"
    if target.exists():require(load(target)==data,"diagnostic changed")
    else:
        with target.open("x") as out:json.dump(data,out,indent=2)
    for limit,values in data["groups"].items():
        r=values["combined"]
        print(limit,r["goodPct"],r["badPct"],r["emptyPct"],r["hits"])
