"""Offline comparison on the same acquired images; draw labels are read only after prediction."""
from pathlib import Path
import sys,gzip,hashlib,json,collections,math,itertools
import numpy as np
base=Path(__file__).resolve().parent;plugin=base.parents[1]/"dsh-pulse"
sys.path.insert(0,str(plugin/"visual"))
from scene_bank import SceneBank,ViewBank,decode,cv2,collision
cv2.setNumThreads(1);cv2.ocl.setUseOpenCL(False)
def read(name):return json.loads((base/(name+".json")).read_bytes())
def save(name,data,compact=False):
    dest=base/(name+".json")
    if dest.exists():assert read(name)==data,name
    else:
        with dest.open("x",encoding="utf8") as f:json.dump(data,f,ensure_ascii=False,allow_nan=False,indent=None if compact else 1,separators=(",",":"))
def sha(b):return hashlib.sha256(b).hexdigest()
def pct(xs):return np.percentile(xs,[50,95,100]).round(5).tolist() if xs else [None]*3
cfg=read("final-plan")
def frozen_bank():
    import importlib.util,tempfile
    key="../../dsh-pulse/visual/scene_bank.py";txt=("\n".join(read("capture-version")[key])+"\n").encode()
    assert sha(txt)==read("live-lock")[key]
    with tempfile.TemporaryDirectory(prefix="pulse41-score-") as temp:
        path=Path(temp)/"scene_bank.py";path.write_bytes(txt)
        spec=importlib.util.spec_from_file_location("archived_scene",path);module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
        return module.SceneBank
def fetch(group,meta):
    f=base/meta["file"];assert f.parent==base and f.name.startswith(group+"-") and f.suffix==".gz"
    data=f.read_bytes();assert sha(data)==meta["hash"];r=json.loads(gzip.decompress(data))
    assert r["index"]==meta["index"] and r["seed"]==meta["seed"]==cfg["seeds"]["final" if group=="extra" else group]+meta["size"]
    if group!="pilot":assert r["lock"]==sha((base/("final-lock.json" if group in ("final","extra") else "live-lock.json")).read_bytes())
    return r
def boxof(a):
    theta=math.radians(a["angle"]);radius=40*a["ratio"]*(abs(math.sin(theta))+abs(math.cos(theta)))
    return [(a["x"]-radius)/.64,(a["y"]-radius)/.384,(a["x"]+radius)/.64,(a["y"]+radius)/.384]
def correct(b,a):
    l,t,r,d=b;x,y,u,v=boxof(a);area=max(0,min(r,u)-max(l,x))*max(0,min(d,v)-max(y,t))
    return area>=.5*((u-x)*(v-y)+(r-l)*(d-t)-area) and math.hypot((l+r)*.32-a["x"],(t+d)*.192-a["y"])<=20*a["ratio"]
def relation(i,j,a,b):
    x,y,r,s=a;l,t,u,v=b;dx=(l+u-x-r)*.5;dy=(t+v-y-s)*.5
    return dict(a=i,b=j,horizontal="left" if dx>35 else "right" if dx< -35 else "aligned",
        vertical="above" if dy>35 else "below" if dy< -35 else "aligned",
        near=math.hypot(max(0,l-r,x-u),max(0,t-s,y-v))<=130,
        containment="contains" if x<=l and y<=t and r>=u and s>=v else "inside" if l<=x and t<=y and u>=r and v>=s else "none")
def predict_old(engines,image,ms,gap):
    rows=[]
    for i,unit in enumerate(engines):
        out=unit.step(image,ms,None,gap);state="candidate" if out["region"] else "expired" if out["status"]=="stopped" else out["reason"]
        rows.append(dict(slot=i+1,segment=out["segment"],region=out["region"],state=state,view=out["view"]))
    return rows
def classify(idx,slot,actors):
    a=next((a for a in actors if a["slot"]==slot),None)
    if idx==4 and slot in (1,2):return "shared",a
    if idx==3 and slot==1 and any(v["slot"]==0 for v in actors):return "multi",a
    if not a:return "absent",None
    if not a["original"]:return "replaced",a
    if a["partial"]:return "covered",a
    return "eligible",a
fields="eligible correct missed wrong wrongView covered partialHints falseHints partialBoxes shared sharedBoxes multi multiBoxes absent phantom replaced inherited duplicated relationOps relationCorrect relationMissing relationWrong unsupported inheritedRelations confirmed ambiguous contested expired".split()
def grade(idx,actors,targets,groups,c):
    labels=[];actual={};truth={};observed=[];verdicts=[]
    for i,t in enumerate(targets,1):
        assert t["slot"]==i;kind,a=classify(idx,i,actors);b=t["region"];c[kind]+=1
        if t["state"]=="partial":c["partialHints" if kind=="covered" else "falseHints"]+=1
        if t["state"] in ("contested","ambiguous","expired"):c[t["state"]]+=1
        if b:c["confirmed"]+=1;actual[i]=b
        if kind=="eligible":
            truth[i]=boxof(a)
            result="missed" if not b else "wrong" if not correct(b,a) else "wrongView" if groups[i-1][t["view"]-1]!=a["pose"] else "correct"
            c[result]+=1
        elif b:
            result={"covered":"partialBoxes","shared":"sharedBoxes","multi":"multiBoxes","absent":"phantom","replaced":"inherited"}[kind];c[result]+=1
        else:result="withheld"
        labels.append([t["state"],t["view"],b,t["segment"],kind,result])
    for i,j in itertools.combinations(range(1,len(targets)+1),2):
        eligible=i in truth and j in truth;reported=i in actual and j in actual
        if reported:
            rel=relation(i,j,actual[i],actual[j]);observed.append(rel)
            if collision(actual[i],actual[j]):c["duplicated"]+=1
        if eligible:
            c["relationOps"]+=1;expected=relation(i,j,truth[i],truth[j]);verdict="relationMissing" if not reported else "relationCorrect" if rel==expected and all(labels[k-1][-1]=="correct" for k in (i,j)) else "relationWrong"
        elif reported:
            verdict="inheritedRelations" if any(labels[k-1][-2]=="replaced" for k in (i,j)) else "unsupported"
        else:continue
        c[verdict]+=1;verdicts.append([i,j,verdict])
    return dict(slots=labels,relations=observed,checks=verdicts)
def score(group,meta):
    r=fetch(group,meta);idx=r["index"];origin=r["origin"];groups=cfg["groups"][idx];training=read(group+"-training");views=training["views"]
    assert training["weakRejected"] and len(views)==6 and cfg["sizes"][meta["size"]]==[r["reference"]["width"],r["reference"]["height"]]
    assert not any((r["afterStop"],r["reference"]["inputs"],r["reference"]["controls"],r["audit"]["uia"]))
    assert len(r["frames"])<=cfg["seconds"]*12 and not r["final"].get("targets") and not r["final"].get("scene",{}).get("relations")
    assert all(not any(a.get(k) for k in ("region","identityVerified","actionable","uia","canRecheck")) for a in [r["final"],*r["readouts"]])
    bank=SceneBank if group in ("final","extra","pilot") else frozen_bank()
    baseline=[ViewBank([views[i] for i in g]) for g in groups];models=[bank([views[i] for g in groups for i in g],list(map(len,groups)),v) for v in (False,True)]
    out={t["n"]:t for t in r["out"]};paints=dict(r["paints"]);truth=r["reference"]["marks"];panel={t["acquired"]:t for t in r["receipts"]};draw={t["acquired"]:t for t in r["rendered"]}
    counts=[collections.Counter() for _ in range(3)];rows=[];previous=0;before=-1;changes=0;invalid=0;recover=None;start=None
    for n,f in enumerate(r["frames"],1):
        stamp=f["acquired"];at=stamp-origin;assert n==f["ordinal"] and stamp>before and f["box"] is None and f["state"]=="visual" and stamp in r["updates"]
        assert stamp<=f["ready"]<=f["sent"]<=f["arrival"]+.15;before=stamp
        if n not in out:continue
        feedback=out[n];assert feedback["at"]==stamp and f["arrival"]<=feedback["sent"]<=r["last"]["at"]+.15 and feedback["sent"]-stamp<120
        image=decode(f);gap=n!=previous+1;previous=n
        estimates=[predict_old(baseline,image,at,gap)]+[unit.step(image,at,None,gap)["targets"] for unit in models]
        if group!="pilot":assert estimates[-1]==feedback["targets"],(meta["file"],n,estimates[-1],feedback["targets"])
        seq=paints[stamp]
        if seq<0:invalid+=1;continue
        original=truth[seq];assert original["serial"]==seq and original["at"]<=feedback["sent"]-origin+2
        actors=original["actors"];stats=[grade(idx,actors,t,groups,c) for t,c in zip(estimates,counts,strict=True)]
        if group!="pilot":assert stats[-1]["relations"]==feedback["relations"]
        for ev in feedback["changes"]:
            t=feedback["targets"][ev["slot"]-1];assert t["region"] and ev["to"]==cfg["ids"][groups[ev["slot"]-1][t["view"]-1]];changes+=1
        rec=panel.get(stamp);p=draw.get(stamp)
        if p:assert rec and rec["status"]=="accepted" and p["count"]==sum(t["region"] is not None for t in feedback["targets"]) and p["at"]>=rec["at"]
        if idx in (2,5) and at>1400 and stats[-1]["slots"][0][4]=="eligible" and any(q["paths"][-1]["slots"][0][4] in ("absent","covered") for q in rows):
            if start is None:start=original["at"]
            if recover is None and stats[-1]["slots"][0][-1]=="correct":recover=round(feedback["sent"]-origin-start,4)
        rows.append(dict(n=n,ms=round(at,3),serial=seq,draw=round(original["at"],3),delay=round(feedback["sent"]-stamp,4),accept=round(rec["at"]-stamp,4) if rec and rec["status"]=="accepted" else None,
            render=round(p["at"]-stamp,4) if p else None,changes=feedback["changes"],paths=stats,actors=[[a["slot"],a["pose"],a["original"],a["partial"],*[round(x,3) for x in boxof(a)]] for a in actors]))
    assert len(rows)+invalid==len(out) and len(out)==len(r["out"])
    if idx in (9,10):assert len(out)==6 and r["final"]["status"]=="inactive"
    assert r["last"]["reason"]=={8:"scene",9:"cancelled",10:"ruleChanged"}.get(idx,"end"),(idx,r["last"])
    assert not any(t["region"] for t in r["out"][0]["targets"])
    for c in counts:
        assert c["eligible"]==sum(c[k] for k in ("correct","missed","wrong","wrongView"))
        assert c["relationOps"]==sum(c[k] for k in ("relationCorrect","relationMissing","relationWrong"))
        assert len(rows)*len(groups)==sum(c[k] for k in ("eligible","covered","shared","absent","replaced","multi"))
    return dict(group=group,index=idx,seed=r["seed"],size=meta["size"],frames=len(r["frames"]),feedback=len(out),accepted=sum(t["status"]=="accepted" for t in panel.values()),rendered=len(draw),
      updates=changes,invalid=invalid,recovery=recover,reason=r["last"]["reason"],readouts=len(r["readouts"]),cpu=r["audit"]["panelCpu"],memory=round(r["audit"]["workingDelta"]/1048576,5),
      counts=[{k:c[k] for k in fields} for c in counts],advice=r["final"].get("scene",{}).get("advice",[]),rows=rows)
def aggregate(rs):
    counts=[{k:sum(r["counts"][m][k] for r in rs) for k in fields} for m in range(3)]
    q={k:sum(r[k] for r in rs) for k in ("frames","feedback","accepted","rendered","updates","invalid","readouts","cpu")}
    for k in ("delay","accept","render"):q[k]=pct([o[k] for r in rs for o in r["rows"] if o[k] is not None])
    return dict(**q,windows=len(rs),counts=counts,memory=pct([r["memory"] for r in rs]),recovery=pct([r["recovery"] for r in rs if r["recovery"] is not None]))
if __name__=="__main__":
    chosen=sys.argv[1:] or ["main","check","guard","final","extra"]
    for group in chosen:
        batch=[score(group,q) for q in read(group+"-capture")]
        print(group,len(batch),[(r["index"],r["size"],r["feedback"],r["counts"][-1]["correct"],r["counts"][-1]["partialHints"],r["counts"][-1]["relationWrong"],r["updates"],r["reason"]) for r in batch])
        if group!="pilot":save(group+"-results",batch,True)
    if not sys.argv[1:]:
        report={}
        for group in chosen:
            rs=read(group+"-results");report[group]=aggregate(rs);report[group]["scenes"]={str(k):aggregate([w for w in rs if w["index"]==k]) for k in sorted({e["index"] for e in rs})}
        save("summary",report);print(report["main"]["counts"][-1])
