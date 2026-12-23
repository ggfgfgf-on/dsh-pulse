"""Audit raw pixels and callbacks without the predictor or its image decoder."""
from pathlib import Path
from collections import Counter
from PIL import Image
import io,gzip,base64,json,hashlib,sys
import numpy as np

root=Path(__file__).resolve().parent
def read(name):return json.loads((root/name).read_bytes())
plan=read("plan.json")
def parse(f):
    a=np.asarray(Image.open(io.BytesIO(base64.b64decode(f["png"],validate=True))).convert("RGB"))
    assert a.shape==(380,352,3)
    result=[]
    for j in range(4):
        strip=a[j*84:(j+1)*84]
        token=sum(1<<k for k in range(16) if tuple(strip[8,10+9*k])==(255,165,0))
        tick=sum(1<<k for k in range(15) if tuple(strip[8,186+10*k])==(255,255,255))
        assert f["mark"]==tick and tuple(strip[8,172])==(255,255,255)
        y,x=np.where(strip[:,:,1]==208);assert len(x)==352 and x.max()-x.min()==25
        result.append((token,int(x.min())+13))
    return result

def check(name,used):
    batch=json.loads(gzip.decompress((root/(name+".json.gz")).read_bytes()))
    data=read(name+"-inputs.json");truth=read(name+"-truth.json");score=read(name+"-score.json")
    output=read(name+"-predictions.json")["outputs"]
    assert len(data)==len(truth)==len(output)==len(batch["rows"])==120
    count=Counter();delta=[];scoreErr=[];unanswered=[];misses=Counter();initialErrors=[]
    assert batch["seal"]==hashlib.sha256((root/"seal.json").read_bytes()).hexdigest()
    for group,(row,inputs,labels,out) in enumerate(zip(batch["rows"],data,truth,output,strict=True)):
        seed=row["seed"];assert seed not in used;used.add(seed)
        a=row["oracle"];fault=a["condition"];expected=a["token"]
        assert len(set(s["requestKey"] for s in row["signals"]))==4
        for f in row["prefix"]:
            visual=parse(f);assert len(set(visual))==1 and visual[0][0]==expected
            assert abs(visual[0][1]-a["x0"]-a["speed"]*(f["t"]-200)/1000)<=.501
        assert inputs[0]["state"]["status"]=="ready"
        initialErrors.append(abs(inputs[0]["state"]["x"]-a["x0"]))
        seen=[]
        for f in row["frames"]:
            assert f["goal"]<=f["at"]<=f["ready"]
            four=parse(f)
            for j,(token,x) in enumerate(four):
                assert token==expected and abs(x-f["positions"][j])<=.500001
                count["verifiedPositions"]+=1
            seen.append(four)
        for j,s in enumerate(row["signals"]):
            action=s["action"];requested=action!="coast";has=s["report"] is not None
            key=f"{name}:{group}:{expected}:{j}";assert key==s["requestKey"]
            assert s["calls"]==int(requested)
            assert (s["replyKey"]==key and s["ready"]>=s["sent"]) if has else (s["replyKey"] is None and s["ready"]==-1)
            assert requested==(s["sent"]>=0)
            if requested:
                assert s["sent"]>=(100 if action=="wait100" else 0)
                count["requests"]+=1
                applied=fault not in ("refused","silent")
                assert applied==(0<=s["effect"]<=row["frames"][-1]["at"])
                assert has==(fault in ("refused","ok","late"))
                if has:assert s["report"]==("applied" if applied else "refused")
                if applied:count["applied"]+=1
                if applied and not has:count["appliedNoReceipt"]+=1
                if not applied and not has:count["silentRefusal"]+=1
                if not applied and has:count["explicitRefusal"]+=1
            goal=seen[-1][j][1];assert labels["outcomes"][j]["x"]==goal
            for n,cut in enumerate([0,100,200]):
                q=inputs[4*n+j];r=out["both"][4*n+j]
                assert q["key"]==key and q["atMs"]==cut and q["action"]==action
                assert [f["x"] for f in q["frames"]]==[seen[k][j][1] for k,f in enumerate(row["frames"]) if f["ready"]<=cut]
                if not has or s["ready"]>cut:
                    assert q["receipt"] is None and not r["status"].startswith("reported-")
                else:assert q["receipt"]==dict(key=key,receivedMs=s["ready"],value=s["report"])
                if r["status"]=="abstain":assert "estimateX" not in r
                if requested and cut==200:
                    if not has:misses[r["status"]]+=1
                    frozen=readBase[action];x=inputs[0]["state"]["x"]+inputs[0]["state"]["v"]*frozen
                    scoreErr.append(abs(r.get("estimateX",x)-goal))
                    if not has and r["status"]=="no-change-yet" and applied:count["lateButQuiet"]+=1
                    if r["status"]=="abstain":unanswered.append(key)
                    if r["status"]=="reported-effect" and not applied:raise AssertionError("false effect")
                    if r["status"]=="reported-refusal" and applied:raise AssertionError("false refusal")
                    if s["sent"]>=0:delta.append(s["sent"]-(100 if action=="wait100" else 0))
    assert count["requests"]==len(scoreErr)==360
    assert abs(np.mean(scoreErr)-score["timeline"]["200"]["methods"]["both"]["mean"])<.00001
    return dict(counts=dict(count),noReply=dict(misses),abstained=len(unanswered),maxStartError=round(max(initialErrors),3),
                dispatchOverrun=np.percentile(delta,[50,95,99,100]).round(4).tolist())

base=read("baseline.json");readBase={k:v[-1] for k,v in zip(base["actions"],base["slopes"],strict=True)}
old=read("../world-action/plan.json")
used={s+37*i for k,s in old["seed"].items() for i in range(old["groups"][k])}
used.update(plan["seed"][k]+plan["stride"]*i for k in ("smoke","pilot") for i in range(plan["groups"][k]))
out={k:check(k,used) for k in ("first","second")}
if "--record" in sys.argv:
    with (root/"audit.json").open("x") as f:json.dump(out,f,indent=2)
else:assert read("audit.json")==out
print(json.dumps(out))
