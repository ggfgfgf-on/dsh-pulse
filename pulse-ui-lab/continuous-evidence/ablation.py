"""Post-capture ablations. This script cannot record an image or send an action."""
from pathlib import Path
import json,math,sys,hashlib,gzip,base64,collections,time
from concurrent.futures import ThreadPoolExecutor
import numpy as np,cv2
base=Path(__file__).resolve().parent;plugin=base.parents[1]/"dsh-pulse"
sys.path.insert(0,str(plugin/"visual"))
from competition import PoseMotion
from fluid_patch import FluidPatch
cv2.setNumThreads(1)
def read(name):return json.loads((base/name).read_bytes())
def one(entry):
    b=(base/entry["file"]).read_bytes();assert hashlib.sha256(b).hexdigest()==entry["hash"]
    row=json.loads(gzip.decompress(b));frames=row["frames"];history=row["truth"]["samples"];kind=row["kind"]
    times=np.array([r["readyMs"] for r in frames]);ticks=[r["at"] for r in history]
    centers=np.array([[r["x"],r["y"]] for r in history])[np.searchsorted(ticks,times,side="right")-1]
    def trace(enhanced,shrink):
        w,h=(384,240) if shrink else (448,280)
        l,t,r,b=[round(x*n/1000) for x,n in zip(row["region"],(w,h,w,h))]
        method=FluidPatch if enhanced else PoseMotion;boxes=[];tracker=None;reason="end"
        for sample in frames:
            image=cv2.imdecode(np.frombuffer(base64.b64decode(sample["jpeg"]),np.uint8),cv2.IMREAD_COLOR)
            if shrink:image=cv2.resize(image,(w,h),interpolation=cv2.INTER_AREA)
            stamp=sample["atMs"]/1000.
            if tracker is None:tracker=method(image,(l,t,r-l,b-t),stamp)
            status,rect=tracker.observe(image,stamp)
            if rect is None:reason=status;break
            x,y,bw,bh=rect;boxes.append([round(a*1000/d) for a,d in zip((x,y,x+bw,y+bh),(w,h,w,h))])
        n=len(boxes);q=np.asarray(boxes).reshape(-1,4);diff=(q[:,:2]+q[:,2:])*np.array([448,280])/2000-centers[:n]
        good=int((np.linalg.norm(diff,axis=1)<=6).sum())
        allowed=kind not in ("swap","hidden","clone")
        passed=bool(allowed and good==len(frames) and not row["info"]["trimmed"] and row["info"]["lastMs"]>=1910)
        return dict(n=n,reason=reason,good=good,passed=passed,adverse=int(not allowed and n>0 and times[n-1]>=row["truth"]["transition"]))
    res={"seed":row["seed"],"kind":kind,"count":len(frames)}
    res["standard"]=dict(n=row["standard"]["matched"],reason=row["standard"]["reason"])
    res["oldNative"]=trace(False,False);res["smallMotion"]=trace(True,True);res["fullMotion"]=trace(True,False)
    n=res["fullMotion"]["n"];d=row["truth"]["transition"]
    if kind=="swap":n=min(n,int(np.sum(times<d)))
    if kind in ("clone","hidden") and n<len(times) and res["fullMotion"]["reason"] in ("lost","ambiguous","appearance") and n>1:n-=1
    res["recovered"]=dict(n=n,late=bool(kind in ("clone","hidden","swap") and n and times[n-1]>=d),
           inBand=bool(kind in ("clone","hidden","swap") and 1<n<len(times) and -20<=times[n]-d<=90))
    return res

for tag in sys.argv[1:]:
    with ThreadPoolExecutor(max_workers=2) as workers:rows=list(workers.map(one,read(tag+"-capture.json")))
    scored=read(tag+"-result.json")["records"]
    for s,r in zip(scored,rows,strict=True):
        assert r["seed"]==s["seed"]
        if tag in ("third","fourth"):assert r["fullMotion"]["n"]==s["visual"]["n"]+s["held"],(r["seed"],r["fullMotion"],s["visual"])
    print(tag,[sum(v[key]["passed"] for v in rows) for key in ("oldNative","smallMotion","fullMotion")],flush=True)
    file=base/(tag+"-ablation.json")
    if file.exists():assert read(file)==rows
    else:
        with file.open("x") as stream:json.dump(rows,stream,indent=2)
