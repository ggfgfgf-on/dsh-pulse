"""Reconcile every published box with the independent paint log and the active read lease."""
import json,sys,math,bisect,gzip,hashlib,statistics
from pathlib import Path
import numpy as np
base=Path(__file__).resolve().parent
def read(name):return json.loads((base/(name+".json")).read_bytes())
def sha(raw):return hashlib.sha256(raw).hexdigest()
def pct(a):return np.percentile(a,[50,95,100]).round(5).tolist() if a else []
def save(name,v):
    p=base/(name+".json")
    if p.exists():assert read(name)==json.loads(json.dumps(v)),name
    else:
        with p.open("x",encoding="utf8") as f:json.dump(v,f,indent=1,ensure_ascii=False,allow_nan=False)
cfg=read("plan")
def score(group,item):
    raw=(base/item["file"]).read_bytes();assert sha(raw)==item["hash"];r=json.loads(gzip.decompress(raw))
    if not group.startswith("pilot"):assert r["lock"]==sha((base/"live-lock.json").read_bytes())
    method=r["method"];k=r["index"];o=r["origin"];frames=r["frames"];out=r["out"];marks=r["reference"]["marks"];final=r["final"];seconds=r["seconds"]
    assert r["seed"]==item["seed"]==r["reference"]["seed"] and method==item["method"] and k==item["index"]
    assert r["reference"]["inputs"]==r["audit"]["uia"]==r["reference"]["controls"]==r["afterStop"]==0
    assert not final.get("targets") and not final.get("scheduledHz")
    assert all(not q["actionable"] and not q["identityVerified"] and not q.get("region") and not q.get("uia") and not q.get("canRecheck") for q in [*r["readouts"],final])
    assert len(out)<=len(frames)<=seconds*r["hz"] and len(r["updates"])<=seconds*r["hz"]
    clock=[m["at"] for m in marks];assert all(b>a for a,b in zip(clock,clock[1:]))
    state=lambda stamp:marks[max(0,bisect.bisect_right(clock,stamp)-1)]
    def unavailable(m,i):return m["changed"] or i==0 and (m["hidden"] or k==6)
    for n,f in enumerate(frames,1):
        assert f["kind"]=="follow-colors" and f["ordinal"]==n and "jpeg" not in f and "memory" not in f["result"]
        assert f["acquired"] in r["updates"] and f["acquired"]>=o and f["sent"]>=f["ready"]>=f["acquired"] and f["arrival"]>=f["sent"]-.01
        if method=="auto":assert f["policy"]["rate"] in (15,30,60)
        else:assert "policy" not in f
    paths=[];errs=[];lat=[];wrong=cross=paused=recovered=0;phaseCounts={15:0,30:0,60:0};changes=load=0;prev=None;prior=None
    paint=dict(r.get("paints",[]));timeErrors=0;stamped=0;older=0;prevSerial=-1
    if not group.startswith("pilot"):assert len(paint)>=len(frames)
    for z in out:
        f=frames[z["n"]-1];assert z["targets"]==f["result"]["targets"] and z["at"]==f["acquired"]
        a=z["at"]-o;ready=f["ready"]-o;end=z["sent"]-o;assert 0<=end-a<120.1 and end>=ready
        before=state(a);byTime=state(ready);serial=paint.get(z["at"]);m=byTime
        if serial is not None:
            assert 0<=serial<=len(marks) and serial>=prevSerial
            m=marks[max(0,serial-1)];assert not serial or m["serial"]==serial
            stamped+=1;older+=int(m!=byTime);prevSerial=serial
        after=state(end);info=f.get("policy",dict(rate=r["hz"],reason="fixed"))
        q=info["rate"];phaseCounts[q]+=1;load+=int(info["reason"]=="load");changes+=int(prior!=None and prior!=q);prior=q
        boxes=[];lat.append(round(end-a,4))
        for ix,(t,ref) in enumerate(zip(z["targets"],[(m["x"],m["y"]),(m["bx"],m["by"])],strict=True)):
            box=t["region"];err=None;late=False;assert ix+1==t["slot"]
            if box:
                err=round(math.dist(((box[0]+box[2])*.24,(box[1]+box[3])*.144),ref),4);errs.append(err)
                x,y=(byTime["x"],byTime["y"]) if ix==0 else (byTime["bx"],byTime["by"])
                timeErrors+=int(math.dist(((box[0]+box[2])*.24,(box[1]+box[3])*.144),(x,y))>cfg["maxError"])
                wrong+=int(err>cfg["maxError"] or unavailable(m,ix));late=not unavailable(m,ix) and unavailable(after,ix);cross+=int(late)
                if t["state"]=="candidate" and (prev is None or prev[ix][1]!="candidate"):recovered+=1
            else:paused+=1
            boxes.append([t["slot"],t["state"],box,err,late])
        prev=boxes;paths.append(dict(serial=serial,paint=round(m["at"],3),a=round(a,4),end=round(end,4),hz=q,why=info["reason"],effective=m["moving"],targets=boxes,hidden=m["hidden"],delay=m["delay"]))
    if method=="auto" and k!=7:
        assert final["paceCounts"]=={str(q):v for q,v in phaseCounts.items()} and final["paceSwitches"]==changes and final["loadLimited"]==load
    wakes=[];moves=[];missed=0;missedMotion=0;reveals=[];sudden=[];lead=marks[0]["x"];lost=False
    # Count a burst only if there was a real rest just before it. Do not count the first
    # threshold crossing twice or silently drop events missed before the next stop.
    stamps=[p["a"] for p in paths]
    def next_hit(t,deadline):
        for p in paths[bisect.bisect_left(stamps,t):]:
            if p["a"]>=deadline:break
            b=p["targets"][0]
            if p["paint"]>=t and b[2] and b[3]<=cfg["maxError"] and not p["hidden"]:return round(p["end"]-t,4)
    for i,m in enumerate(marks[1:],1):
        if m["at"]>1000*seconds:break
        last=marks[i-1];t=m["at"]
        if last["hidden"] and not m["hidden"]:reveals.append(next_hit(t,t+1300))
        if not m["moving"] or m["hidden"] or m["changed"]:lead=m["x"];continue
        if not last["moving"] and not last["hidden"] and t>300:
            stop=next((x["at"] for x in marks[i+1:] if not x["moving"] or x["hidden"]),t+1000)
            if stop-t>=150:
                delay=next_hit(t,stop);sudden.append([round(t,3),delay])
                if delay is None:missed+=1
                else:wakes.append(delay)
            lead=m["x"];continue
        if abs(m["x"]-lead)<12:continue
        lead=m["x"];deadline=min(t+200,seconds*1000)
        if deadline-t<100 or any(z["hidden"] for z in marks[i:bisect.bisect_left(clock,t+100)]):continue
        hit=next_hit(t,deadline)
        if hit is None:missedMotion+=1
        else:moves.append(hit)
    outcome=r["last"]["reason"];duration=round(r["last"]["at"]-o,4);first=round(out[0]["sent"]-r["request"],4) if out else None
    if k in (5,6,7,8):
        passed=outcome in {5:("scene",),6:("missing",),7:("cancelled",),8:("gap","stale")}[k] and wrong==0
        if k==6:passed=passed and not out
        if k==7:passed=passed and len(out)==4 and final["status"]=="inactive"
    else:
        passed=bool(paths and outcome=="end" and paths[-1]["a"]>=seconds*1000-240 and not wrong and all(t[2] for t in paths[-1]["targets"]) and not missed and all(q!=None for q in reveals))
        if k==4 and method=="auto":passed=passed and load>0
    lo=0;windows=[]
    for lo in range(0,seconds,6):
        section=[p for p in paths if lo*1000<=p["a"]<(lo+6)*1000]
        windows.append([lo,len(section),sum(p["hz"]==60 for p in section),pct([p["end"]-p["a"] for p in section])])
    if not group.startswith("pilot"):assert stamped==len(paths)
    return dict(group=group,stamped=stamped,older=older,timeErrors=timeErrors,method=method,seed=r["seed"],index=k,seconds=seconds,starts=len(r["updates"]),received=len(frames),feedback=len(out),
        publishedHz=round(len(out)/seconds,4),rateCounts=phaseCounts,switches=changes,load=load,latency=pct(lat),lat=lat,wrong=wrong,late=cross,visible=len(errs),
        accuracy=pct(errs),paused=paused,recovered=recovered,first=first,reason=outcome,elapsed=duration,passed=passed,
        cpu=r["audit"]["panelCpu"],memory=r["memory"],wake=wakes,events=sudden,missed=missed,moves=moves,missedMotion=missedMotion,reveals=reveals,segments=windows,
        ordinary=sum(o<=a<=r["last"]["at"] for a in r["observed"]),path=paths)
def total(rows):
    sums={k:sum(r[k] for r in rows) for k in ["stamped","older","timeErrors","feedback","starts","received","wrong","late","visible","paused","switches","load","recovered","missed","missedMotion"]}
    sums.update(n=len(rows),passed=sum(r["passed"] for r in rows),hz=sums["feedback"]/sum(r["seconds"] for r in rows),
        first=pct([r["first"] for r in rows if r["first"]!=None]),cpu=pct([r["cpu"] for r in rows]),
        rates=[sum(r["rateCounts"][q] for r in rows) for q in (15,30,60)])
    for key in ("moves","lat","wake","reveals"):
        vals=[q for r in rows for q in r[key] if q!=None];sums[key]=pct(vals);sums[key+"N"]=len(vals)
    return sums
if __name__=="__main__":
    sets=sys.argv[1:] or ["first","second","guard","long"]
    rows={}
    for g in sets:
        rows[g]=[score(g,item) for item in read(g+"-capture")]
        print(g,[(r["index"],r["method"],r["feedback"],r["wrong"],r["reason"],r["passed"],r["missed"],r["missedMotion"]) for r in rows[g]])
    if not sys.argv[1:]:
        main=rows["first"]+rows["second"];assert len(main)==24 and len(rows["guard"])==6 and len(rows["long"])==1
        stats={k:total([r for r in main if r["method"]==k]) for k in cfg["methods"]}
        mix={k:total([r for r in main if r["method"]==k and r["index"]<3]) for k in cfg["methods"]}
        saving=1-mix["auto"]["starts"]/mix["fixed60"]["starts"]
        info=stats["auto"];gate=dict(first=info["first"][2]<cfg["firstMs"],moves=info["moves"][1]<=cfg["p95Move"] and not info["missedMotion"],
            wake=info["wake"][1]<=cfg["p95Wake"] and not info["missed"],saving=saving>=cfg["saveFraction"],correct=info["passed"]==info["n"])
        summary=dict(all=stats,intermittent=mix,saving=saving,gate=gate)
        save("results",dict(summary=summary,groups=rows));save("summary",summary);print(info,saving,gate)
