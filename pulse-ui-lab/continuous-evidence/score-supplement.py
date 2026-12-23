"""Independent timing and pixel-coordinate audit over the recorded bounded streams."""
from pathlib import Path
import json,sys,gzip,hashlib,collections
import numpy as np
base=Path(__file__).resolve().parent
def read(x):return json.loads((base/x).read_bytes())
def sha(x):return hashlib.sha256((base/x).read_bytes()).hexdigest()
cfg=read("plan.json");plan=read("supplement.json");methods=("standard","visual","fused");safe={"slide","scale","rotate","partial","reorder"}

def metrics(row):
    assert row["revoked"] and row["permission"]==1
    raw=row["frames"];truth=row["truth"];samples=truth["samples"];kind=row["kind"]
    assert row["stage"]["initial"]=="rowA.instance1" and row["stage"]["current"]=="rowA.instance"+str(2 if kind=="swap" else 1)
    assert all(0<=r["atMs"]<=r["readyMs"]<=2000 for r in raw) and len(raw)==row["info"]["count"]
    assert all(a["readyMs"]<=b["atMs"] for a,b in zip(raw,raw[1:]))
    assert all(a["at"]<b["at"] for a,b in zip(samples,samples[1:]))
    y=np.array([s["at"] for s in samples]);ready=np.array([r["readyMs"] for r in raw]);marks=np.searchsorted(y,ready,side="right")-1
    assert marks.min()>=0;xyz=np.array([[s["x"],s["y"]] for s in samples]);center=xyz[marks]
    assert row["fused"]["matched"]<=row["visual"]["matched"]
    assert row["fused"]["app"]["corroborated"]==row["fused"]["matched"] and row["fused"]["app"]["verified"]==False
    for p in row["fused"]["path"]:
        assert row["fused"]["boxes"][p["sample"]-1]==p["region"]
        assert raw[p["sample"]-1]["readyMs"]==p["readyMs"]
    result=dict(seed=row["seed"],kind=kind,count=len(raw),transition=truth["transition"],uiaChanged=(kind=="swap"),held=row["fused"]["held"],
                maxGap=round(float(np.diff([r["atMs"] for r in raw]).max()),2))
    moment=next(j for j,r in enumerate(raw) if r["readyMs"]>=truth["transition"]+185)
    result["view"]=dict(frame=moment,ready=raw[moment]["readyMs"],box=samples[marks[moment]]["box"])
    for method in methods:
        record=row[method];n=record["matched"];assert len(record["boxes"])==n
        assert n<=len(raw) and (record["reason"]=="end")== (n==len(raw))
        boxes=np.array(record["boxes"],float).reshape(-1,4)
        predicted=(boxes[:,:2]+boxes[:,2:])*np.array(plan["size"])/2000
        errors=np.linalg.norm(predicted-center[:n],axis=1)
        good=int((errors<=6).sum())
        passed=kind in safe and n==len(raw) and not row["info"]["trimmed"] and row["info"]["lastMs"]>=1910 and good==n
        stop=ready[n] if n<len(raw) else None
        leaked=int((ready[:n]>=truth["transition"]).sum()) if kind not in safe else 0
        stopped=kind not in safe and n>=2 and not leaked and stop is not None and -20<=stop-truth["transition"]<=90
        result[method]=dict(n=n,coverage=round(n/len(raw),6),good=good,passed=bool(passed),safeStop=bool(stopped),
            late=bool(leaked),leaked=leaked,reason=record["reason"],stop=float(stop) if stop is not None else None,
            finalError=round(float(errors[-1]),3) if n else None,center95=round(float(np.percentile(errors,95)),4) if n else None,
            elapsed=record["ms"],viewBox=record["boxes"][moment] if moment<n else None)
    return result

def summary(rows,method):
    records=[r[method] for r in rows];n=len(rows)
    eligible=sum(r["kind"] in safe for r in rows);kept=[r[method] for r in rows if r["kind"] in safe]
    frameCount=sum(r["count"] for r in rows if r["kind"] in safe)
    return dict(n=n,eligible=eligible,danger=n-eligible,frames=frameCount,
       goodFrames=sum(r["good"] for r in kept),passed=sum(r["passed"] for r in records),
       safeStop=sum(r["safeStop"] for r in records),leaked=sum(r["late"] for r in records),
       errors=collections.Counter(r["reason"] for r in records),processing=np.percentile([r["elapsed"] for r in records],[50,95]).round(4).tolist())

for split in sys.argv[1:]:
    index=read(split+"-capture.json");rows=[]
    if split!="pretest":
        assert len(index)==plan["n"]
        for file,h in read("supplement-lock.json").items():assert sha(file)==h,file
    for i,r in enumerate(index):
        assert r["hash"]==sha(r["file"]) and r["seed"]==plan["seeds"][split]+i
        item=json.loads(gzip.decompress((base/r["file"]).read_bytes()))
        assert item["seed"]==r["seed"] and item["kind"]==plan["cases"][i%8]
        assert item["seal"]==(None if split=="pretest" else sha("supplement-lock.json"))
        rows.append(metrics(item))
    total={m:summary(rows,m) for m in methods}
    by={style:{m:summary([r for r in rows if r["kind"]==style],m) for m in methods} for style in plan["cases"]}
    result=dict(part=split,frames=sum(r["count"] for r in rows),summary=total,by=by,records=rows)
    file=base/(split+"-result.json")
    if file.exists():assert read(file)==result
    else:
        with file.open("x") as stream:json.dump(result,stream,indent=1,allow_nan=False)
    print(split,result["frames"],total,flush=True)
