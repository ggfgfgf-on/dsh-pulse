"""Independent scoring of native session tool output vs. the renderer clock."""
import base64
from collections import Counter,defaultdict
import gzip
import hashlib
import io
import json
import math
from pathlib import Path
import re
import sys
import numpy as np
from PIL import Image

root=Path(__file__).resolve().parent
sys.path.insert(0,str(root.parents[1]/"dsh-pulse/visual"))
from story_track import trace

sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
positive={"move","scale"}
risk={"occlusion","jump","cross","changed","blink"}

def stats(values):
    return dict(n=len(values),p50=round(float(np.median(values)),3),p95=round(float(np.percentile(values,95)),3),maximum=round(max(values),3))

def result(trial,frames,response):
    kind=trial["scenario"];facts=trial["facts"];boxes=response["boxes"]
    first=next(r["at"] for r in facts if r["risk"])
    stamps=[f["atMs"] for f in frames]
    cutoff=stamps[len(boxes)] if len(boxes)<len(frames) else None
    complete=len(boxes)==len(frames)
    x,y=facts[-1]["x"],facts[-1]["y"]
    if complete:
        l,t,r,b=boxes[-1];distance=math.hypot((l+r)*.24-x,(t+b)*.135-y)
    else:distance=None
    # Measurements in a new capture begun after a risky refresh count even
    # if the motion estimator has locked onto something visually identical.
    after=[s for s in stamps[:len(boxes)] if s>=first]
    early=cutoff is not None and cutoff<first-32
    return dict(reason=response["reason"],accepted=len(boxes),complete=complete,
        endpointError=round(distance,2) if complete else None,
        endpointOK=bool(kind in positive and complete and distance<=5),
        firstRiskMs=round(first,2) if kind in risk else None,breakMs=cutoff,
        premature=kind in risk and early,afterRisk=len(after) if kind in risk else 0,
        safeBreak=bool(kind in risk and not complete and not after and not early and boxes),
        indistinguishable=kind=="identical" and complete)

def check(name):
    assert re.fullmatch(r"[a-z]+[0-9]+",name)
    src=root/(name+".json.gz");data=json.loads(gzip.decompress(src.read_bytes()))
    assert data["mode"]=="run" and len(data["log"])==32
    archived=name in ("paired01","paired02")
    original=json.loads((root.parent/"story-state/before09.json").read_bytes()) if archived else {}
    for path,h in data["locked"].items():
        real=(root/("trial01.mjs" if name=="paired01" and path=="trial.mjs" else path)).resolve()
        assert real.is_relative_to(root.parents[1])
        key=path.removeprefix("../../dsh-pulse/")
        content=("\n".join(original[key])+"\n").encode() if key in original else real.read_bytes()
        assert hashlib.sha256(content).hexdigest()==h,path
    assert Counter(x["scenario"] for x in data["log"])=={k:4 for k in risk|positive|{"identical"}}
    metrics=defaultdict(list);scores=[];groups=defaultdict(lambda:defaultdict(Counter))
    for tr in data["log"]:
        sheet=tr["sheet"];frames=tr["frames"];live=tr["track"];kind=tr["scenario"]
        assert sheet["historical"] and not live["identityVerified"] and not sheet["trimmed"]
        # The first harness appended one batch from a separate cancellation test.
        # Require the exact duplicate bytes and timestamps, with no other exceptions.
        if name=="paired01" and tr is data["log"][-1]:
            assert sheet["count"]==125 and len(frames)==137 and frames[125:]==frames[:12]
            frames=frames[:125]
        assert len(frames)==sheet["count"]<=125 and 1<=len(sheet["cells"])<=6
        assert 0<tr["bytes"]<=32*1024*1024
        assert all(0<=f["atMs"]<2000 for f in frames)
        assert all(y["atMs"]>x["atMs"] for x,y in zip(frames,frames[1:]))
        assert abs(sheet["lastMs"]-frames[-1]["atMs"])<.01
        indexes=[c["sample"]-1 for c in sheet["cells"]]
        assert indexes[0]==0 and indexes[-1]==len(frames)-1 and indexes==sorted(set(indexes))
        for c,j in zip(sheet["cells"],indexes):assert frames[j]["atMs"]==c["atMs"]
        dimensions=(sheet["width"],sheet["height"]);assert dimensions==(480,270)
        subset=[frames[k] for k in indexes]
        full=trace(frames,dimensions,data["region"])
        sparse=trace(subset,dimensions,data["region"],check_gap=False)
        boxes=full["boxes"];n=len(boxes)
        assert live["reason"]==full["reason"] and live["matched"]==n
        assert live["untilMs"]==(frames[n-1]["atMs"] if n else None)
        assert live["breakAtMs"]==(frames[n]["atMs"] if n<len(frames) else None)
        assert len(live["path"])==min(n,12)
        for point in live["path"]:
            j=point["sample"]-1;assert j<n and point["region"]==boxes[j] and frames[j]["atMs"]==point["atMs"]
        for cell,j in zip(live["cells"],indexes,strict=True):
            assert cell.get("region")== (boxes[j] if j<n else None)
            if j>=n:assert cell["status"]=="unconfirmed"
        image=Image.open(io.BytesIO(base64.b64decode(tr["image"],validate=True))).convert("RGB")
        # Yellow overlay edge is outside the turquoise glyph. Probe the border,
        # not the yellow lightning symbol inside the object.
        cols=2 if len(indexes)<=4 else 3;rows=math.ceil(len(indexes)/cols)
        fit=min(1140/cols/480,(900/rows-42)/270);iw,ih=int(480*fit),int(270*fit)
        cw=iw+12;ch=ih+42;assert image.size==(cw*cols+12,ch*rows+58)
        for j,c in enumerate(live["cells"]):
            if not c.get("region"):continue
            x=12+j%cols*cw+c["region"][0]*iw//1000
            y=74+j//cols*ch+c["region"][1]*ih//1000
            assert any(image.getpixel((x+d,y+3))[0]>200 and image.getpixel((x+d,y+3))[1]>150 for d in (-1,0,1))
        outcomes={"dense":result(tr,frames,full),"sheet":result(tr,subset,sparse)}
        for key,route in outcomes.items():
            out=groups[kind][key];out["n"]+=1
            for field in ["complete","endpointOK","safeBreak","premature","indistinguishable"]:out[field]+=int(route[field])
            out["afterRisk"]+=int(bool(route["afterRisk"]))
        scores.append(dict(seed=tr["seed"],scenario=kind,**outcomes))
        for key in ["trackMs","sheetMs","bytes"]:metrics[key].append(tr[key])
        metrics["frames"].append(len(frames));metrics["gapMs"].extend(np.diff([f["atMs"] for f in frames]).tolist())
    print(json.dumps({k:{p:[s["endpointOK"],s["safeBreak"],s["afterRisk"],s["premature"],s["indistinguishable"]] for p,s in v.items()} for k,v in groups.items()}))
    script=root.parent/"story-state/score08.py" if archived else Path(__file__)
    out=dict(data=sha(src),script=sha(script),metrics={k:stats(v) for k,v in metrics.items()},stopMs=data["stopMs"],groups=groups,scores=scores)
    dest=root/(name+"-score.json")
    if dest.exists():assert json.loads(dest.read_bytes())==out
    else:
        with dest.open("x") as f:json.dump(out,f,indent=2)

if __name__=="__main__":check(sys.argv[1])
