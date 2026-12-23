"""Reconcile every real return with the drawing ledger, independent geometry, and current frame."""
import sys,gzip,json,hashlib,math,collections
from pathlib import Path
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from score import read,save,sha,pct,cfg
old=read("capture-version");revised=read("guard-version")
for name,version in [("live-lock",old),("guard-lock",revised)]:
    assert set(read(name))==set(version)
    for k,h in read(name).items():assert sha(("\n".join(version[k])+"\n").encode())==h,(name,k)
assert [k for k,v in old.items() if revised[k]!=v]==["../../dsh-pulse/test/ViewTrial.cs"]
assert sha((base.parent/"visual-tracks/release.json").read_bytes())==cfg["source"]
logs={};evidence=[]
for group,num in [("main",21),("check",12),("guard",4)]:
    entries=read(group+"-capture");runs=read(group+"-scores");report=read("summary")[group]
    assert len(entries)==num==len({(m["index"],m["size"]) for m in entries})==len(runs)
    assert read(group+"-training")==read("main-training")
    counts=collections.Counter();durations=[];reacquired=[];delays=[];paintTimes=[]
    for entry,w in zip(entries,runs,strict=True):
        raw=(base/entry["file"]).read_bytes();assert sha(raw)==entry["hash"]
        r=json.loads(gzip.decompress(raw));index=entry["index"];origin=r["origin"]
        lock="guard-lock" if group=="guard" and index!=7 else "live-lock"
        assert r["lock"]==sha((base/(lock+".json")).read_bytes()) and r["seed"]==w["seed"]==entry["seed"] and index==r["index"]==w["index"]
        assert not any((r["audit"]["uia"],r["reference"]["controls"],r["reference"]["inputs"],r["afterStop"]))
        assert all(set(x)=={"kind","ordinal","acquired","ready","sent","width","height","state","box","jpeg","arrival"} and x["state"]=="visual" and x["box"] is None for x in r["frames"])
        assert r["out"][0]["region"] is None and len(r["out"])==len(w["rows"])
        frames={m["ordinal"]:m for m in r["frames"]};serials=dict(r["paints"]);ledger=r["reference"]["marks"]
        panel={p["acquired"]:p for p in r["receipts"] if p["status"]=="accepted"};draw={p["acquired"]:p for p in r["rendered"]}
        assert len(frames)==len(r["frames"]) and len(panel)==len(r["receipts"])==len(r["out"])
        assert all(t["serial"]==i and (i==0 or t["at"]>ledger[i-1]["at"]) for i,t in enumerate(ledger))
        previous=None;last=0;count=collections.Counter();valid=[];blanks=[]
        for v,f in zip(r["out"],w["rows"],strict=True):
            n=v["n"];stamp=v["at"];event=frames[n];seq=serials[stamp];paint=ledger[seq];items=paint["actors"];box=v["region"];reply=f["pred"][-1]
            assert n==f["n"] and last<stamp==event["acquired"] and seq==f["serial"]>=0 and box==reply[1]
            assert 0<=paint["at"]<=v["sent"]-origin+2 and stamp<=event["ready"]<=event["sent"]<=event["arrival"]+.15 and event["arrival"]<=v["sent"]
            assert panel[stamp]["at"]>=v["sent"]-.1 and 0<=v["sent"]-stamp<120 and v["sent"]<=r["last"]["at"]+.1
            assert bool(box)==(stamp in draw);delays.append(round(v["sent"]-stamp,4));last=stamp
            if box:
                assert draw[stamp]["count"]==1 and draw[stamp]["at"]>=panel[stamp]["at"]
                paintTimes.append(round(draw[stamp]["at"]-stamp,4))
                assert previous and (previous["region"] or previous["reason"]=="confirming") and stamp-previous["at"]>=12
                assert v["view"] in (1,2) and v["status"]=="candidate"
                if not previous["region"]:count["starts"]+=1
            else:assert v["view"] is None and v["status"]=="searching"
            if not items:
                assert not box;count["empty"]+=1;outcome="blank";blanks.append(paint["at"])
            elif len(items)>1:
                assert not box and v["reason"]=="ambiguous";count["competition"]+=1;outcome="ambiguous"
            elif not items[0]["original"]:
                count["replaced"]+=1;outcome="impostor" if box else "withheld"
                if index==5:assert not box
            else:
                a=items[0];count["eligible"]+=1;outcome="missing"
                if box:
                    assert v["view"]==1+a["pose"]
                    theta=abs(a["angle"])*math.pi/180;radius=40*a["ratio"]*(math.sin(theta)+math.cos(theta))
                    truth=(a["x"]-radius,a["y"]-radius,a["x"]+radius,a["y"]+radius)
                    observed=[x*size/1000 for x,size in zip(box,(640,384,640,384))]
                    overlap=math.prod(max(0,min(truth[d+2],observed[d+2])-max(truth[d],observed[d])) for d in [0,1])
                    actual=math.prod(observed[d+2]-observed[d] for d in [0,1]);d2=sum((observed[d]+observed[d+2]-truth[d]-truth[d+2])**2/4 for d in [0,1])
                    outcome="correct" if 3*overlap>=actual+4*radius*radius and d2<=(20*a["ratio"])**2 else "offset"
                if index==3 and blanks:valid.append((paint["at"],v["sent"]-origin,bool(box)))
            assert outcome==reply[0];count[outcome]+=1;previous=v
        if index==3:
            first=next(m for m in valid if m[2]);elapsed=round(first[1]-valid[0][0],4);assert elapsed==w["recovery"]
            assert len(blanks)>=15 and valid[0][0]-blanks[0]>1300 and not valid[0][2]
            first_blank=next(m for m in ledger if not m["actors"]);returning=next(m for m in ledger if m["actors"] and m["at"]>first_blank["at"])
            durations.append(round(returning["at"]-first_blank["at"],4));reacquired.append(elapsed)
            evidence.append(dict(seed=r["seed"],gap=durations[-1],relative=elapsed,fromPaint=round(first[1]-returning["at"],4)))
        if index in (8,9):assert r["final"]["status"]=="inactive" and r["last"]["reason"]==("cancelled" if index==8 else "ruleChanged")
        for k in ("correct","offset","missing","eligible","competition","replaced","empty","impostor"):assert count[k]==w["counts"][-1][k],(group,index,k,count[k],w["counts"][-1][k])
        counts.update(count);counts.update(windows=1,frames=len(frames),sent=len(r["out"]),received=len(panel),drawn=len(draw),readouts=len(r["readouts"]))
    for k in ("sent","received","drawn","windows","frames"):assert counts[k]==report[k]
    assert pct(delays)==report["latency"] and pct(paintTimes)==report["render"] and pct(reacquired)==report["recovery"]
    logs[group]=dict(counts=counts,gap=pct(durations),returnMs=pct(reacquired))
assert all(read("host").values()) and read("paired")["passed"]
save("verification",dict(groups=logs,returns=evidence));print(logs);print(evidence)
