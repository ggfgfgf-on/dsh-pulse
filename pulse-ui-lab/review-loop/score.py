"""Independent labels and full-denominator scoring for bounded evidence reviews."""
from pathlib import Path
import gzip,hashlib,json,sys,io,base64
from collections import Counter
import numpy as np
from PIL import Image

root=Path(__file__).resolve().parent
def read(n):return json.loads((root/(n+".json")).read_bytes())
def stamp(n):return hashlib.sha256((root/n).read_bytes()).hexdigest()
plan=read("plan");policies=plan["policies"]

def stats(values):
    if not values:return dict(n=0)
    return dict(n=len(values),mean=round(float(np.mean(values)),5),**dict(zip(("p50","p95","p99"),np.percentile(values,[50,95,99]).round(4).tolist())))

def decode(packet):
    img=np.asarray(Image.open(io.BytesIO(base64.b64decode(packet["png"],validate=True))).convert("RGB"))
    assert img.shape==(380,352,3)
    state=[]
    for j in range(4):
        a=img[j*84:j*84+84]
        token=sum(1<<i for i in range(16) if tuple(a[8,10+i*9])==(255,165,0))
        step=sum(1<<i for i in range(15) if tuple(a[8,186+i*10])==(255,255,255))
        assert step==packet["mark"] and tuple(a[8,172])==(255,255,255)
        y,x=np.where(a[:,:,1]==208);assert len(x)==352 and x.max()-x.min()==25
        state.append((token,int(x.min())+13))
    return state

def audit(idx,name,row,obs,truth):
    oracle=row["oracle"];token=oracle["token"];cond=oracle["condition"]
    assert row["seed"]==plan["seed"][name]+idx*plan["stride"] and truth["condition"]==cond
    for f in row["prefix"]:
        prefix=decode(f);assert len(set(prefix))==1 and prefix[0][0]==token
        assert abs(prefix[0][1]-oracle["x0"]-oracle["speed"]*(f["t"]-200)/1000)<.501
    frames=row["frames"];assert len(frames)==5 and frames[-1]["at"]>=400
    post=[decode(f) for f in frames]
    assert all(f["goal"]<=f["at"]<=f["ready"] for f in frames)
    for j,(request,series,answer) in enumerate(zip(row["signals"],obs,truth["outcomes"],strict=True)):
        act=request["action"];key=f"{name}:{idx}:{token}:{j}"
        assert request["requestKey"]==key and request["calls"]==int(act!="coast")
        assert request["report"]==answer["receipt"] and request["ready"]==answer["arrival"]
        if request["report"] is not None:
            assert request["replyKey"]==key and request["ready"]>=request["sent"]>=0
        assert answer["applied"]==(act!="coast" and cond not in ("refused","silent"))
        assert answer["action"]==act and answer["x"]==post[-1][j][1]
        assert all(p[j][0]==token and abs(p[j][1]-f["positions"][j])<.501 for p,f in zip(post,frames))
        for k,cut in enumerate(plan["cuts"]):
            q=series[k]["observation"];assert series[k]["atMs"]==cut-200 and q["atMs"]==cut
            assert q["key"]==f"lane-{j}" and q["action"]==act and abs(q["state"]["x"]-oracle["x0"])<=1
            assert q["frame"]==(None if frames[k]["ready"]>cut else dict(key=q["key"],
                atMs=frames[k]["at"],readyMs=frames[k]["ready"],x=post[k][j][1]))
            assert q["ack"]==(dict(key=q["key"],value=request["report"],receivedMs=request["ready"])
                              if 0<=request["ready"]<=cut else None)

def scoreOne(group,series,result,truth,cond,policy):
    times=result["times"];value=result["value"];delay=times[-1]
    assert times in ([0],[0,20],[0,50],[0,100])
    if policy!="adaptive":assert delay==dict(now=0,wait20=20,wait50=50,wait100=100)[policy]
    at=200+delay;state=series[0]["observation"]["state"]
    actual=truth["x"];available=0<=truth["arrival"]<=at
    visible=truth["receipt"] if available else None
    label=value["outcome"] if value else "handoff"
    if value:
        assert value["verified"] is False and value["targetMs"]==400
        assert value["receiptMs"]==(truth["arrival"] if available else None)
        assert value["needsReview"]==(label=="unresolved")
        if value["observedMs"] is not None:
            f=series[plan["cuts"].index(at)]["observation"]["frame"]
            assert f and value["observedMs"]==f["atMs"] and f["readyMs"]<=at
    else:assert result["reason"]!="skill"
    explicit=label in ("applied","refused")
    wrong=explicit and (label!=visible or (label=="applied")!=truth["applied"])
    late=at<truth["arrival"]<=300
    guess=value["estimateX"] if value else state["x"]+state["v"]*.4
    return dict(group=group,mode=cond,action=truth["action"],wait=delay,extra=len(times)-1,
        answer=label,reason=result["reason"],decisive=explicit,wrong=wrong,missed=late,
        missing=truth["receipt"] is None,applied=truth["applied"],noEvidence=not value,
        error=round(abs(guess-actual),5),estimate=value["estimateX"] if value else None,x=actual,
        visual=value["visual"] if value else None)

def summary(rows):
    return dict(n=len(rows),error=stats([r["error"] for r in rows]),
        returned=stats([r["error"] for r in rows if not r["noEvidence"]]),
        extra=sum(r["extra"] for r in rows),waitMs=stats([r["wait"] for r in rows]),
        distribution=dict(Counter(str(r["wait"]) for r in rows)),outcomes=dict(Counter(r["answer"] for r in rows)),
        reasons=dict(Counter(r["reason"] for r in rows)),explicit=sum(r["decisive"] for r in rows),
        wrong=sum(r["wrong"] for r in rows),missed=sum(r["missed"] for r in rows),
        unresolved=sum(not r["decisive"] for r in rows))

def score(name):
    assert name in plan["groups"];raw=json.loads(gzip.decompress((root/(name+".json.gz")).read_bytes()))
    inp=read(name+"-inputs");truth=read(name+"-truth");run=read(name+"-decisions")
    if name in ("first","second"):
        assert raw["seal"]==stamp("seal.json")==run["key"]["seal"]
        for k,h in read("seal")["files"].items():assert stamp(k)==h,k
    assert run["key"]["inputs"]==stamp(name+"-inputs.json") and run["key"]["source"]==stamp("policy.mjs")
    assert len(inp)==plan["groups"][name]
    rows={p:[] for p in policies};base=[]
    for i,(r,x,y,d) in enumerate(zip(raw["rows"],inp,truth,run["batches"],strict=True)):
        audit(i,name,r,x,y)
        for frames,label,trial in zip(x,y["outcomes"],d,strict=True):
            for p in policies:
                row=scoreOne(i,frames,trial[p],label,y["condition"],p)
                if label["action"]!="coast":rows[p].append(row)
                elif p=="adaptive":base.append(row)
    main=rows["adaptive"];n=len(main);assert n==3*len(inp)
    statsByPolicy={p:summary(rows[p]) for p in policies}
    samples=np.random.default_rng(plan["seedCI"]).integers(0,len(inp),size=(plan["draws"],len(inp)))
    pairs={}
    for p in policies[:-1]:
        delta=np.array([r["error"]-ref["error"] for r,ref in zip(main,rows[p],strict=True)]).reshape(-1,3).mean(axis=1)
        pairs[p]=np.percentile(delta[samples].mean(axis=1),[2.5,97.5]).round(5).tolist()
    a=statsByPolicy["adaptive"];fixed=statsByPolicy["wait100"]
    gate=a["wrong"]==0 and pairs["now"][1]<0 and a["extra"]<=fixed["extra"]*.8 and a["explicit"]>=fixed["explicit"]-.05*n
    comparisons={k:{p:summary([v for v in rows[p] if v["mode"]==k]) for p in policies} for k in plan["modes"]}
    record=dict(name=name,perBatchGate=gate,n=n,policies=statsByPolicy,ci95=pairs,byMode=comparisons,
                costMs=stats(run["costs"]),unrequested=summary(base),raw=stamp(name+".json.gz"),
                results=stamp(name+"-decisions.json"),scorer=stamp("score.py"),trials=rows)
    dst=root/(name+"-score.json")
    if dst.exists():assert json.loads(dst.read_bytes())==record
    else:
        with dst.open("x") as file:json.dump(record,file,indent=2,allow_nan=False)
    print(name,gate,[(k,x["error"]["mean"],x["extra"],x["explicit"],x["wrong"]) for k,x in statsByPolicy.items()],pairs)
    print(a)

if __name__=="__main__":
    for name in sys.argv[1:]:score(name)
