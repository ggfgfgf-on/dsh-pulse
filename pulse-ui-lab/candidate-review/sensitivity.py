"""Alarm and publication sensitivity; exploratory after the paired primary experiment."""
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from metrics import base,root,cfg,np,read,save,sha,paired,rnd,verify
import window

def margin(split):
    data=window.observed(split);target=data[1];group=data[2]
    import gzip,json
    doc=json.loads(gzip.decompress((base/(split+"-window.json.gz")).read_bytes()))
    deadline=np.array([b for g in doc["groups"] for lane in g["events"] for a,b in lane if a<=1008])
    lane,start,visible=target
    path=base/(split+"-decisions.npz");assert sha(path)==read(split+"-clock.json")["decisions"]
    with np.load(path,allow_pickle=False) as z:
        def cost(tag,delay):
            values=[]
            for ticks in z[tag]:
                at=ticks[lane]*16+delay
                ok=visible[np.arange(len(start))[:,None],ticks[lane]]&(at<deadline[:,None])
                values.append(np.where(ok,at-start[:,None],300.).min(1))
            return np.stack(values)
        b=cost("pll",0);assert abs(b.mean()-read(split+"-clock.json")["results"]["pll"]["cost"])<1e-6
        result={}
        for lag in (0,.05,.5,1,2,4,8):
            a=cost("tuned",lag);stats=paired(a,b,group)
            assert np.isfinite(a).all()
            result[str(lag)]={k:stats[k] for k in ("delta","ci95","miss","win","loss","sharedLag")}
        assert result["0"]["ci95"]==read(split+"-clock.json")["paired"]["pll"]["ci95"]
    return result

def mixed():
    audits=read(root/"pulse-hybrid/runs/main/online-raw-audit.json")["arm"]
    experiment=read("tradeoffs.json")["N21"]["pairs"]["hybrid/gru"]
    a,b=audits["hybrid"],audits["gru"]
    assert a["hits"]-b["hits"]==experiment["net"]
    return dict(noMoreWaitCeiling=a["greenOpportunity"],baseline=b["hits"],old=a["hits"],
            stillShort=b["hits"]-a["greenOpportunity"],exclusive=experiment["win"],loss=experiment["loss"],
            recoverToBeat=int(-experiment["net"])+1,oracleCeiling=b["hits"]+experiment["win"])

def decision():
    out={}
    for split in ["first","second"]:
        clock=read(split+"-clock.json");duplex=read(split+"-duplex.json");prefix=read("prefix-score.json")[split]
        assert verify("duplex")==duplex["seal"] and verify("window")==clock["seal"]
        assert sha(split+"-duplex.npz")==duplex["raw"]
        pr=prefix["results"];gap=pr["local"]["wait"]-pr["net"]["wait"];saved=pr["net"]["waste"]-pr["local"]["waste"]
        improved=lambda pair:pair["ci95"][1]<0 and pair["miss"]<=pair["baseMiss"]
        out[split]=dict(periodic=all(improved(v) for v in clock["paired"].values()),
                        dual=all(improved(v) for v in duplex["contrasts"].values()),
                        prefix=all(prefix["comparisons"][k]["ci95"][1]<0 for k in ("rule","net")) and pr["local"]["waste"]<=pr["rule"]["waste"],
                        vsNet=dict(saved=saved,waitGap=rnd(gap),crossing=rnd(gap*pr["net"]["n"]/saved) if saved else None))
    return out

if __name__=="__main__":
    results=dict(gates=decision(),limits=mixed(),overhead={k:margin(k) for k in ("first","second")})
    save("sensitivity.json",results);print(results["gates"],results["limits"])
    for k,b in results["overhead"].items():print(k,[(t,v["delta"],v["ci95"][1]) for t,v in b.items()])
