"""Check live fixtures and replay captured occlusions under deliberate counterexamples."""
import sys,gzip,json,hashlib,base64
from pathlib import Path
import numpy as np
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base.parents[1]/"dsh-pulse/visual"))
from live_follow import LiveTracker,decode
def read(name):return json.loads((base/(name+".json")).read_bytes())
def save(name,doc):
    dest=base/(name+".json")
    if dest.exists():assert read(name)==doc
    else:
        with dest.open("x") as f:json.dump(doc,f,indent=1,allow_nan=False)
view=[];checks=[];allrows=[];clips=[]
for part in ("first","second"):
    for meta,r in zip(read(part+"-capture"),read(part+"-results")["records"],strict=True):
        raw=(base/meta["file"]).read_bytes();assert hashlib.sha256(raw).hexdigest()==meta["hash"]
        item=json.loads(gzip.decompress(raw));assert meta["seed"]==r["seed"]==item["seed"]
        samples=item["packets"];points=r["path"];n=len(points);allrows.append(r);pictures=[]
        assert len(item["readouts"])>=1 or not points
        for s in item["readouts"]:
            if s["region"]:assert s["ageMs"]<=190
            if s["status"] in ("suspended","stale","stopped","ended"):assert not s["region"]
        for k,record in enumerate(points):
            message=samples[record["n"]-1];encoded=message["jpeg"]
            assert message["box"]==record["app"] and record["t"]<=record["ready"]<=record["result"]
            assert len(encoded)<900000 and base64.b64decode(encoded,validate=True)[:2]==b"\xff\xd8"
            if record["state"]=="suspended":assert record["candidate"] is None
            pictures.append(encoded)
        view.append({**{k:r[k] for k in ["seed","scene","passed","reason","scale","transition","revealed","ended","segments","reentry","straddle","wrong"]},
            "group":part,"path":points,"pictures":pictures,"choices":r["steps"]})
        if r["scene"]!="occlusion" or r["segments"]!=2:continue
        hold=next(p["n"]-1 for p in points if p["state"]=="suspended")
        found=next(p["n"]-1 for p in points if p["state"]=="resumed")
        frames=[decode(row) for row in samples];initial=item["region"]
        for scenario in ("original","no-uia","pin-missing","different-texture","late","duplicate"): 
            engine=LiveTracker(initial,scenario!="no-uia");log=[]
            for k,s in enumerate(samples):
                img=frames[k].copy();box=s["box"];at=s["acquired"]-item["origin"]
                if scenario=="pin-missing" and k==hold+1:box=None
                if scenario=="late" and k>=found:at+=300
                if k>=found and scenario in ("different-texture","duplicate"):
                    x,y,u,v=[round(z*t/1000) for z,t in zip(box,[480,288,480,288])]
                    if scenario=="different-texture":img[y:v,x:u]=255-img[y:v,x:u]
                    else:img[3:3+v-y,340:340+u-x]=img[y:v,x:u]
                out=engine.step(img,at,box if engine.uia else None);log.append(out)
                if out["status"]=="stopped":break
            resumed=any(v["status"]=="resumed" for v in log)
            assert resumed==(scenario=="original"),(item["seed"],scenario,log[-1])
            assert all(v["region"] is None for v in log[hold:found])
            checks.append(dict(seed=item["seed"],scenario=scenario,reason=log[-1]["reason"],resumed=resumed))
        clips.append(item["seed"])
assert len(allrows)==48 and sum(r["returned"] for r in allrows)==sum(len(t["pictures"]) for t in view)
out={"episodes":len(clips),"checks":checks,"counts":{}}
for label in ("latency","returnMs","cost"):
    out[label]=np.percentile([t for r in allrows for t in r[label]],[50,95,100]).round(3).tolist()
for label in ("stopMs","reentry"):
    out[label]=np.percentile([r[label] for r in allrows if r[label]!=None and r["passed"]],[50,95,100]).round(3).tolist()
for key in ("frames","returned","passed","precise","visible","paused","wrong","straddle"):out["counts"][key]=sum(r[key] for r in allrows)
save("stress",out);save("viewer-data",view);print(out["counts"],len(checks),out["latency"],out["stopMs"],out["reentry"])
