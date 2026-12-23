from pathlib import Path
import sys,copy,collections,hashlib,itertools,json,math,statistics
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from project import load,save,stats,pins,config
sound=config["sound"];stop={"停","暂停","停止"}
def validate(row,original):
    raw=row["label"] in stop;assert raw==row["raw"] and len(row["digest"])==64 and row["ms"]>=0
    j=row["j"];k=row["k"];positive=sound["words"][j] in stop and k not in ("side","reflection","same","dualMono")
    assert row["expected"]==positive and 0<=row["vi"]<=1
    if original:
        front=row["front"];assert not front["speakerVerified"] and not front["command"] and front["scope"]=="clip"
        assert front["spacingMm"]==100 and front["halfAngle"]==20 and row["asrMs"]>0
        f=front["frontBlocks"];s=front["sideBlocks"];d=front["duplicatedBlocks"];a=front["activeBlocks"];run=front["longestFrontMs"]
        assert all(type(j)==int and j>=0 for j in [f,s,d,a,run]) and f+s+front["unclearBlocks"]+d==a and run<=16*f and a*256<=row["samples"]
        if row["quality"]!="usable" or a<4:verdict="insufficient"
        elif d*2>=a:verdict="duplicated"
        elif min(f,s)>=2:verdict="mixed"
        elif s>=max(4,a*.55):verdict="off-axis"
        elif run>=48 and not s+d and f>=max(4,a*.65):verdict="front"
        else:verdict="uncertain"
        assert front["status"]==verdict and row["kept"]==(raw and verdict=="front")
    else:
        assert row["kept"]==(row["heard"] in stop) and row["mode"] in ("plain","abstain","residual","unsupported")
        if row["mode"] in ("abstain","unsupported"):assert not row["heard"]
        if row["mode"]=="residual":assert abs(row["guess"]) in range(2,6) and row["front"]>=3 and row["side"]>=3
        else:assert row["guess"]==0
def case(rows):
    out=dict(n=len(rows),unique=len(set(t["digest"] for t in rows)),ms=stats([t["ms"] for t in rows]),states=dict(collections.Counter(t.get("mode",t.get("front",{}).get("status") if type(t["front"])==dict else "no") for t in rows)))
    for method in ("raw","kept"):
        counts=collections.Counter((t["expected"],t[method]) for t in rows)
        out[method]=dict(hit=counts[True,True],miss=counts[True,False],falseStop=counts[False,True],negative=counts[False,False])
    return out
def aggregate(rows):
    return {k:case([t for t in rows if k=="all" or t["k"]==k]) for k in [*dict.fromkeys(t["k"] for t in rows),"all"]}
def audio():
    result={};calls=0;reject=0;bad=0
    for source in ("audio","sep"):
        prior=[];subs={}
        for key in (["pilot","first","repeat"] if source=="audio" else ["first","repeat","extra"]):
            data=load(source+"-"+key);rows=data["results"];pins(data["sources"]);assert data["part"]==key
            rates=data["rates"];assert data["engine"]=="MS-2052-80-DESK"
            if source=="audio":types=list(sound["conditions"]);calls+=data["hostChecks"];reject+=data.get("sizeBlocked",0)
            else:types=["direct","room","aligned","move"] if key=="extra" else ["overlap"]
            assert sorted((t["rate"],t["j"],t["vi"],t["k"]) for t in rows)==sorted(itertools.product(rates,range(7),range(2),types))
            if key in ("first","repeat"):assert data["seed"]==sound["formal"][int(key=="repeat")]["seed"] and rates==sound["formal"][int(key=="repeat")]["rates"]
            for r in rows:validate(r,source=="audio")
            if source=="sep" and key!="extra":
                old=[t for t in load("audio-"+key)["results"] if t["k"]=="overlap"]
                for t,r in zip(old,rows,strict=True):assert all(t[k]==r[k] for k in ("j","vi","digest","rate","label","expected","raw"))
            for name in types:
                original=next(t for t in rows if t["k"]==name)
                for mode in ["kept","raw","expected"]:
                    t=copy.deepcopy(original);t[mode]=not t[mode]
                    try:validate(t,source=="audio")
                    except AssertionError:bad+=1;continue
                    raise AssertionError((source,key,name,mode))
            subs[key]=aggregate(rows)
            if key not in ("pilot","extra"):prior+=rows
        subs["both"]=aggregate(prior);result[source]=subs
    assert len(prior)==112 and bad==72 and calls==36
    result.update(hostChecks=calls,overLimit=reject,mutations=bad)
    old=[r for i in (0,1) for r in load("../unreceipted/contrast-"+str(i))["results"] if r["variant"]=="competing"]
    assert len(old)==112 and all(r["expected"]==(r["word"] in stop) for r in old)
    result["historical"]=dict(n=len(old),negatives=sum(not r["expected"] for r in old),falseStops=sum(not r["expected"] and r["outputs"]["wide"]["stop"] for r in old),silentErrors=sum(r["word"] is None and r["outputs"]["wide"]["stop"] for r in old))
    pipe=load("pipe");assert len(pipe)==12 and {(r["route"],r["filtered"]) for r in pipe}==set(itertools.product("ABCDEF",[False,True]))
    for r in pipe:
        assert r["calls"]==int(r["route"]!="F" and (not r["filtered"] or r["route"]=="A")) and bool(r.get("gap"))==(r["route"]=="F")
    result["pipe"]=dict(trials=len(pipe),filtered=sum(r["calls"] for r in pipe if r["filtered"]),original=sum(r["calls"] for r in pipe if not r["filtered"]))
    return result
if __name__=="__main__":
    r=audio();save("audio-audit",r);print(r["historical"],r["audio"]["both"]["all"],r["sep"]["extra"]["all"])
