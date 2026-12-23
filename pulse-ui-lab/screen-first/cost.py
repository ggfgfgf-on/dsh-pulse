"""Like-for-like replay cost. Alternate evaluation order; UIA is never available."""
from pathlib import Path
import sys,hashlib,json,gzip,time,statistics
import numpy as np
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base.parents[1]/"dsh-pulse/visual"))
from live_follow import decode,LiveTracker
from pixel_follow import PixelFollow
def read(n):return json.loads((base/(n+".json")).read_bytes())
out={};methods=["strict","small","full","adaptive"]
for group in ["first","second","paced"]:
    entries=read(group+"-capture");score=read(group+"-results")["records"];costs={k:[] for k in methods};rows=[]
    for row,r in zip(entries,score,strict=True):
        raw=(base/row["file"]).read_bytes();assert hashlib.sha256(raw).hexdigest()==row["hash"]
        item=json.loads(gzip.decompress(raw));assert item["uia"]==0 and item["seed"]==r["seed"]
        sequence=item["packets"];engines={k:PixelFollow(item["region"],k) for k in methods if k!="strict"}
        engines["strict"]=LiveTracker(item["region"],False);series={k:[] for k in methods};compared={k:[] for k in methods}
        for i,s in enumerate(sequence):
            frame=decode(s);at=s["acquired"]-item["origin"];start=(i+item["seed"])%4
            for k in methods[start:]+methods[:start]:
                engine=engines[k]
                if getattr(engine,"failed",None) or getattr(engine,"failure",None):continue
                t=time.perf_counter_ns();z=engine.step(frame,at,None);duration=(time.perf_counter_ns()-t)/1e6
                series[k].append(duration);compared[k].append([z["status"],z["segment"],z["region"]])
        p={"seed":item["seed"],"scene":item["scene"]}
        for k in methods:
            cost=statistics.median(series[k]);costs[k].append(cost);p[k]=round(cost,5)
            assert sum(x[2]!=None for x in compared[k])==r["methods"][k]["visible"],(group,item["seed"],k)
        rows.append(p)
    stats={k:round(statistics.median(v),4) for k,v in costs.items()}
    a=np.asarray(costs["adaptive"]);rng=np.random.default_rng(241585);ix=rng.integers(len(rows),size=(5000,len(rows)))
    change={k:np.percentile(np.median((a-np.array(costs[k]))[ix],axis=1),[2.5,50,97.5]).round(4).tolist() for k in ("full","small")}
    out[group]=dict(median=stats,difference=change,rows=rows);print(group,stats,change,flush=True)
if sys.argv[1:]==["record"]:
    with (base/"cost.json").open("x") as f:json.dump(out,f,indent=1,allow_nan=False)
