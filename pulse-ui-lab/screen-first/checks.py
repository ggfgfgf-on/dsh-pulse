"""Verify stored results against the original JPEG stream. No recapture or applications."""
from pathlib import Path
import json,gzip,hashlib,sys
import numpy as np
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base.parents[1]/"dsh-pulse/visual"))
from pixel_follow import PixelFollow
from live_follow import decode,LiveTracker
def read(n):return json.loads((base/(n+".json")).read_bytes())
def save(n,v):
    file=base/(n+".json")
    if file.exists():assert read(n)==v,n
    else:
        with file.open("x") as f:json.dump(v,f,allow_nan=False,indent=1)
groups=["first","second","long","paced","short"];view=[];summary={};counters={}
def pct(values):return np.percentile(values,[50,95,100]).round(3).tolist() if values else []
for tag in groups:
    data=read(tag+"-results");refs=read(tag+"-capture");rec=data["records"]
    for ref,r in zip(refs,rec,strict=True):
        raw=(base/ref["file"]).read_bytes();assert hashlib.sha256(raw).hexdigest()==ref["hash"]
        trial=json.loads(gzip.decompress(raw));assert trial["seed"]==r["seed"] and trial["uia"]==0
        assert trial["reference"]["inputs"]==0 and trial["reference"]["controls"]==0 and trial["revoked"]
        frames=trial["packets"];points=r["path"];out=[];last=0;searching=False
        assert len(points)==len(trial["decisions"])
        for i,p in enumerate(points):
            packet=frames[p["frame"]-1];assert packet["state"]=="visual" and packet["box"] is None
            assert packet["ordinal"]>last and p["at"]>=p["ready"]>=p["start"];last=packet["ordinal"]
            if p["status"]=="searching":assert p["box"] is None;searching=True
            elif p["status"]=="candidate":
                assert searching and points[i-1]["reason"]=="confirming" and p["segment"]==points[i-1]["segment"]+1
                searching=False
            assert p["at"]-p["start"]<=120.01 and trial["decisions"][i]["region"]==p["box"]
            out.append(packet["jpeg"])
        # Keep the final vetoed input, separate from returned positions.
        if len(frames)>last and r["reason"] not in ("end","gap"):assert len(frames)==last+1
        view.append(dict(group=tag,seed=r["seed"],scene=r["scene"],steps=points,pictures=out,passed=r["passed"],
           reason=r["reason"],ended=r["ended"],seconds=r["seconds"],switches=r["switches"],gaps=r["lost"],reentry=r["reentry"],
           strict=r["methods"]["strict"],pick=r["pick"],cross=r["cross"],blind=r["blind"],unknown=r["unknown"]))
        if tag not in ("first","second"):continue
        if r["scene"]=="same":
            # Replacing only the private fixture label cannot change the pixel inputs.
            assert r["unknown"]>0 and not any(q["status"]=="candidate" for q in points)
            continue
        if r["scene"] not in ("hide","repeat"):continue
        end=next(p["frame"]-1 for p in points if p["status"]=="candidate");start=next(p["frame"]-1 for p in points if p["status"]=="searching")
        for mode in ("single","duplicate","wrong","delay","empty","original"):
            engine=PixelFollow(trial["region"]);outcome=[]
            for i,f in enumerate(frames):
                img=decode(f);at=f["acquired"]-trial["origin"]
                if i>=end-1:
                    if mode=="single" and i>=end:img[:]=0
                    if mode=="duplicate":
                        b=points[end]["box"];x,y,x1,y1=[round(x*l/1000) for x,l in zip(b,[480,288,480,288])]
                        img[8:8+y1-y,365:365+x1-x]=img[y:y1,x:x1]
                    if mode=="wrong":img=255-img
                    if mode=="delay":at+=420
                    if mode=="empty":img[:]=0
                state=engine.step(img,at);outcome.append(state)
                if state["status"]=="stopped":break
            accepted=any(s["status"]=="candidate" for s in outcome);expected=mode=="original"
            counters.setdefault(mode,[]).append(dict(seed=r["seed"],detected=accepted,expected=expected,reason=outcome[-1]["reason"]))
    summary[tag]=data["summary"]
main=read("first-results")["records"]+read("second-results")["records"]
summary["main"]={k:sum(r[k] for r in main) for k in ("visible","correct","cross","inputs","output","wrong","unknown","switches","uiaCalls","inputsSent")}
summary["main"].update(latency=pct([v for r in main for v in r["latency"]]),reentry=pct([v for r in main for v in r["reentry"]]),
  samples=len(main),passed=sum(r["passed"] is True for r in main),blind=sum(r["blind"] for r in main))
save("checks",dict(summaries=summary,cases=counters));save("viewer",view)
print(summary["main"],{k:sum(x["detected"] for x in v) for k,v in counters.items()},sum(len(s["steps"]) for s in view))
