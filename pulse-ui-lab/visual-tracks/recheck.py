"""Independent audit: pair by source time + paint id, code each slot, and check no stale/repeated region was synthesized."""
import sys,math,collections,gzip,json,hashlib
from pathlib import Path
import numpy as np
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from score import read,save,pct
cfg=read("plan");runs=read("results");report=read("summary");early=read("first-policies")
def sha(blob):return hashlib.sha256(blob).hexdigest()
for stem,version in [("live-lock","capture-version"),("check-lock","final-version")]:
    files=read(stem);saved=read(version);assert files.keys()==saved.keys()
    for name,want in files.items():
        assert sha(("\n".join(saved[name])+"\n").encode())==want,name
        if stem=="check-lock":assert sha((base/name).read_bytes())==want,name
assert cfg["source"]==sha((base.parent/"identity-memory/release.json").read_bytes())
assert len({v["file"] for v in early})==21
counts={};windows=[];delays=[];allNative=[];allPaint=[];core=[];lost=[]
for group,roster in [("main",early),("final",runs),("check",runs),("guard",runs)]:
    listed=read(group+"-capture");assert len(listed)==len({q["file"] for q in listed})=={"main":21,"final":21,"check":9,"guard":6}[group]
    tally=collections.Counter();lock="live-lock" if group=="main" else "check-lock"
    for q in listed:
        data=(base/q["file"]).read_bytes();assert sha(data)==q["hash"];r=json.loads(gzip.decompress(data));assert r["lock"]==sha((base/(lock+".json")).read_bytes())
        p=r["reference"];index=r["index"];n=r["count"];w,h=p["width"],p["height"];side=p["side"];marks=p["marks"];paints=dict(r["paints"]);frames={e["ordinal"]:e for e in r["frames"]}
        assert q["seed"]==r["seed"]=={"main":39100,"final":39400,"check":39200,"guard":39300}[group]+q["size"]
        assert [w,h]==cfg["sizes"][q["size"]] and p["style"]==q["index"]==index and not any((p["controls"],p["inputs"],r["audit"]["uia"],r["afterStop"]))
        assert len(frames)==len(r["frames"])<=120 and len(r["out"])<=len(frames) and not r["final"].get("targets")
        for x in [*r["readouts"],r["final"]]:
            assert not any(x.get(k) for k in ("identityVerified","actionable","canRecheck","uia","region"))
            assert all(s not in json.dumps(x) for s in ("shade","jpeg","blobs","serial","instance","birth","nonce","pid"))
            if x.get("targets"):assert x["ageMs"]<=120 and x["mode"]=="tracks"
        measure=next(e for e in roster if e["group"]==group and e["index"]==index and e["seed"]==r["seed"])
        panel={e["acquired"]:e for e in r.get("receipts",[])};painted={e["acquired"]:e for e in r.get("rendered",[])}
        entries={e["n"]:e for e in measure["rows"]};c=collections.Counter();previous=0;slots=collections.defaultdict(list)
        for o in r["out"]:
            t=frames[o["n"]];stamp=o["at"];serial=paints[stamp];sid=o["n"];assert stamp==t["acquired"]>previous and stamp in r["updates"];previous=stamp
            assert 0<=o["sent"]-stamp<120 and o["sent"]<=r["last"]["at"]
            if group=="final":
                delays.append(o["sent"]-stamp);core.append(o["sent"]-t["arrival"])
                if stamp in panel and panel[stamp]["status"]=="accepted":allNative.append(panel[stamp]["at"]-stamp)
                if stamp in painted:allPaint.append(painted[stamp]["at"]-stamp)
            if serial<0:c["bad"]+=1;continue
            current=marks[serial];assert current["serial"]==serial;actors=current["actors"];visible=[a for a in actors if a["visible"]]
            assert 0<=current["at"]<=o["sent"]-r["origin"]+2 and len(o["targets"])==n
            if group=="main":assert entries[sid]["targets"][2]==o["targets"]
            else:assert entries[sid]["serial"]==serial and len(entries[sid]["tracks"])==3
            taken=set()
            for k,item in enumerate(o["targets"]):
                person=actors[k];assert person["initial"]==item["slot"]==k+1;box=item["region"]
                if box:
                    assert any(b["box"]==box for b in t["blobs"]) and tuple(box) not in taken;taken.add(tuple(box))
                merged=any(other!=person and max(abs(other["x"]-person["x"]),abs(other["y"]-person["y"]))<side for other in visible)
                if person["replaced"]:kind="replaced"
                elif not person["visible"]:kind="absent"
                elif merged:kind="merge"
                else:kind="eligible"
                c[kind]+=1;slots[k].append((sid,kind,item["state"],item["segment"],stamp))
                if box is None:result="withheld" if kind=="eligible" else "silent"
                elif kind!="eligible":result={"merge":"duringMerge","replaced":"inherited","absent":"phantom"}[kind]
                else:
                    cx=(box[0]+box[2])*w/2000;cy=(box[1]+box[3])*h/2000
                    hits=[a for a in visible if (a["x"]-cx)**2+(a["y"]-cy)**2<=(.4*side)**2]
                    result="offset" if len(hits)!=1 else "correct" if hits[0]==person else "wrong"
                c[result]+=1
                if group!="main":assert entries[sid]["tracks"][2][k]==[item["state"],box,result]
                if group=="main" and result=="duringMerge":lost.append([r["seed"],index,sid,k+1,serial])
        if group!="main":
            assert all(val==measure["stats"][2].get(code,0) for code,val in c.items() if code!="bad")
            for vec in slots.values():
                for i,(_,kind,state,seg,at) in enumerate(vec):
                    if i and vec[i-1][3]!=seg:
                        assert state=="candidate" and vec[i-1][2]=="confirming" and seg==vec[i-1][3]+1
        c.update(windows=1,inputs=len(frames),sent=len(r["out"]),accepted=sum(v["status"]=="accepted" for v in panel.values()),rendered=len(painted),
                 overwritten=sum(v["status"]=="superseded" for v in panel.values()),noAck=len(r["out"])-len(panel),readouts=len(r["readouts"]))
        windows.append(dict(group=group,index=index,seed=r["seed"],counts=dict(c)));tally.update(c)
    counts[group]=dict(tally)
for field,count in report["totals"][2].items():
    if field!="switches":assert counts["final"].get(field,0)==count,field
assert counts["final"].get("duringMerge",0)==counts["final"].get("phantom",0)==0
assert len(lost)==3 and all(x[1]==1 for x in lost)
assert sum(r["feedback"] for r in runs if r["group"]=="final")==len(delays)
out=dict(groups=counts,windows=windows,earlyCases=lost,send=pct(delays),host=pct(core),native=pct(allNative),render=pct(allPaint))
save("verification",out);print(counts);print("sent, host, accepted, painted",out["send"],out["host"],out["native"],out["render"])
