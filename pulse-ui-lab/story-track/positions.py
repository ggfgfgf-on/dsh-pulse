"""Check the returned trajectory coordinates against held-out fixture pixels."""
from pathlib import Path
import base64,gzip,hashlib,io,json
import numpy as np
from PIL import Image

base=Path(__file__).resolve().parent
def audit(name):
    blob=(base/(name+".json.gz")).read_bytes()
    rows=json.loads(gzip.decompress(blob))["log"]
    score=json.loads((base/(name+"-score.json")).read_bytes())
    assert score["data"]==hashlib.sha256(blob).hexdigest()
    errors=[];ahead=0;accepted=0;published=0;long=[];starts=0;skipped=0
    for r in rows:
        selected={c["sample"]:c["region"] for c in r["track"]["cells"] if "region" in c}
        published+=len(selected);starts+=int(bool(selected))
        for point in r["track"]["path"]:
            if point["sample"] in selected:assert selected[point["sample"]]==point["region"]
            selected[point["sample"]]=point["region"]
        accepted+=len(selected)
        if r["scenario"] in ("move","scale"):long.append(r["trackMs"])
        if r["scenario"] in ("move","scale","identical"):risk=float("inf")
        else:risk=next(q["at"] for q in r["facts"] if q["risk"])
        for i,box in selected.items():
            frame=r["frames"][i-1]
            ahead+=int(frame["atMs"]>=risk)
            # Independent colour mask for the self-drawn turquoise ring. No
            # tracking code, search window or schedule is used by this check.
            values=np.asarray(Image.open(io.BytesIO(base64.b64decode(frame["jpeg"]))),dtype=np.int16)
            red,green,blue=values.transpose(2,0,1)
            ys,xs=np.where((green>=140)&(blue>115)&(green-red>=47))
            if len(xs)<25:
                skipped+=1;continue
            x,y=(xs.min()+xs.max()+1)*.5,(ys.min()+ys.max()+1)*.5
            l,t,h,b=box
            errors.append(float(np.hypot(x-(l+h)*.24,y-(t+b)*.135)))
    return {"sha":score["data"],"clips":len(rows),"seeds":starts,"tileBoxes":published,
        "positions":accepted,"unreadable":skipped,"postRisk":ahead,
        "over5px":sum(e>5 for e in errors),"maxPx":round(max(errors),3),
        "p95Px":round(float(np.percentile(errors,95)),3),"movingQueryMedianMs":round(float(np.median(long)),3)}

report={k:audit(k) for k in ("paired01","paired02")}
out=base/"position-audit.json"
if out.exists():assert json.loads(out.read_bytes())==report
else:
    with out.open("x") as f:json.dump(report,f,indent=2)
print(json.dumps(report))
