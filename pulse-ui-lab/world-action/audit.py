"""Independent archive checks: pixels, identity, branch integrity, model inputs and receipts."""
import base64,gzip,hashlib,io,json,sys
from pathlib import Path
from collections import Counter
import numpy as np
from PIL import Image

root=Path(__file__).resolve().parent
def read(name):return json.loads((root/name).read_bytes())
def digest(raw):return hashlib.sha256(raw).hexdigest()
def image(text):return Image.open(io.BytesIO(base64.b64decode(text,validate=True))).convert("RGB")
plan=read("plan.json");actions=plan["actions"];seal=read("seal.json")

def readout(frame,expected):
    # Sample the marker centreline in raw PNG, without invoking the tracker
    # or the feature extractor. The renderer logs subpixel positions separately.
    im=image(frame);assert im.size==(352,202) and im.getpixel((223,11))==(255,255,255)
    code=sum(1<<i for i in range(16) if im.getpixel((10+i*9,11))==(255,165,0))
    tick=sum(1<<i for i in range(10) if im.getpixel((238+i*10,11))==(255,255,255))
    assert code==expected
    a=np.asarray(im);y,x=np.where((a[:,:,1]==211)&(a[:,:,0]<65))
    assert x.size>100 and x.max()-x.min()==25 and y.max()-y.min()==25
    return tick,int(x.min())+13

def confirm(split,seeds):
    src=(root/(split+".json.gz")).read_bytes();capture=json.loads(gzip.decompress(src))
    poses=read(split+"-poses.json");states=read(split+"-states.json");truth=read(split+"-truth.json")
    assert poses["source"]==digest(src)
    assert len(states)==len(truth)==len(capture["rows"])==len(poses["poses"])==plan["groups"][split]
    stats=Counter();pairs=[];overlap=set()
    if split in ("hold","repeat"):
        score=read(split+"-score.json");pred=read(split+"-predictions.json")
        assert score["source"]==digest(src) and score["seal"]==capture["seal"]==digest((root/"seal.json").read_bytes())
    for i,row in enumerate(capture["rows"]):
        assert row["seed"] not in seeds and row["seed"]==plan["seed"][split]+37*i
        seeds.add(row["seed"]);audit=row["audit"]
        assert len(row["paths"])==4 and len({p["action"] for p in row["paths"]})==4
        assert states[i]["status"]=="ready" and sorted(states[i])==["status","v","x"]
        overlap.add((states[i]["x"],states[i]["v"]))
        pixel=row["prefix"][-1]["png"];key=digest(base64.b64decode(pixel))
        for f in row["prefix"]:
            t,x=readout(f["png"],audit["token"]);assert t==f["t"]
            assert abs(x-audit["x"]-audit["v"]*(t-200)/1000)<.501
        assert abs(states[i]["x"]-audit["x"])<=1
        view=truth[i];assert view["reset"]==key and view["fault"]==audit["fault"]
        actual={}
        for p in row["paths"]:
            a=p["action"];assert p["pixel"]==key and p["reset"]==row["stamp"]
            stats["branches"]+=1;stats["requests"]+=p["calls"];stats["applied"]+=p["applied"]
            if a!="coast" and p["receipt"]!="applied":stats[p["receipt"] or "missingReceipt"]+=1
            if p["receipt"]=="applied":stats["confirmedReceipt"]+=1
            assert p["calls"]==(0 if a=="coast" else 1)
            assert p["applied"]==(0 if a=="coast" or audit["fault"]=="reject" else 1)
            assert p["receipt"]==(None if a=="coast" or audit["fault"]=="missing" else "refused" if audit["fault"]=="reject" else "applied")
            for r in p["readings"]:
                t,x=readout(r["png"],audit["token"])
                assert t==r["t"]+200 and abs(x-r["actual"])<=.50001
                assert x==view["paths"][a][plan["times"].index(r["t"])]
                stats["labels"]+=1;actual[a]=x
        if split in ("hold","repeat"):
            predicted=pred["results"][i];assert predicted["kind"]=="forecast" and not predicted["verified"]
            means=[abs(b["steps"][-1]["x"]-actual[b["action"]]) for b in predicted["branches"]]
            pairs.append(sum(means)/4)
            if audit["fault"]=="reject":assert len(set(actual.values()))==1
    assert stats["requests"]==stats["applied"]+stats["refused"]
    assert stats["applied"]==stats["confirmedReceipt"]+stats["missingReceipt"]
    if pairs:assert abs(np.mean(pairs)-score["horizons"]["300"]["model"]["mean"])<.000006
    return dict(stats),overlap

if __name__=="__main__":
    assert all(digest((root/f).read_bytes())==h for f,h in seal["files"].items())
    seeds=set();training=set();result={}
    for name in ("train","calibrate","hold","repeat"):
        counts,states=confirm(name,seeds);result[name]=counts
        if name in ("train","calibrate"):training.update(states)
        else:counts["sameNumericInputAsDevelopment"]=len(training & states)
    bad=read("guard-states.json");probes=read("guard-predictions.json")["results"]
    assert len(bad)==len(probes)==90 and all(s["status"]=="abstain" for s in bad)
    assert all(p["kind"]=="abstain" and "branches" not in p for p in probes)
    result["guard"]=dict(Counter(s["reason"] for s in bad));print(json.dumps(result))
    if "--record" in sys.argv:
        with (root/"audit.json").open("x") as f:json.dump(result,f,indent=2)
    else:assert read("audit.json")==result
