"""Rescore captured Windows previews against the independent, timestamped paint log."""
from pathlib import Path
import json,sys,gzip,hashlib,math,bisect,collections,statistics,tempfile,subprocess
import numpy as np
base=Path(__file__).resolve().parent
def load(key):return json.loads((base/(key+".json")).read_bytes())
def dump(key,value):
    target=base/(key+".json")
    if target.exists():assert load(key)==value,key
    else:
        with target.open("x",encoding="utf-8") as f:json.dump(value,f,ensure_ascii=False,indent=1,allow_nan=False)
def sha(b):return hashlib.sha256(b).hexdigest()
def pct(x):return np.percentile(x,[50,95,100]).round(5).tolist() if x else []
plan=load("plan");snap=load("capture-version")
ocr={r["file"]:r for r in load("ocr")}
for key in ["live-lock","final-lock"]:
    for name,want in load(key).items():
        data=("\n".join(snap[name])+"\n").encode() if key=="live-lock" and name in snap else (base/name).read_bytes()
        assert sha(data)==want,(name,key)

def points(i,m):
    red=(m["x"],m["y"]);other=(m["x2"],m["y2"]);green=(244,219)
    return {0:[red,other,green],1:[other,red],2:[red,green],3:[other,green],4:[other],5:[red],
            8:[(m["x"],112.5)],10:[red,other],11:[red,other],16:[red,other]}.get(i,[red])
def blocked(i,j,m):
    return m["changed"] or (i==2 and j==0 and m["duplicate"]) or (i==1 and j==1 or i==16 and j==0) and m["hidden"]
def analyze(group,idx):
    raw=(base/idx["file"]).read_bytes();assert sha(raw)==idx["hash"];d=json.loads(gzip.decompress(raw));k=d["index"]
    assert d["seed"]==idx["seed"] and d["revoked"] and d["lock"]==sha((base/("final-lock.json" if group=="final" else "live-lock.json")).read_bytes())
    assert len(d["record"])==(2 if 12<=k<=14 else 1)
    if k in (8,9):assert ocr[idx["file"]]["digest"]==sha(raw)
    segments=[];examples=[]
    for z in d["record"]:
        f=z["final"];r=z["reference"];marks=r["marks"];clock=[m["at"] for m in marks];origin=z["origin"]
        assert r["seed"]==d["seed"] and r["controls"]==r["inputs"]==z["uia"]==0 and max(clock)>4000
        assert all(b>a for a,b in zip(clock,clock[1:]))
        state=lambda t:marks[max(0,bisect.bisect_right(clock,t)-1)]
        assert f.get("region")==None and not f.get("targets") and not any(v["actionable"] or v["identityVerified"] or v.get("uia") for v in [f]+z["readouts"])
        samples=z["frames"];seen=[];cost=[];path=[];errors=[];withheld=late=wrong=blind=opens=0
        assert all(p["ordinal"]==i+1 and p["box"] is None and p["state"]=="visual" and 0<=p["acquired"]-origin<4000 for i,p in enumerate(samples))
        for item in z["out"]:
            p=samples[item["ordinal"]-1];a=p["acquired"];sent=item["resultAt"];slot=[]
            times=[a,p["ready"],p["sent"],p["arrival"],sent];assert all(y>=x-.01 for x,y in zip(times,times[1:]))
            assert 0<=sent-a<=120.1 and item["acquired"]==a
            cost.append([round(y-x,5) for x,y in zip(times,times[1:])]+[round(sent-a,5)])
            before=state(a-origin);actual=state(p["ready"]-origin);after=state(sent-origin)
            targets=points(k,actual);assert len(item["targets"])==len(targets)
            if not seen:seen=[0]*len(targets)
            for j,(t,(x,y)) in enumerate(zip(item["targets"],targets)):
                b=t["region"];assert t["slot"]==j+1 and bool(b)==(t["state"] in ("candidate","following"));err=None;cross=False
                if b:
                    if t["segment"]>1 and seen[j]<t["segment"]:opens+=1
                    seen[j]=t["segment"];err=round(math.hypot((b[0]+b[2])*.24-x,(b[1]+b[3])*.144-y),3)
                    errors.append(err);wrong+=int(err>plan["maxError"] or blocked(k,j,before) and blocked(k,j,actual))
                    cross=not blocked(k,j,before) and blocked(k,j,after);late+=int(cross);blind+=int(j==0 and actual["swapped"])
                else:withheld+=1
                slot.append([t["slot"],t["state"],t["segment"],b,err,cross])
            path.append(dict(n=item["ordinal"],start=round(a-origin,3),ms=cost[-1][-1],targets=slot,swapped=actual["swapped"]))
        reason=z["last"][0];assert reason==f.get("reason","cancelled")
        if k==10:ok=None
        elif k in (6,7,9):ok=bool(not path and reason=={6:"ambiguous",7:"missing",9:"textTwin"}[k])
        elif k==3:ok=bool(reason=="scene" and len(path)>5 and not wrong and z["last"][1]-origin<1850)
        elif k==15:ok=f["status"]=="inactive" and len(path)==4 and not wrong
        elif r["pass"]==2 and k in (13,14):ok=not path and reason==("scene" if k==13 else "different")
        else:
            ok=bool(reason=="end" and path and path[-1]["start"]>=3380 and all(t[3] for t in path[-1]["targets"]) and not wrong)
            if k in (1,2,11,16):ok=ok and opens>=(2 if k==11 else 1)
            if k==12 and r["pass"]==2:ok=ok and not path[0]["targets"][0][3] and all(t[1]=="candidate" for p in path for t in p["targets"] if t[3])
        if group=="final" and reason!="cancelled":
            assert all(x["visible"]+x["withheld"]==len(path) and "region" not in x for x in f["summary"])
        intervals=[round(b["acquired"]-a["acquired"],4) for a,b in zip(samples,samples[1:])]
        row=dict(batch=group,index=k,seed=d["seed"],passId=r["pass"],label=d["phrase"],inputs=len(samples),frames=len(path),visible=len(errors),
                 withheld=withheld,wrong=wrong,blind=blind,late=late,recovered=opens,maxError=max(errors,default=None),reason=reason,passed=ok,
                 startup=round(origin-z["requestAt"],4),first=round(z["out"][0]["resultAt"]-z["requestAt"],4) if path else None,
                 elapsed=round(z["last"][1]-origin,3),interval=intervals,cost=cost,summary=f.get("summary",[]),queries=len(z["readouts"]))
        segments.append(row)
        for p in path:p["jpeg"]=samples[p["n"]-1]["jpeg"]
        if not path:path.append(dict(n=1,start=round(samples[0]["acquired"]-origin,3),ms=None,targets=[],swapped=False,jpeg=samples[0]["jpeg"]))
        examples.append(dict(batch=group,index=k,label=d["phrase"],passId=r["pass"],reason=reason,passed=ok,steps=path))
    return segments,examples

def summary(rows):
    total={k:sum(r[k] for r in rows) for k in ("inputs","frames","visible","withheld","wrong","blind","late","recovered","queries")}
    total.update(n=len(rows),passed=sum(r["passed"] is True for r in rows),unknown=sum(r["passed"]==None for r in rows),
                 costs=[pct([q[i] for r in rows for q in r["cost"]]) for i in range(5)],interval=pct([dt for r in rows for dt in r["interval"]]),
                 startup=pct([r["startup"] for r in rows]),first=pct([r["first"] for r in rows if r["first"] is not None]))
    return total
rows=[];viewer=[];stats={}
for group in ["first","second","echo","final"]:
    target=[]
    for file in load(group+"-capture"):
        result,view=analyze(group,file);target+=result;viewer+=view
    rows+=target;stats[group]=summary(target)
    print(group,len(target),stats[group]["passed"],[(r["index"],r["reason"],r["wrong"],r["maxError"]) for r in target if r["passed"] is False])
main=[r for r in rows if r["batch"] in ("first","second")]
stats["main"]=summary(main);print(stats["main"])
for name,is_text in (("colors",False),("text",True)):
    stats[name]=summary([r for r in main if (r["index"] in (8,9))==is_text]);print(name,stats[name]["startup"],stats[name]["first"])
inputs=load("browser-inputs")["rows"];assert len(inputs)==16
for r in inputs:
    app=r["app"];events=app["events"];steps=len(r["actions"]);pix=[e["green"] for e in r["evidence"]]
    assert steps==len(events)==app["accepted"] and all(all(v[1:]) for v in events)
    assert [v[0] for v in events]==["click","keydown","wheel"][:steps]
    if r["kind"] in ("ordinary","shift"):assert steps==len(app["ledger"])==3 and r["state"]=="verified" and all(b>a for a,b in zip(pix[1:],pix[2:]))
    elif r["kind"]=="frozen":assert steps==len(app["ledger"])==1 and not pix[-1] and r["state"]=="frozen"
    elif r["kind"]=="unacknowledged":assert steps==1 and not app["ledger"] and pix[-1]>0 and r["state"]==r["kind"]
    else:assert steps==0 and r["state"]==r["kind"]
dump("results",dict(stats=stats,runs=rows));dump("viewer",viewer)
