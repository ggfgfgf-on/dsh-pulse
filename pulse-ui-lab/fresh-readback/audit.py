"""Rebuild the independent decision and Office counters from the frozen evidence."""
from pathlib import Path
from collections import Counter
from copy import deepcopy
import json,hashlib,sys,re,statistics,math,zipfile
root=Path(__file__).resolve().parent
def load(n):return json.loads((root/(n+".json")).read_bytes())
def sha(b):return hashlib.sha256(b).hexdigest()
def store(name,value):
    p=root/(name+".json")
    if p.exists():assert load(name)==value,name
    else:
        with p.open("x",encoding="utf8") as f:json.dump(value,f,ensure_ascii=False,indent=1,allow_nan=False)
import itertools,random
def verify_hashes(data):
    old=load("pre-feedback")
    for key,digest in data["hashes"].items():
        active=sha((root/key).read_bytes())
        if active!=digest:assert key in old and sha(("\n".join(old[key])+"\n").encode())==digest,key
def stats(values):
    a=sorted(values);return [round(statistics.median(a),3),round(a[math.ceil(.95*len(a))-1],3),round(max(a),3)]
def inspect_arm(t,arm):
    app=t["app"];k=t["case"];seed=t["seed"];idx=1+seed%5;col=5 if k=="counter" else 3
    first=[["Record","Item","Group","Note","Label","Count"]]+[[f"K{i}",f"B{seed}-{i}","Normal","Draft","Review","Q1"] for i in range(1,6)]
    end=deepcopy(first);expected="Q2" if k=="counter" else "Ready"
    if k!="unchanged":end[idx][1 if k=="substitute" else col]="replacement" if k=="substitute" else expected
    assert t["initial"]==first and t["final"]==end and t["actor"]==("none" if k=="unchanged" else "original" if k in ("saved","missing") else "other")
    mark=t["intent"];assert mark==dict(operation=f"job{seed}",before=first[idx][col],wanted=expected,epoch=seed%10+1,initialRevision=1,kind="increment" if k=="counter" else "set",target=dict(key=first[idx][0],instance=first[idx][1],role="row"))
    h=sha(json.dumps(end,sort_keys=True,ensure_ascii=True,separators=(",",":")).encode());ver=1+int(k!="unchanged");epoch=seed%10+1
    a=arm["reads"];msg=arm["result"]["text"];stale="过期" in msg;protected=arm["path"]!="reopen"
    assert arm["ms"]>0 and 0<sum(e["ms"] for e in a)<=arm["ms"]+.1 and re.fullmatch("[a-f0-9]{64}",arm["source"])
    assert "没有写入或重发" in msg and all(word not in msg for word in ["已生效","verify adopt","已采用","明确拒绝"]);assert all(v["ms"]>=0 for v in a)
    if protected:
        assert a[0]["source"]=="begin" and a[0]["protected"] and a[0]["response"]==dict(opened=True)
        assert a[-1]["source"]=="end" and a[-1]["visits"]==sum(t["source"]=="app" for t in a)
        assert a[-1]["response"]==dict(unchanged=True,owner=epoch,revision=ver);a=a[1:-1]
    n=1 if k=="substitute" else 2 if k=="missing" else 3
    assert len(a)<=n and (len(a)==n or stale) and [v["source"] for v in a]==["app","file","app"][:len(a)]
    for v in a:
        assert v["grid"]==h
        if v["source"]=="app":assert v["response"]==dict(owner=epoch,revision=ver,items=[dict(key=r[0],instance=r[1],role="row",state=r[col]) for r in end[1:]])
        else:assert v["response"]==({} if k=="missing" else dict(owner=epoch,revision=ver,observed=end[idx][col],changes=None,state="unknown"))
    ok=arm["result"]["kind"]=="success"
    if stale:assert not ok and arm["ms"]>=348;return "stale"
    if k=="substitute":assert not ok and "目标不唯一" in msg;return "identity"
    if k=="missing":assert not ok and "来源不可用" in msg;return "missing"
    age=int(re.search(r"上界 (\d+) ms",msg).group(1));assert ok and 0<age<350 and age<=arm["ms"]+2
    if k=="counter":assert "当前计数不能证明" in msg;return "counter"
    assert "保留未决" in msg;return "unknown"
def check(group):
    data=load(group);verify_hashes(data);bulk=group.startswith("bulk-");p=load("bulk-plan" if bulk else "plan");rows=data["rows"];pilot=group.endswith("pilot");seeds=p["pilot" if pilot else "seeds"]
    expected=list(itertools.product(seeds,p["scenarios"],["excel","word"]));assert sorted((t["seed"],t["case"],t["app"]) for t in rows)==sorted(expected)
    assert p["maxAge"]==350 and p["timeout"]==2500;count=0;twins=0
    for t in rows:
        assert len(t["arms"])==len(p["arms"]) and set(a["path"] for a in t["arms"])==set(p["arms"]) and len({a["source"] for a in t["arms"]})==1
        for a in t["arms"]:a["reason"]=inspect_arm(t,a);count+=1
    for app in ("excel","word"):
        for s in seeds:
            a,b=[r for r in rows if r["app"]==app and r["seed"]==s and r["case"] in ("saved","twin")]
            assert a["actor"]!=b["actor"] and all(a[k]==b[k] for k in ("initial","final","intent"));twins+=1
        if not pilot:
            for k in p["scenarios"]:
                orders=Counter(tuple(a["path"] for a in r["arms"]) for r in rows if (r["case"],r["app"])==(k,app))
                assert orders==Counter({q:1 if bulk else 3 for q in itertools.permutations(p["arms"])})
    return rows,count,twins
def summarize(rows):
    out={};rng=random.Random(51477)
    for app in ("excel","word"):
        for label in ("all","double","early"):
            subset=[t for t in rows if t["app"]==app and (label=="all" or (t["case"] in ("missing","substitute"))==(label=="early"))]
            methods=out[app+"-"+label]={};find=lambda t,k:next(a for a in t["arms"] if a["path"]==k)
            for name in sorted(a["path"] for a in subset[0]["arms"]):
                group=[find(t,name) for t in subset];times=[a["ms"] for a in group];counts=Counter(a["reason"] for a in group);events=Counter(e["source"] for a in group for e in a["reads"])
                delta=[find(t,name)["ms"]-find(t,"reopen")["ms"] for t in subset];n=len(delta);means=sorted(sum(rng.choices(delta,k=n))/n for i in range(5000)) if name!="reopen" else [0]*5000
                methods[name]=dict(n=n,times=stats(times),counts=counts,events=events,faster=sum(x<0 for x in delta),mean=round(sum(delta)/n,3),ci=[round(means[i],3) for i in (124,4874)])
    return out
def run():
    reports={};broken=0
    for group in ("pilot","formal","bulk-pilot","bulk-formal"):
        rows,count,twins=check(group);pilot=group.endswith("pilot");reports[group]=dict(pairs=len(rows),arms=count,twins=twins,saved=sum(v["actor"]!="none" for v in rows),summary={} if pilot else summarize(rows))
        if not pilot:
            for app in ("excel","word"):
                for mode in ("reopen","window","bulk") if group.startswith("bulk") else ("reopen","window"):
                    row=next(t for t in rows if t["app"]==app and t["case"]=="saved");q=next(a for a in row["arms"] if a["path"]==mode)
                    for fault in range(4 if mode=="reopen" else 7):
                        a=deepcopy(q);steps=a["reads"];r=next(t for t in steps if t["source"]=="app")
                        if fault==0:r["grid"]="wrong"
                        if fault==1:r["response"]["items"][0]["key"]="other"
                        if fault==2:a["result"]["text"]+="已生效"
                        if fault==3:r["response"]["owner"]+=1
                        if fault==4:steps[0]["protected"]=False
                        if fault==5:steps[-1]["response"]["revision"]+=1
                        if fault==6:steps[-1]["visits"]+=1
                        try:inspect_arm(row,a)
                        except AssertionError:broken+=1;continue
                        raise AssertionError((fault,app,mode))
    assert broken==58;reports["rejected"]=broken;store("audit",reports);print("verified",broken,"mutations;",sum(reports[g]["arms"] for g in ("formal","bulk-formal")),"formal checks")
if __name__=="__main__":run()
