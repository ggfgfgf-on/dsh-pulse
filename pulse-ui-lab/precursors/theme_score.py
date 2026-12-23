"""Score the first-frame routing hypothesis by task (paired original and inverted palette)."""
import sys
import re
import gzip
import json
from pathlib import Path
from collections import Counter,defaultdict
import numpy as np
root=Path(__file__).resolve().parent
sys.path.insert(0,str(root))
from score import read,sha,evaluate,summarize,spans

keys=["fixed","liquid","VAT","route"]
compare=[("liquid","route"),("VAT","route"),("fixed","route"),("liquid","VAT")]

def audit(name):
    assert re.fullmatch("[a-z]+[0-9]+",name)
    source=root/(name+".json.gz");routes=root/(name+"-route.json.gz")
    data=json.loads(gzip.decompress(source.read_bytes()))
    paths=json.loads(gzip.decompress(routes.read_bytes()))
    assert paths["source"]==sha(source)
    assert len(paths["runs"])==len(data["logs"])==128
    for key,value in data["locked"].items():
        p=(root/key).resolve();assert p.is_relative_to(root.parents[1]) and sha(p)==value
    pairs=defaultdict(dict);events=[];counts=Counter();lure=Counter();loss=Counter()
    for i,(group,r) in enumerate(zip(paths["runs"],data["logs"],strict=True),1):
        pair,flip,view=group["idPair"],group["flip"],group["view"]
        assert r["id"]==r["truth"]["id"]==i and len(r["frames"])==61
        marks=r["truth"]["marks"];assert len(marks)==16
        s=(view,group["hint"],group["condition"])
        assert flip not in pairs[pair]
        pairs[pair][flip]=(s,group["seed"],[(m["on"],m["off"],m["slot"],m["code"]) for m in marks])
        for j,f in enumerate(r["frames"]):
            assert f["index"]==j and f["issued"]>=j*16-.1 and f["issued"]<=f["sent"]<=f["ready"]+1
        for cue in r["cues"]:
            t=cue["before"];assert cue["id"]==i and cue["at"]<=cue["ready"]+1
            if t:assert r["frames"][t-1]["ready"]<=cue["ready"]
            if t<61:assert cue["ready"]<=r["frames"][t]["ready"]
        sched=group["schedules"];choice=sched["route"]["selected"]
        assert choice==("VAT" if np.mean(r["frames"][0]["light"])<.5 else "liquid")
        assert sched["route"]["indices"]==sched[choice]["indices"]
        counts[f"{view}/{flip}/{choice}"]+=1
        for k in keys:
            ticks=sched[k]["indices"];assert len(ticks)==13 and ticks[0]["due"]==0 and ticks[-1]["due"]==60
            assert all(2<=b["due"]-a["due"]<=10 for a,b in zip(ticks,ticks[1:]))
            loss[k]+=sum(q["lost"] for q in ticks)
        assert sorted(m["span"] for m in marks if m["code"]!=5)==sorted(spans*2)
        for mark in marks:
            assert mark["appeared"]<=mark["removed"]
            row=dict(id=pair,flip=flip,view=view,stratum=s,span=mark["span"])
            for k in keys:
                row[k]=evaluate(r["frames"],sched[k]["indices"],mark)
                if mark["code"]==5:lure[k]+=int(row[k][0]!="missed")
            if mark["code"]!=5:events.append(row)
    assert len(pairs)==64 and all(len(v)==2 and v[0]==v[1] for v in pairs.values())
    assert len(events)==1792
    short=[r for r in events if r["span"]<80];assert len(short)==1024
    parts=defaultdict(lambda:defaultdict(lambda:np.zeros(2)))
    for r in short:
        parts[r["stratum"]][r["id"]][r["flip"]]+=int(r["route"][0]=="hit")-int(r["liquid"][0]=="hit")
    assert len(parts)==16 and all(len(v)==4 for v in parts.values())
    rng=np.random.default_rng(908615);sims=np.zeros((5000,2))
    for group in parts.values():
        x=np.stack(list(group.values()));sims+=x[rng.integers(4,size=(5000,4))].sum(axis=1)
    def group(rows):return summarize(rows,keys,compare)
    theme=[group([r for r in short if r["flip"]==i]) for i in (0,1)]
    diff=theme[1]["contrasts"]["route-liquid"]["deltaPP"]-theme[0]["contrasts"]["route-liquid"]["deltaPP"]
    out=dict(input=sha(source),paths=sha(routes),script=sha(Path(__file__)),counts=counts,decoy=lure,lost=loss,
             short=group(short),total=group(events),original=theme[0],inverted=theme[1],
             changePP=round(diff,3),ci95=np.percentile((sims[:,1]-sims[:,0])*100/512,[2.5,97.5]).round(3).tolist(),
             byView={f"{v}/{i}":group([r for r in short if r["flip"]==i and r["view"]==v]) for v in (0,1) for i in (0,1)})
    result=root/(name+"-score.json")
    if result.exists():assert read(result)==out
    else:
        with result.open("x") as f:json.dump(out,f,indent=2)
    print(out["counts"],out["changePP"],out["ci95"])
    for d in theme:print({k:v["hit"] for k,v in d["policies"].items()},d["contrasts"]["route-liquid"])

if __name__=="__main__":audit(sys.argv[1])
