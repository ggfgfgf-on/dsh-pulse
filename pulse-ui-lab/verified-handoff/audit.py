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
def pinned(name):
    f=load(name)
    for k,v in f["hashes"].items():assert sha((root/k).read_bytes())==v,k
    return f
def ms(values):
    a=sorted(values);return [round(statistics.median(a),2),round(a[math.ceil(.95*len(a))-1],2),round(max(a),2)]
def edge(r):
    k=r["k"];rows=r["logs"];assert rows and all(0<=a["ms"]<=b["ms"]<=r["elapsed"] for a,b in zip(rows,rows[1:]))
    stages=Counter(t["what"] for t in rows);replies=[t["text"] for t in rows if t["what"]=="reply"]
    journal=[t for t in rows if t["what"]=="journal"];assert r["count"]==len(journal)
    applied=k in ("ok","reordered");accepted=k in ("accepted","moved");offered=k in ("accepted","decline","aba","switch","moved")
    assert sum("本次操作已生效" in reply for reply in replies)==int(applied)
    assert sum("已采用当前值" in reply for reply in replies)==int(accepted)
    assert sum("没有在途请求" in reply for reply in replies)==int(offered)
    assert sum("基准一致" in reply for reply in replies)==int(k=="accepted")
    assert all("verify adopt" not in s and "[code]" not in s for s in replies)
    if k!="input":assert r["decision"] in replies
    else:assert not journal and not replies and stages["denied"]==1
    if applied:
        assert [v["what"] for v in rows]==["open","read","journal","read","reply"] and journal[0]["status"]=="applied"
        assert rows[1]["revision"]==rows[2]["revision"]==rows[3]["revision"] and rows[1]["owner"]==rows[3]["owner"]==5
    if k in ("foreign","alias","lost","input","duplicate","replaced","hidden","truncated","clock"):assert not journal
    if k=="late":assert rows[-2]["owner"]!=rows[1]["owner"]
    if k=="aba":assert stages["restored"]==1 and len(journal)==2 and journal[0]["revision"]+2==journal[-1]["revision"]
    assert (r["kind"]=="success")== (k in ("ok","reordered","declined","pending","unknown","counter","accepted","decline","lost","moved"))
    return dict(applied=int(applied),adopted=int(accepted),offered=int(offered),reads=stages["read"],queries=len(journal),events=len(rows),blocked=int(r["kind"]=="error"))
def office(r):
    k=r["case"];idx=1+r["seed"]%5;key=r["initial"][idx][0];col=5 if k=="counter" else 3;after=deepcopy(r["initial"])
    assert (key,r["intent"]["target"]["instance"])==("K"+str(idx),after[idx][1])
    assert r["actor"]==("none" if k=="unchanged" else "original" if k in ("saved","missing") else "other")
    if k!="unchanged":after[idx][1 if k=="substitute" else col]="replacement" if k=="substitute" else "Q2" if k=="counter" else "Ready"
    assert r["final"]==after and r["reads"] and len(r["reads"])<=3
    for j,t in enumerate(r["reads"]):
        assert t["source"]==["app","file","app"][j] and t["grid"]==sha(json.dumps(after,sort_keys=True,ensure_ascii=True,separators=(",",":")).encode())
        if j==1:
            if k=="missing":assert t["response"]=={}
            else:assert t["response"]["observed"]==after[idx][col] and t["response"]["state"]=="unknown" and t["response"]["changes"] is None
        else:assert t["response"]["items"]==[dict(key=row[0],instance=row[1],role="row",state=row[col]) for row in after[1:]]
    msg=r["result"]["text"];assert all(text not in msg for text in ["已生效","verify adopt","采用当前值"])
    if "过期" in msg:assert r["ms"]>=348;return "stale"
    if k=="substitute":assert "目标不唯一" in msg;return "identity"
    if k=="missing":assert "来源不可用" in msg;return "missing"
    assert len(r["reads"])==3 and r["result"]["kind"]=="success"
    if k=="counter":assert "计数不能证明" in msg;return "counter"
    assert "保留未决" in msg;return "unknown"
def run():
    matrix=load("plan");oc=load("office-plan");doc=pinned("office-records")["rows"];formal=pinned("formal")["records"];pilot=pinned("pilot")["records"]
    for rows,seeds in [(formal,matrix["seeds"]),(pilot,matrix["pilot"])]:
        assert sorted((r["seed"],r["k"]) for r in rows)==sorted((s,k) for k in matrix["scenes"] for s in seeds)
        for r in rows:assert matrix["scenes"][r["k"]][1]==r["expected"];edge(r)
    assert sorted((r["seed"],r["case"],r["app"]) for r in doc)==sorted((s,k,a) for k in oc["scenarios"] for s in oc["seeds"] for a in ("excel","word"))
    effects=Counter();cases={}
    for k in matrix["scenes"]:
        matches=[r for r in formal if r["k"]==k];v=Counter()
        for r in matches:v.update(edge(r))
        effects.update(v);cases[k]={**v,"count":len(matches),"ms":ms([r["elapsed"] for r in matches])}
    apps={};pairs=0
    for a in ("excel","word"):
        batch=[r for r in doc if r["app"]==a];counts=Counter(office(r) for r in batch);reads=Counter(v["source"] for r in batch for v in r["reads"])
        for s in oc["seeds"]:
            both=[r for r in batch if r["seed"]==s and r["case"] in ("twin","saved")];assert len(both)==2
            a1,a2=both;assert a1["actor"]!=a2["actor"] and all(a1[k]==a2[k] for k in ("intent","initial","final"))
            assert a1["reads"][0]["response"]==a2["reads"][0]["response"];pairs+=1
        apps[a]=dict(n=len(batch),reasons=counts,reads=reads,ms=ms([r["ms"] for r in batch]),saves=sum(r["actor"]!="none" for r in batch))
    errors=0
    for good,fn in [(formal[0],edge),(doc[0],office)]:
        for i in range(4):
            broken=deepcopy(good)
            if fn==edge:
                if i==0:broken["logs"][2]["status"]="refused"
                if i==1:broken["logs"][1]["owner"]+=1
                if i==2:broken["logs"][3]["revision"]+=1
                if i==3:broken["count"]+=1
            else:
                if i==0:broken["final"][1][0]="other"
                if i==1:broken["result"]["text"]="已生效"
                if i==2:broken["reads"][0]["grid"]="invalid"
                if i==3:broken["reads"][0]["response"]["items"][0]["state"]="wrong"
            try:fn(broken)
            except AssertionError:errors+=1
            else:raise AssertionError(i)
    summary=dict(browser=len(formal),pilot=len(pilot),effects=effects,byCase=cases,office=apps,twins=pairs,mutations=errors)
    store("audit",summary);print(effects,apps,pairs,errors)
if __name__=="__main__":run()
