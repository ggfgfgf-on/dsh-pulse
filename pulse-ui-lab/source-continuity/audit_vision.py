"""Compare exposure with the draw log, raw captured frame and independent state transitions."""
from pathlib import Path
from collections import Counter
import sys,copy,hashlib,json,math,subprocess,itertools
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from project import load,save,stats,readtrial,frame_truth,config,pins,reference,digest
def correct(frame,actors):
    if not frame["raw"]:return False
    where={v["slot"]:v for v in actors}
    for v in frame["state"]:
        x,y,r,b=v["region"];who=where[v["slot"]]
        if math.hypot(.32*(x+r)-who["x"],.192*(y+b)-who["y"])>=20:return False
    return True
def check(r,frames,grades,group):
    linked=group!="visual";key=r["mode"];seed=r["seed"];entry=r["index"];assert key==list(config["vision"]["trials"])[entry]
    assert not any((r["reference"]["inputs"],r["reference"]["controls"],r["uia"],r["afterStop"])) and not r["final"].get("targets")
    assert not r["final"].get("scene",{}).get("relations") and r["reference"]["seed"]==seed
    for view in [*r["readings"],r["final"]]:
        assert not view["actionable"] and not view["identityVerified"]
        if view.get("targets"):assert view["ageMs"]<=120 and (not linked or view["scene"]["records"]["current"]=="matched" or all(not t["region"] for t in view["targets"]))
    stream=r["ledgers"];assert stream and all(s["serial"]==i for i,s in enumerate(stream))
    assert len(grades)==len(frames) and 0<len(frames)<=len(r["frames"])<=48
    reports={t["ordinal"]:t for t in r["out"]};paint={v["acquired"]:v for v in r["rendered"]};receipt={v["acquired"]:v for v in r["receipts"]}
    assert len(reports)==len(r["out"]) and len(receipt)==len(r["receipts"]) and len(paint)==len(r["rendered"])
    if linked:assert len(r["records"])==len(frames)
    else:assert not r["records"]
    values=Counter();post=[];shown=[];end=r["last"]["reason"];point=None
    for f,q in zip(frames,grades,strict=True):
        i=f["n"];raw=r["frames"][i-1];acquired=raw["acquired"];truth=frame_truth(r,raw);original=all(a["original"] for a in truth["actors"]);partial=any(a["partial"] for a in truth["actors"])
        assert truth["serial"]==f["serial"] and original==f["original"]==q["original"] and partial==f["partial"]==q["partial"]
        assert q["n"]==raw["ordinal"]==i and abs(f["stamp"]-(acquired-r["origin"]))<.001 and q["raw"]==all(t["region"] is not None for t in f["state"])
        if linked:
            witness=r["records"][i-1];assert witness["ordinal"]==i and witness["reason"]==f["issue"]
            if f["revision"]!=None:
                ledger=stream[f["revision"]];assert f["ledger"]==ledger["rows"] and ledger["at"]<=f["stamp"] and ledger["serial"]==witness["serial"]
                if q["status"]=="matched":
                    assert f["issue"]=="published" and len(f["ledger"])==2 and f["read"]-f["stamp"]<120
                    for j,item in enumerate(f["ledger"]):assert item["instance"]==f"card{j+1}" and item["container"]=="canvas" and item["generation"]==1
        if i not in reports:
            assert q["status"] in ("changed","unavailable") and i==frames[-1]["n"] and not q["delivered"] and acquired not in paint
        else:
            out=reports[i];delay=out["sent"]-acquired;assert out["acquired"]==acquired and 0<=delay<120 and out["sent"]<=r["last"]["at"]+.25;post.append(delay)
            assert out.get("recordState","visual")==q["status"] and len(out["relations"])==q["relations"] and q["alert"]==out["temporal"]["snapshot"]["matched"]
            boxes=[v for v in out["targets"] if v["region"]];assert q["delivered"]==(len(boxes)==2)
            if linked and q["status"]!="matched":assert not boxes and not out["relations"] and not q["alert"]
            if boxes:assert boxes==[v for v in f["state"] if v["region"]]
            if acquired in paint:
                assert receipt[acquired]["status"]=="accepted" and paint[acquired]["count"]==len(boxes);shown.append(paint[acquired]["at"]-acquired)
                values["painted"]+=int(len(boxes)==2)
            if q["alert"]:assert receipt[acquired]["alert"] and out["temporal"]["snapshot"]["observedMs"]>=300
        if linked and q["delivered"]:assert original and not partial and correct({**f,"raw":q["raw"]},truth["actors"])
        if not original and point is None:point=round(f["stamp"],2)
        values[q["status"]]+=1;values["count"]+=1;values["pure"]+=q["raw"];values["both"]+=q["delivered"];values["mismatch"]+=int(not original and q["raw"]);values["wrong"]+=int(not original and q["delivered"])
        values["alarms"]+=q["alert"];values["pureAlarms"]+=q["pure"];values["partials"]+=int(partial)
    expected="replaced" if entry in (1,2,3,5) else "association" if entry in (8,10) else "end"
    assert end==(expected if linked else "end") and all(t["at"]<=r["last"]["at"]+130 for t in r["rendered"])
    if linked and entry in (1,2,3,5):assert values["changed"]==1 and values["wrong"]==0 and not values["alarms"]
    if linked and entry in (4,11):assert any(q["delivered"] for q in grades[-6:]) and any(not q["delivered"] for q in grades[10:-6])
    if entry==8:assert r["switchAt"]<=r["last"]["at"] and r["final"]["status"]=="inactive" and len(reports)==12
    return dict(seed=seed,scene=key,mode=group,exit=end,point=point,counts=dict(values),ms=stats(post),draw=stats(shown),age=round(r["last"]["at"]-r["origin"],3))
def combine(rows):
    c=Counter();end=Counter()
    for r in rows:c.update(r["counts"]);end[r["exit"]]+=1
    return dict(n=len(rows),counts=dict(c),exits=dict(end))
def vision():
    out={};rejected=0
    for group in ("pilot","formal","visual"):
        meta=load(group+"-capture");pins(meta["hashes"]);pred=load("pixels-"+group);checks=load("verdicts-"+group);rows=[]
        for a,p,v in zip(meta["pairs"],pred,checks,strict=True):
            raw=readtrial(a);assert a["seed"]==p["seed"]==v["seed"]==raw["seed"] and a["mode"]==p["mode"]==v["mode"]==raw["mode"]
            rows.append(check(raw,p["frames"],v["frames"],group))
            if group=="formal" and a["seed"]==config["vision"]["formal"][0]:
                for fault in range(5):
                    z=copy.deepcopy(raw);u=copy.deepcopy(v["frames"])
                    if fault==0:z["afterStop"]+=1
                    if fault==1:z["out"][1]["relations"]=[]
                    if fault==2:z["out"][0]["targets"][0]["region"]=[1,2,3,4]
                    if fault==3:z["out"][0]["sent"]+=150
                    if fault==4:u[1]["original"]=False
                    try:check(z,p["frames"],u,group)
                    except AssertionError:rejected+=1;continue
                    raise ValueError((a["mode"],fault))
        out[group]={**combine(rows),"rows":rows}
    data=out["formal"]["rows"];assert len(data)==48 and len(out["visual"]["rows"])==4 and len(out["pilot"]["rows"])==5
    assert {(r["scene"],r["seed"]) for r in data}==set(itertools.product(config["vision"]["trials"],config["vision"]["formal"]))
    out["scenes"]={k:combine([r for r in data if r["scene"]==k]) for k in config["vision"]["trials"]}
    old,_=reference();v=load("verdicts-legacy")[0]["frames"];assert len(v)==48 and len([e for e in old["out"] if e["temporal"]["snapshot"]["matched"]])==sum(t["pure"] for t in v)
    out["legacy"]=dict(frames=len(v),unmatched=sum(not t["original"] and t["raw"] for t in v),wrong=sum(not t["original"] and t["delivered"] for t in v),rawAlerts=sum(t["pure"] for t in v),linkedAlerts=sum(t["alert"] for t in v))
    assert out["legacy"]["unmatched"]==36 and not out["legacy"]["wrong"]
    out["rejected"]=rejected;assert rejected==60;return out
if __name__=="__main__":
    x=vision();save("vision-audit",x);print(x["formal"]["counts"],x["visual"]["counts"])
