"""Blind scoring and observed-only replay for the model-proposed veto."""
import gzip
import json
import re
import sys
from collections import Counter
from pathlib import Path

root=Path(__file__).resolve().parent
sys.path.insert(0,str(root))
from score import conditions,spans,quant,sha,summarize,evaluate,read

keys=["fixed","liquid","VAT","paired","guard"]
compare=[("paired","guard"),("liquid","guard"),("liquid","paired"),("fixed","guard"),("VAT","guard")]

def main(name):
    assert re.fullmatch("[a-z]+[0-9]+",name)
    raw=root/(name+".json.gz");decisions=root/(name+"-paths.json.gz")
    data=json.loads(gzip.decompress(raw.read_bytes()));parsed=json.loads(gzip.decompress(decisions.read_bytes()))
    assert sha(raw)==parsed["data"] and parsed["branches"]==keys
    assert len(data["logs"])==128
    for p,h in data["locked"].items():
        path=(root/p).resolve();assert path.is_relative_to(root.parents[1]) and sha(path)==h,p
    events=[];decoy=Counter();veto=Counter();changes=Counter();lost=Counter();costs={k:[] for k in keys}
    for index,(trial,paths) in enumerate(zip(data["logs"],parsed["logs"],strict=True),1):
        assert trial["id"]==index and len(trial["frames"])==61 and trial["truth"]["id"]==index
        frames=trial["frames"];condition=conditions[trial["condition"]]
        for j,f in enumerate(frames):
            assert f["index"]==j and f["issued"]>=j*16-.1 and f["issued"]<=f["sent"]<=f["ready"]+1
            assert f["decoded"]==[next((n for n,v in enumerate((82,119,159,201),1) if abs(x-v)<10),0) for x in f["px"]]
        for cue in trial["cues"]:
            assert cue["id"]==index
            t=cue["before"]
            if t:assert frames[t-1]["ready"]<=cue["ready"]
            if t<61:assert frames[t]["ready"]>=cue["ready"]
        for arm in keys:
            route=paths[arm];assert len(route)==13 and route[0]["due"]==0 and route[-1]["due"]==60
            ready=-1;last=None
            for j,s in enumerate(route):
                if j:assert route[j-1]["next"]==s["due"] and 2<=s["due"]-route[j-1]["due"]<=10
                f=frames[s["due"]];assert s["lost"]==(ready>f["issued"])
                ready=f["ready"]+s["cpu"];costs[arm].append(s["cpu"]);lost[arm]+=int(s["lost"])
                if not s["lost"] and any(f["decoded"]):last=f["ready"]
                if s["choice"]=="veto":
                    assert arm=="guard" and last is not None and s["next"]==s["baseNext"]
                    veto[condition]+=1
                if s["next"]!=s["baseNext"]:
                    assert s["choice"]=="reserve" and arm in ("paired","guard")
                    assert condition!="absent"
                    changes[arm]+=1
        marks=trial["truth"]["marks"];assert len(marks)==16
        for half in (marks[:8],marks[8:]):
            assert sorted(m["span"] for m in half if m["code"]!=5)==list(spans)
            assert sorted(m["slot"] for m in half)==list(range(8))
        for m in marks:
            assert 1<=m["code"]<=5 and m["appeared"]<=m["removed"]
            row={"id":index,"stratum":(trial["view"],trial["hint"],condition),"condition":condition,"span":m["span"]}
            for k in keys:
                row[k]=evaluate(frames,paths[k],m)
                if m["code"]==5:decoy[k]+=int(row[k][0]!="missed")
            if m["code"]!=5:events.append(row)
    short=[r for r in events if r["span"]<80]
    assert len(short)==1024 and len(events)==1792
    assert Counter(r["condition"] for r in short)=={c:256 for c in conditions}
    result=dict(source=sha(Path(__file__)),trace=sha(raw),decisions=sha(decisions),
        overhead={k:quant(v) for k,v in costs.items()},veto=dict(veto),changes=dict(changes),decoy=dict(decoy),lost=dict(lost),
        short=summarize(short,keys,compare),total=summarize(events,keys,compare),
        byCue={c:summarize([r for r in short if r["condition"]==c],keys,compare) for c in conditions})
    target=root/(name+"-score.json")
    if target.exists():assert read(target)==result
    else:
        with target.open("x") as f:json.dump(result,f,indent=2)
    print(json.dumps({"veto":result["veto"],"lost":result["lost"],"guard":result["short"]["contrasts"]["guard-paired"]}))

if __name__=="__main__":main(sys.argv[1])
