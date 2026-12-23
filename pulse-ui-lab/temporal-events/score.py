"""Independent event scoring: source paints decide valid windows, never the detector timing."""
import sys,math,json,hashlib,gzip,collections,itertools
from pathlib import Path
import numpy as np
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base.parents[1]/"dsh-pulse/visual"))
from scene_bank import SceneBank,decode,cv2
cv2.ocl.setUseOpenCL(False);cv2.setNumThreads(1)
def read(n):return json.loads((base/(n+".json")).read_bytes())
def save(n,x):
    dest=base/(n+".json")
    if dest.exists():assert read(n)==x,n
    else:
        with dest.open("x",encoding="utf-8") as f:json.dump(x,f,ensure_ascii=False,indent=1,allow_nan=False)
def sha(b):return hashlib.sha256(b).hexdigest()
def pct(xs):return np.percentile(xs,[50,95,99,100]).round(4).tolist() if xs else [None]*4
cfg=read("evaluation")
def fetch(group,meta):
    source=base/meta["file"];assert source.parent==base and source.name.startswith(group+"-") and source.suffix==".gz"
    b=source.read_bytes();assert sha(b)==meta["hash"];v=json.loads(gzip.decompress(b))
    assert v["index"]==meta["index"] and v["seed"]==meta["seed"]==cfg["seeds"][group]+meta["size"]
    if group!="pilot":assert v["lock"]==sha((base/("evaluation-lock.json" if group in ("verification","challenge") else "final-lock.json" if group in ("final","repeat","extra") else "live-lock.json")).read_bytes())
    return v
def pos(actor):return [actor["x"]/0.64,actor["y"]/0.384]
def facts(t):
    actors=t["actors"];star=next((s for s in actors if s["slot"]==1),None);leaf=next(s for s in actors if s["slot"]==2)
    if len(actors)>2:return "conflict",None,None
    if not star or not star["original"]:return "absent" if not star else "replaced",None,None
    if star["partial"] or leaf["partial"]:return "partial",None,None
    x,y=pos(star);return ("inside" if 460<=x<=630 and 250<=y<=750 else "outside"),math.dist((x,y),pos(leaf)),x
def oracle(marks,index):
    # Integrate visible intervals of the independent renderer. Paused time contributes zero.
    state=None;last=None;entered=None;total=0;first=None;result=[];approached=None;window=[];blocked=False;before=None
    for mark in marks:
        reason,d,x=facts(mark);ms=mark["at"]
        if reason=="partial":
            if last and state=="inside" and entered is not None:total+=ms-last
            last=None;window=[];continue
        if reason in ("absent","conflict","replaced"):
            state=last=entered=approached=None;window=[];total=0;continue
        window=[w for w in window if ms-w[0]<=300];window.append((ms,d))
        if len(window)>=3 and ms-window[0][0]>=120 and window[0][1]-d>=18 and sum(max(0,y[1]-x[1]) for x,y in zip(window,window[1:]))<=7:
            if reason=="outside":approached=ms
            if index==13 and not result:result.append(dict(begin=ms,due=ms,until=4000))
        desired="outside" if index==12 else "inside"
        if reason!=state:
            if result and result[-1]["until"]==4000 and reason!=desired and index!=13:result[-1]["until"]=ms
            if state and reason==desired and (index==12 or approached is not None and ms-approached<=1100):
                entered=ms;total=0;last=None;first=None;approached=None
            else:entered=None;total=0
            state=reason
        if entered is not None and state==desired and last is not None and index!=13:
            total+=ms-last
            if total>=300 and first is None:
                first=ms-(total-300);result.append(dict(begin=entered,due=first,until=4000))
        last=ms
    return [q for q in result if q["due"]<4000]
def evaluate_alerts(real,alarms):
    credited=set();correct=[];early=duplicate=incorrect=0
    for t in alarms:
        j=next((j for j,q in enumerate(real) if q["due"]<=t<q["until"]),None)
        if j is None:
            if any(q["begin"]<=t<q["due"] for q in real):early+=1
            else:incorrect+=1
        elif j in credited:duplicate+=1
        else:credited.add(j);correct.append([j,t-real[j]["due"]])
    return dict(tp=len(credited),miss=len(real)-len(credited),early=early,duplicate=duplicate,false=incorrect,errors=incorrect+duplicate+early,matched=correct)
def assess(group,meta,replay=True):
    r=fetch(group,meta);origin=r["origin"];index=r["index"];marks=r["reference"]["marks"];real=oracle(marks,index);panels={t["acquired"]:t for t in r["receipts"]};draws={t["acquired"]:t for t in r["rendered"]}
    assert cfg["sizes"][meta["size"]]==[r["reference"]["width"],r["reference"]["height"]] and all(i==t["serial"] and (not i or t["at"]>marks[i-1]["at"]) for i,t in enumerate(marks))
    if index in (9,10,11,18):real=[]
    if index<9:assert len(real)==int(cfg["positive"].get(str(index),0)),(index,meta["file"],real)
    if index in (12,13):assert len(real)==1
    if index==15:assert not real
    if index in (16,17,19):assert len(real)==1
    assert not r["audit"]["uia"] and not r["reference"]["inputs"] and not r["reference"]["controls"] and not r["afterStop"]
    assert not r["final"].get("targets") and not r["final"].get("scene",{}).get("time",{}).get("current")
    for q in r["readouts"]:
        assert not q["actionable"] and not q["identityVerified"] and not q.get("uia")
        if not q.get("targets"):assert not q.get("scene",{}).get("time",{}).get("current")
        else:assert q["ageMs"]<=120 and q["scene"]["time"]["current"]==r["out"][q["frames"]-1]["temporal"]["snapshot"]
    assert r["last"]["reason"]=={9:"scene",10:"cancelled",11:"ruleChanged",17:"cancelled"}.get(index,"end"),(index,r["last"])
    if index==17:assert r["final"]["status"]=="inactive" and "已提醒 1 次" in r["cancelled"]["receipt"]
    if index in (10,11):assert len(r["out"])==6 and r["final"]["status"]=="inactive"
    tracker=SceneBank(read(group+"-training")["views"],[1,1]);prev=0;rows=[];serials=dict(r["paints"]);timeline=[];fired=[];wait=[];stale=0;alertNums=[];unusable=0
    for event in r["out"]:
        n=event["n"];frame=r["frames"][n-1];stamp=event["at"];time=stamp-origin;seq=serials[stamp];answer=event["temporal"];t=answer["snapshot"];posted=event["sent"]-origin
        assert stamp==frame["acquired"] and n==frame["ordinal"]>prev and frame["box"] is None and frame["state"]=="visual"
        assert origin<=stamp<=frame["ready"]<=frame["sent"]<=frame["arrival"]+.1 and frame["arrival"]<=event["sent"]<=r["last"]["at"]+.1 and event["sent"]-stamp<120
        if replay:assert tracker.step(decode(frame),time,None,n!=prev+1)["targets"]==event["targets"],(meta["file"],n)
        prev=n;assert seq>=0;truth=marks[seq];actual,distance,x=facts(truth)
        assert truth["at"]<=posted+2 and abs(t["ms"]-time)<=.0051
        panel=panels.get(stamp);paint=draws.get(stamp);accepted=bool(panel and panel["status"]=="accepted");stale+=int(not accepted)
        if paint:assert accepted and paint["count"]==sum(s["region"] is not None for s in event["targets"])
        if t["matched"]:
            alertNums.append(n);fired.append(posted)
            if not accepted or not panel["alert"]:unusable+=1
            assert any(e["type"]=="alert" for e in answer["events"])
        if accepted:assert panel["alert"]==bool(fired)
        timeline.extend(answer["events"]);wait.append(posted-time)
        rows.append(dict(n=n,ms=t["ms"],serial=seq,post=round(posted,4),receive=round(panel["at"]-origin,4) if accepted else None,truth=actual,x=round(x,3) if x else None,
            targets=[[z["state"],z["region"],z["segment"]] for z in event["targets"]],temporal=answer))
    if r["final"].get("scene"):
        q=r["final"]["scene"]["time"]["history"];assert q["alerts"]==len(fired) and q["events"]==timeline[-64:]
    result=evaluate_alerts(real,fired);deltas=[]
    for j,latency in result["matched"]:
        first=next(v for v in rows if v["temporal"]["snapshot"]["matched"] and real[j]["due"]<=v["post"]<real[j]["until"])
        if first["receive"] is not None:deltas.append(round(first["receive"]-real[j]["due"],4))
    return dict(group=group,index=index,size=meta["size"],seed=r["seed"],frames=len(r["frames"]),feedback=len(rows),reads=len(r["readouts"]),received=sum(v["status"]=="accepted" for v in r["receipts"]),
        stale=stale,unusable=unusable,drawn=len(draws),render=pct([t["at"]-t["acquired"] for t in draws.values()]),cpu=r["audit"]["panelCpu"],memory=r["audit"]["workingDelta"]/1048576,
        first=round(r["out"][0]["sent"]-r["request"],4),watched=pct(wait),real=real,ordinals=alertNums,events=timeline,observed=result,delay=deltas,reason=r["last"]["reason"],condition=r["condition"],
        cancel=round(r["cancelled"]["finished"]-r["cancelled"]["requested"],5) if r.get("cancelled") else None,rows=rows)
if __name__=="__main__":
    for g in sys.argv[1:] or ("main","check","guard","final","repeat","extra","verification","challenge"):
        data=[assess(g,m) for m in read(g+"-capture")]
        print(g,[(w["index"],w["size"],len(w["real"]),w["ordinals"],w["observed"]["errors"],w["delay"]) for w in data])
        if g!="pilot":save(g+"-scores",data)
