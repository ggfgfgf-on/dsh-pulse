"""Compare code retrieval on the same observed opportunities, not the number of frames."""
import gzip
import hashlib
import json
import re
import sys
from collections import Counter,defaultdict
from pathlib import Path
import numpy as np

root=Path(__file__).resolve().parent
arms=["fixed","liquid","V","VT","VA","VAT","T","AT"]
conditions=["aligned","audioShift","bothShift","absent"]
spans=[16,32,48,64,80,96,128]
comparisons=[("V","VAT"),("V","VT"),("V","VA"),("VT","VAT"),("VA","VAT"),
             ("fixed","liquid"),("fixed","VAT"),("liquid","VAT"),("liquid","T"),("liquid","AT"),("T","AT")]

def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def read(p):return json.loads(p.read_text(encoding="utf8"))

def quant(v):
    a=sorted(v)
    return dict(n=len(a),p50=round(float(np.percentile(a,50)),3) if a else None,p95=round(float(np.percentile(a,95)),3) if a else None)

def summarize(rows,keys,contrast,ci=True):
    out={"n":len(rows),"policies":{},"contrasts":{}}
    clusters=defaultdict(lambda:defaultdict(lambda:np.zeros(len(keys)+1)))
    for row in rows:
        clusters[row["stratum"]][row["id"]]+=np.array([int(row[k][0]=="hit") for k in keys]+[1])
    rng=np.random.default_rng(512047);samples=np.zeros((5000,len(keys)+1))
    if ci:
        for groups in clusters.values():
            a=np.array(list(groups.values()))
            samples+=a[rng.integers(len(a),size=(5000,len(a)))].sum(axis=1)
    for k in keys:
        counts=Counter(row[k][0] for row in rows)
        out["policies"][k]={**{f:counts[f] for f in ("hit","missed","expired","wrong")},
                             "pct":round(100*counts["hit"]/len(rows),3),
                             "latency":quant([row[k][1] for row in rows if row[k][0]=="hit"])}
    for old,new in contrast:
        flags=Counter((r[old][0]=="hit",r[new][0]=="hit") for r in rows)
        pair=dict(onlyNew=flags[False,True],onlyOld=flags[True,False],both=flags[True,True],neither=flags[False,False],
                  deltaPP=round(100*(flags[False,True]-flags[True,False])/len(rows),3))
        if ci:
            deltas=100*(samples[:,keys.index(new)]-samples[:,keys.index(old)])/samples[:,-1]
            pair["ci95"]=np.percentile(deltas,[2.5,97.5]).round(3).tolist()
        out["contrasts"][new+"-"+old]=pair
    return out

def evaluate(frames,path,mark):
    start,end=mark["appeared"],mark["removed"]
    for step in path:
        if step["lost"]:continue
        f=frames[step["due"]]
        if not start<=f["issued"]<end:continue
        px=f["px"][mark["slot"]]
        v=next((i for i,n in enumerate((82,119,159,201),1) if abs(n-px)<10),0)
        if not v:continue
        if v!=mark["code"]:return ("wrong",None)
        if f["ready"]>=end:return ("expired",None)
        return ("hit",f["ready"]-start)
    return ("missed",None)

def live(name):
    datafile=root/(name+".json.gz")
    evidence=json.loads(gzip.decompress(datafile.read_bytes()));meta=evidence["meta"]
    audit=read(root/(name+"-audit.json"))
    assert audit["signature"]["data"]==sha(datafile) and audit["signature"]["audit"]==sha(root/"audit.mjs")
    for key,digest in meta["locked"].items():
        path=(root/key).resolve();assert path.is_relative_to(root.parents[1]) and sha(path)==digest,key
    logs=evidence["logs"];pilot=meta["mode"]=="pilot"
    assert len(logs)==(16 if pilot else 128)
    distribution=Counter((r["view"],r["hint"],r["condition"]) for r in logs)
    assert len(distribution)==16 and set(distribution.values())=={len(logs)//16}
    events=[];sim=[];controls=Counter();starts=[];lead=defaultdict(list)
    for r,ideal in zip(logs,audit["simulated"],strict=True):
        view=r["view"];scenario=conditions[r["condition"]];frames=r["frames"]
        assert len(frames)==61 and len(r["truth"]["marks"])==16
        for key in arms:
            assert len(r["paths"][key])==13
            assert r["paths"][key][-1]["due"]==60
        text=[c for c in r["cues"] if c["kind"]=="text"]
        audio=[c for c in r["cues"] if c["kind"]=="sound"]
        for i in range(2):
            marks=r["truth"]["marks"][8*i:8*i+8]
            assert sorted(m["slot"] for m in marks)==list(range(8))
            assert sorted(m["span"] for m in marks if m["code"]!=5)==spans
            if text:
                assert len(text)==2 and len(audio)==16
                for cue,kind in [(text[i],"text"),(audio[i*8],"audio")]:
                    lead[scenario+"-"+kind].append(float(np.median([m["appeared"] for m in marks]))-cue["ready"])
            for m in marks:
                assert 1<=m["code"]<=5 and m["appeared"]<=m["removed"] and m["off"]-m["on"]==m["span"]
                row=dict(id=r["id"],stratum=(view,r["hint"],scenario),scene=scenario,view=view,hint=r["hint"],
                         span=m["span"],duration=m["removed"]-m["appeared"])
                clean=row.copy()
                for key in arms:
                    row[key]=evaluate(frames,r["paths"][key],m)
                    clean[key]=evaluate(frames,[{"lost":False,"due":k} for k in ideal[key]],m)
                    if m["code"]==5:controls[key]+=int(row[key][0]!="missed")
                if m["code"]!=5:events.append(row);sim.append(clean)
    assert len(events)==len(logs)*14
    summary=lambda values:summarize(values,arms,comparisons,not pilot)
    short=[e for e in events if e["span"]<80]
    result=dict(input=sha(datafile),script=sha(Path(__file__)),mode=meta["mode"],rounds=len(logs),
                elapsedMs=meta["ms"],cpuMs=meta["cpuMs"],peakKiB=meta["peakKiB"],
                nativePeak=logs[-1]["truth"]["peak"],nativeCpuMs=logs[-1]["truth"]["cpu"],
                metrics=audit["metrics"],controls=len(logs)*2,falsePositive=dict(controls),
                captureMs=quant([f["ready"]-f["issued"] for r in logs for f in r["frames"]]),
                sideLeadMs={k:quant(v) for k,v in lead.items()},
                total=summary(events),short=summary(short),long=summary([e for e in events if e["span"]>=80]),
                neutral=summary([e for e in sim if e["span"]<80]),
                byCue={s:summary([e for e in short if e["scene"]==s]) for s in conditions},
                byView={str(v):summary([e for e in short if e["view"]==v]) for v in (0,1)},
                byVisual={str(v):summary([e for e in short if e["hint"]==v]) for v in (0,2)},
                bySpan={str(v):summary([e for e in events if e["span"]==v]) for v in spans})
    return result

def archived():
    rootfile=root/"sync.json";data=read(rootfile)
    test=root.parents[1]/"pulse-sync/data/test.json.gz"
    assert sha(test)==read(test.parent/"splits.json")["test"]["sha"]
    batches={r["group"]:r for r in json.loads(gzip.decompress(test.read_bytes()))}
    assert len(batches)==25 and not data["skipped"] and len(data["paths"])==100
    from base64 import b64decode
    keys=arms+["stream"]
    observations=[]
    for path in data["paths"]:
        group,k=path["group"],path["lane"];batch=batches[group];r=batch["rows"][k]
        obs=dict(id=group,stratum=0,mode=r["mode"])
        frames=batch["frames"];end=r.get("E",1024.)
        for arm in keys:
            route=path["outputs"][arm];reads=route["reads"];delay=None
            assert len(reads)==13 and reads[0]["tick"]==0 and reads[-1]["tick"]==63
            prev=-1
            for step in reads:
                interval=step["tick"]-prev
                if prev!=-1:assert 2<=interval<=8
                prev=step["tick"];at=prev*16
                index=max((i for i,x in enumerate(frames) if x[1]<=at),default=-1)
                assert index==step["frame"]
                if index<0:continue
                captured,ready,pixels=frames[index]
                if delay is None and captured>=r["B"] and at<end and b64decode(pixels)[17*k+16]==1:
                    delay=at-r["B"]
            assert delay==route["first"]
            obs[arm]=("hit",delay) if delay is not None else ("missed",None)
        observations.append(obs)
    assert len({(p["group"],p["lane"]) for p in data["paths"]})==100
    group=lambda s:summarize(s,keys,comparisons+[("VAT","stream")])
    return dict(script=sha(Path(__file__)),input=sha(rootfile),total=group(observations),
                byMode={str(k):group([o for o in observations if o["mode"]==k]) for k in range(3)})

if __name__=="__main__":
    for name in sys.argv[1:]:
        assert re.fullmatch("[a-z]+[0-9]*",name)
        summary=archived() if name=="sync" else live(name)
        out=root/(name+"-score.json")
        if out.exists():assert read(out)==summary
        else:
            with out.open("x") as fp:json.dump(summary,fp,indent=2)
        print(name,{k:v["hit"] for k,v in summary.get("short",summary["total"])["policies"].items()})
