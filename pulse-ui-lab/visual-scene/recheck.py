"""Audit real messages and raw geometry without invoking the visual matcher."""
import sys,collections,math,itertools,json,gzip,hashlib
from pathlib import Path
import numpy as np
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from score import read,save,cfg,pct,sha
for name,version in [("live-lock","capture-version"),("final-lock","final-version")]:
    source=read(version);locked=read(name);assert source.keys()==locked.keys()
    for path,expected in locked.items():
        assert sha(("\n".join(source[path])+"\n").encode())==expected,(path,name)
        if name=="final-lock":assert sha((base/path).read_bytes())==expected,path
assert cfg["source"]==sha((base.parent/"appearance-bank/release.json").read_bytes())
def truth(obj):
    rad=math.radians(obj["angle"]);half=40*obj["ratio"]*(abs(math.sin(rad))+abs(math.cos(rad)))
    return [1000*(obj["x"]-half)/640,1000*(obj["y"]-half)/384,1000*(obj["x"]+half)/640,1000*(obj["y"]+half)/384]
def geometry(x,y):
    def axis(j,minus,plus):
        d=(y[j]+y[j+2])-(x[j]+x[j+2]);return minus if d>70 else plus if d< -70 else "aligned"
    def inside(a,b):return all(a[i]>=b[i] and a[i+2]<=b[i+2] for i in (0,1))
    gaps=[max(0,max(x[i],y[i])-min(x[i+2],y[i+2])) for i in (0,1)]
    return dict(horizontal=axis(0,"left","right"),vertical=axis(1,"above","below"),near=sum(j*j for j in gaps)<=130**2,containment="inside" if inside(x,y) else "contains" if inside(y,x) else "none")
def overlap(a,b):
    area=lambda v:(v[2]-v[0])*(v[3]-v[1]);z=math.prod(max(0,min(a[i+2],b[i+2])-max(a[i],b[i])) for i in (0,1));return z/(area(a)+area(b)-z)
checks=[];events=[];groups={};faults=[];covers=[]
for name,length in [("main",21),("check",12),("guard",6),("final",21),("extra",7)]:
    idx=read(name+"-capture");data=read(name+"-results");totals=collections.Counter();timing=[];rt=[];fresh=name in ("final","extra")
    assert len(idx)==len(data)==length and len({(e["index"],e["size"]) for e in idx})==length
    assert read(name+"-training")==read("main-training")
    for m,run in zip(idx,data,strict=True):
        blob=(base/m["file"]).read_bytes();assert sha(blob)==m["hash"];r=json.loads(gzip.decompress(blob));kind=r["index"];origin=r["origin"]
        assert r["lock"]==sha((base/("final-lock.json" if fresh else "live-lock.json")).read_bytes())
        assert kind==run["index"] and r["seed"]==run["seed"] and run["group"]==name;defs=cfg["groups"][kind]
        labels=r["reference"];marks=labels["marks"];panels={v["acquired"]:v for v in r["receipts"]};painters={v["acquired"]:v for v in r["rendered"]};ids=dict(r["paints"])
        assert not any([r["audit"]["uia"],labels["inputs"],labels["controls"],r["afterStop"]]);assert len(panels)==len(r["receipts"]) and len(painters)==len(r["rendered"])
        assert all(q["serial"]==i and (i==0 or marks[i-1]["at"]<q["at"]) for i,q in enumerate(marks))
        assert all(set(f)=={"kind","ordinal","acquired","ready","sent","width","height","state","box","jpeg","arrival"} and f["box"] is None and f["state"]=="visual" for f in r["frames"])
        t=collections.Counter();prev=None;states=[];recoveries=[0]*len(defs);wasSeen=[False]*len(defs);awaiting=[False]*len(defs)
        for f,expected in zip(r["out"],run["rows"],strict=True):
            n=f["n"];stamp=f["at"];source=r["frames"][n-1];seq=ids[stamp];assert seq>=0 and expected["serial"]==seq and source["acquired"]==stamp
            assert source["ordinal"]==n and n==expected["n"] and 0<=f["sent"]-stamp<120 and f["sent"]<=r["last"]["at"]
            assert marks[seq]["at"]<=f["sent"]-origin+2 and not f.get("region")
            if stamp in painters:
                assert panels[stamp]["status"]=="accepted" and painters[stamp]["at"]>=panels[stamp]["at"]>=f["sent"]-.1
                assert painters[stamp]["count"]==sum(v["region"] is not None for v in f["targets"])
            q=marks[seq]["actors"];records={a["slot"]:a for a in q};available={};reported={};target=f["targets"];t["objectFrames"]+=len(target)
            for i,status in enumerate(target,1):
                entity=records.get(i);box=status["region"];assert i==status["slot"] and (box is not None)==(status["state"]=="candidate")
                if box:
                    assert not any(overlap(other,box)>=.45 for other in reported.values())
                    assert prev is not None and n==prev["n"]+1 and prev["targets"][i-1]["state"] in ("confirming","candidate")
                    reported[i]=box
                if kind==4 and i in (1,2):assert not box;continue
                if kind==3 and i==1 and 0 in records:assert not box;t["multi"]+=1;continue
                if not entity:assert not box;t["empty"]+=1;continue
                if entity["partial"]:
                    t["occluded"]+=1;t["hint"]+=int(status["state"]=="partial");t["occludedBox"]+=int(bool(box));continue
                if not entity["original"]:t["replacement"]+=1;t["inherited"]+=int(bool(box));continue
                available[i]=truth(entity);t["eligible"]+=1
                if box:
                    d=math.hypot(.32*(box[0]+box[2])-entity["x"],.192*(box[1]+box[3])-entity["y"])
                    if d<=20*entity["ratio"] and overlap(available[i],box)>=.5 and defs[i-1][status["view"]-1]==entity["pose"]:t["correct"]+=1
            if kind==4:
                if len(q)==2:t["contestedFrames"]+=1;t["thirdVisible"]+=int(3 in reported)
            if kind==11 and target[0]["state"]=="expired":t["otherDuringExpiry"]+=int(2 in reported)
            observed={(a["a"],a["b"]):a for a in f["relations"]};assert len(observed)==len(f["relations"]) and set(observed)==set(itertools.combinations(reported,2))
            for a,b in itertools.combinations(range(1,len(target)+1),2):
                result=observed.get((a,b));canonical=None
                if result:
                    assert result==dict(a=a,b=b,**geometry(reported[a],reported[b]));t["pairOutputs"]+=1
                    if result["containment"]!="none":t["containments"]+=1
                if a in available and b in available:
                    canonical=dict(a=a,b=b,**geometry(available[a],available[b]));t["pairOpportunities"]+=1
                    if result==canonical:t["relationCorrect"]+=1
                    elif not result:t["relationMissing"]+=1
                    else:
                        t["relationWrong"]+=1;faults.append(dict(group=name,seed=r["seed"],index=kind,n=n,actual=result,expected=canonical))
                elif result:assert kind==6;t["invalidIdentityPairs"]+=1
            for change in f["changes"]:
                i=change["slot"];assert i==1 and kind in (1,7) and change["to"]==cfg["ids"][records[i]["pose"]]
                assert change["from"]!=change["to"];t["changes"]+=1;events.append([name,kind,r["seed"],n,change["from"],change["to"]])
            if fresh:
                for i,x in enumerate(target):
                    if x["region"]:
                        if awaiting[i] and wasSeen[i] and not x.get("switchFrom"):recoveries[i]+=1
                        wasSeen[i]=True;awaiting[i]=False
                    elif wasSeen[i]:awaiting[i]=True
            prev=f;timing.append(round(f["sent"]-stamp,4))
        if fresh and r["final"].get("summary"):assert recoveries==[x["recoveries"] for x in r["final"]["summary"]],(kind,recoveries,r["final"]["summary"])
        assert not r["final"].get("targets") and not r["final"].get("scene",{}).get("relations")
        for answer in r["readouts"]:
            assert not answer["identityVerified"] and not answer["actionable"] and not answer.get("uia")
            if not answer.get("targets"):assert not answer.get("scene",{}).get("relations");continue
            assert answer["ageMs"]<=120 and answer["mode"]=="scene"
            source=r["out"][answer["frames"]-1];assert answer["scene"]["relations"]==source["relations"] and answer["scene"]["changes"]==source["changes"]
            for i,tg in enumerate(answer["targets"]):
                assert tg["region"]==source["targets"][i]["region"] and tg["appearance"]==(cfg["ids"][defs[i][tg["view"]-1]] if tg["view"] else None)
        assert not r["afterStop"] and len(run["rows"])==len(r["out"]) and not run["invalid"]
        assert t["changes"]==run["updates"] and t["correct"]==run["counts"][2]["correct"] and t["eligible"]==run["counts"][2]["eligible"]
        assert t["pairOpportunities"]==run["counts"][2]["relationOps"] and t["relationCorrect"]==run["counts"][2]["relationCorrect"]
        if kind in (9,10):assert len(r["out"])==6 and r["final"]["status"]=="inactive"
        t.update(windows=1,received=sum(p["status"]=="accepted" for p in panels.values()),rendered=len(painters),feedback=len(r["out"]),readouts=len(r["readouts"]))
        checks.append(dict(group=name,seed=r["seed"],index=kind,counts=dict(t)));totals.update(t)
    groups[name]=dict(counts=dict(totals),latency=pct(timing))
assert all(read("latest-host").values())
save("verification",dict(groups=groups,checks=checks,changes=events,faults=faults));print(groups);print("incorrect relation frames",len(faults),"appearance switches",len(events))
