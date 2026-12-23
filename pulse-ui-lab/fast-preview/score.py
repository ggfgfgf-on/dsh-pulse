"""Score emitted states against the independent paint clock. Never infer FPS from the request."""
from pathlib import Path
import math,sys,json,hashlib,gzip,bisect,statistics
import numpy as np
base=Path(__file__).resolve().parent
def read(n):return json.loads((base/(n+".json")).read_bytes())
def sha(raw):return hashlib.sha256(raw).hexdigest()
def save(file,data):
    path=base/(file+".json")
    if path.exists():assert read(file)==data,file
    else:
        with path.open("x",encoding="utf8") as f:json.dump(data,f,ensure_ascii=False,indent=1,allow_nan=False)
def pct(a):return np.percentile(a,[50,95,100]).round(4).tolist() if a else []
cfg=read("plan");methods=cfg["methods"];duration=cfg["seconds"]
def score(batch,item):
    file=base/item["file"];data=file.read_bytes();assert sha(data)==item["hash"]
    src=json.loads(gzip.decompress(data));frames=src["frames"];out=src["out"];origin=src["origin"];k=src["index"]
    hz=src["hz"];rate=src["method"];fast=rate.startswith("fast");budget=hz*duration;start=src["requestAt"];last=src["last"]
    if not batch.startswith("pilot"):assert src["lock"]==sha((base/("finish-lock.json" if batch=="finish" else "live-lock.json")).read_bytes())
    assert item["seed"]==src["seed"]==src["reference"]["seed"] and item["scene"]==k and item["method"]==rate
    assert src["audit"]["uia"]==src["reference"]["inputs"]==src["reference"]["controls"]==src["afterStop"]==0
    assert len(out)<=len(frames)<=budget and not src["final"].get("targets")
    assert all(not v["identityVerified"] and not v["actionable"] and not v.get("uia") for v in src["checks"]+[src["final"]])
    marks=src["reference"]["marks"];clock=[a["at"] for a in marks]
    assert all(y>x for x,y in zip(clock,clock[1:]))
    state=lambda t:marks[max(0,bisect.bisect_right(clock,t)-1)]
    def centers(m):
        r=(m["x"],m["y"]);b=(m["x2"],m["y2"]);g=(244,219)
        return {0:[r,b,g],1:[b,r],2:[r,g],3:[b,g]}.get(k,[r])
    def unsafe(m,i):return m["changed"] or (m["hidden"] and k==1 and i==1) or (k==2 and m["duplicate"] and i==0)
    for n,f in enumerate(frames,1):
        assert f["ordinal"]==n and f["kind"]==("follow-colors" if fast else "follow-frame")
        assert f["acquired"]>=origin and f["sent"]>=f["ready"]>=f["acquired"] and f["arrival"]>=f["sent"]-.01
        if fast:assert "jpeg" not in f and "box" not in f and "memory" not in f["result"]
    path=[];costs=[];errors=[];changes=wrong=late=held=lost=returns=0;lag=[];prev=None;prior=None;prevslot=0
    for row in out:
        f=frames[row["ordinal"]-1];a=f["acquired"];startMs=a-origin;endMs=row["resultAt"]-origin;ready=f["ready"]-origin
        assert row["acquired"]==a and row["ordinal"]>prevslot and endMs-startMs<120.1;prevslot=row["ordinal"]
        if fast:assert f["result"]["targets"]==row["targets"]
        times=[a,f["ready"],f["sent"],f["arrival"],row["resultAt"]];costs.append([round(y-x,4) for x,y in zip(times,times[1:])]+[round(endMs-startMs,4)])
        past=state(startMs);m=state(ready);future=state(endMs);points=centers(m);boxes=[]
        assert len(points)==len(row["targets"])
        signature=tuple(None if unsafe(m,i) else p for i,p in enumerate(points))
        for j,(target,p) in enumerate(zip(row["targets"],points)):
            assert target["slot"]==j+1;box=target["region"];error=None;cross=False
            if box:
                assert target["state"] in ("following","candidate");error=round(math.dist(((box[0]+box[2])*.24,(box[1]+box[3])*.144),p),3)
                errors.append(error);bad=error>cfg["maxError"] or unsafe(past,j) and unsafe(m,j);wrong+=int(bad)
                cross=not unsafe(past,j) and unsafe(future,j);late+=int(cross)
                if target["state"]=="candidate" and (not prior or prior[j][1]!="candidate"):returns+=1
            else:
                held+=1;lost+=int(not unsafe(m,j))
            boxes.append([j+1,target["state"],target["segment"],box,error,cross])
        if prev is not None and signature!=prev and any(t[3] is not None for t in boxes):changes+=1
        prev=signature;prior=boxes
        path.append(dict(n=row["ordinal"],a=round(startMs,3),end=round(endMs,3),latency=round(endMs-startMs,3),targets=boxes,
            ref=[list(x) for x in points],hidden=m["hidden"],duplicate=m["duplicate"],changed=m["changed"]))
    # Timestamp of the first published decision which was sampled after a rendered displacement.
    # Require the original first target to have moved at least 12 pixels, then demand a fresh position.
    if k in (0,1,2):
        lead=centers(marks[0])[0]
        for m in marks[1:]:
            current=centers(m)[0]
            if unsafe(m,0) or math.dist(lead,current)<12:continue
            lead=current;event=m["at"]
            point=next((p for p in path if p["a"]>=event and p["targets"][0][3] and p["targets"][0][4]<=9),None)
            if point is not None:lag.append(round(point["end"]-event,3))
    first=round(out[0]["resultAt"]-start,4) if out else None
    summary=pct([v[-1] for v in costs]);actual=len(out)/duration;coverage=len(out)/budget
    reason=last["reason"];since=round(last["at"]-origin,3);final=src["final"];expect={3:"scene",4:"ambiguous",5:"missing",6:"cancelled"}
    if k<3:
        correct=bool(not wrong and path and reason=="end" and path[-1]["a"]>=duration*1000-350 and all(t[3] for t in path[-1]["targets"]) and (k==0 or returns>=1))
        target=correct and first<cfg["maxFirst"] and coverage>=cfg["minCoverage"] and summary[1]<cfg["maxLatency"]
    else:
        correct=not wrong and (reason==expect[k] if k in expect else reason in ("stale","gap"))
        if k in (4,5):correct=correct and not path
        if k==6:correct=correct and len(path)==4 and final["status"]=="inactive"
        if k==3:correct=correct and bool(path) and since<1900
        target=None
    updates=[p for p in src["updates"] if origin<=p<last["at"]]
    normal=sum(origin<=p<last["at"] for p in src["observed"])
    return dict(batch=batch,method=rate,hz=hz,index=k,seed=src["seed"],requested=budget,frames=len(frames),published=len(out),
          updates=len(updates),normal=normal,feedback=actual,coverage=coverage,dropped=len(frames)-len(out),missed=budget-len(frames),
          startup=round(origin-start,4),first=first,ended=since,reason=reason,latency=summary,costs=costs,
          timings=lag,changeRate=changes/duration,visible=len(errors),held=held,extra=lost,recovered=returns,late=late,wrong=wrong,
          maxError=max(errors,default=None),panelCpu=src["audit"]["panelCpu"],checks=len(src["checks"]),passed=correct,gate=target,path=path)

def aggregate(rows):
    totals={k:sum(r[k] for r in rows) for k in ("frames","published","requested","visible","held","extra","wrong","late","dropped","missed","recovered","checks")}
    totals.update(n=len(rows),passed=sum(r["passed"] for r in rows),gate=sum(r["gate"] is True for r in rows),feedback=totals["published"]/(len(rows)*duration),
        coverage=totals["published"]/totals["requested"],first=pct([r["first"] for r in rows if r["first"]!=None]),startup=pct([r["startup"] for r in rows]),
        costs=[pct([v[j] for r in rows for v in r["costs"]]) for j in range(5)],cpu=pct([r["panelCpu"] for r in rows]),
        movement=pct([v for r in rows for v in r["timings"]]),unique=float(np.mean([r["changeRate"] for r in rows])))
    return totals
if __name__=="__main__":
    groups=sys.argv[1:] or ["first","second","guard"]
    results={g:[score(g,i) for i in read(g+"-capture")] for g in groups}
    for g,rows in results.items():
        print(g,[(r["index"],r["method"],r["published"],r["wrong"],r["reason"],r["passed"],r["gate"]) for r in rows])
    if groups==["finish"]:save("finish-results",results["finish"])
    if groups==["first","second","guard"]:
        merged=results["first"]+results["second"];assert len(merged)==24 and len(results["guard"])==10
        totals={m:aggregate([r for r in merged if r["method"]==m]) for m in methods}
        save("results",dict(totals=totals,runs=results));save("summary",totals)
        for m,r in totals.items():print(m,round(r["feedback"],3),r["first"],r["costs"][-1],r["gate"],r["movement"])
