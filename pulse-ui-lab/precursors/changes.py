"""Attribute paired changes to first divergent reads, without selecting a favourite example."""
from pathlib import Path
import sys,json,gzip
from collections import Counter
root=Path(__file__).resolve().parent
sys.path.insert(0,str(root))
from score import evaluate,read,sha

def analyze(name):
    src=root/(name+".json.gz")
    data=json.loads(gzip.decompress(src.read_bytes()))
    summary=read(root/(name+"-score.json"));assert summary["input"]==sha(src)
    result={}
    for reference,variant in [("V","VAT"),("VT","VAT"),("V","VA"),("liquid","T"),("liquid","AT"),("fixed","VAT")]:
        pair=variant+"-"+reference;counts=Counter();examples={}
        for row in data["logs"]:
            left=row["paths"][reference];right=row["paths"][variant]
            frames=row["frames"]
            d=next((j for j,(l,r) in enumerate(zip(left,right,strict=True)) if l["next"]!=r["next"]),None)
            if d is None:
                counts["sameSchedule"]+=1
                if not any(m["lost"] for m in left+right):continue
            else:
                counts["changedSchedule"]+=1
                if reference!="fixed":
                    assert row["condition"]!=3
                    fidx=left[d]["due"]
                    assert fidx==right[d]["due"]
                    assert any(c["before"]<=fidx for c in row["cues"])
                if row["condition"]==3 and reference!="fixed":raise AssertionError("missing cue drift")
            moves=0
            for m in row["truth"]["marks"]:
                if m["code"]==5 or m["span"]>=80:continue
                lh=evaluate(frames,left,m)[0]=="hit";rh=evaluate(frames,right,m)[0]=="hit"
                if lh==rh:continue
                key="gain" if rh else "loss";counts[key]+=1;moves+=1
                if key not in examples:
                    excerpt={}
                    for arm,trace in [(reference,left),(variant,right)]:
                        excerpt[arm]=[{"issued":round(frames[s["due"]]["issued"],2),"ready":round(frames[s["due"]]["ready"],2),
                            "code":frames[s["due"]]["decoded"][m["slot"]],"lost":s["lost"]} for s in trace
                            if m["appeared"]-135<=frames[s["due"]]["issued"]<=m["removed"]+135]
                    examples[key]=dict(trial=row["id"],slot=m["slot"],code=m["code"],
                        start=round(m["appeared"],2),end=round(m["removed"],2),excerpt=excerpt)
            counts["changedOutcome"]+=int(moves>0)
        c=summary["short"]["contrasts"][pair]
        assert counts["gain"]==c["onlyNew"] and counts["loss"]==c["onlyOld"]
        result[pair]=dict(counts=counts,examples=examples)
    return result

if __name__=="__main__":
    reports={name:analyze(name) for name in ["main01","repeat01"]}
    out=root/"changes.json"
    if out.exists():assert read(out)==reports
    else:
        with out.open("x") as f:json.dump(reports,f,indent=2)
    for name,groups in reports.items():print(name,{k:dict(v["counts"]) for k,v in groups.items()})
