"""Fit on development clips, compare identical acoustic evidence without re-extracting PCM."""
import sys,json,gzip,hashlib
from pathlib import Path
import numpy as np
base=Path(__file__).resolve().parent;engine=base.parents[1]/"dsh-pulse/authoring/sense"
sys.path.insert(0,str(engine))
from activity import intervals
def read(n):return json.loads((base/n).read_bytes())
def digest(n):return hashlib.sha256((base/n).read_bytes()).hexdigest()
def store(path,data):
    raw=json.dumps(data,allow_nan=False,indent=2,default=lambda v:v.tolist())
    if (base/path).exists():assert read(path)==json.loads(raw),path
    else:
        with (base/path).open("x") as f:f.write(raw)
cfg=read("plan.json");c=cfg["audio"];modes=[int(s*1000) for s in c["windows"]]
labels=["alarm","knock","notification","speech","unknown"]
basefiles=["plan.json","PROTOCOL.zh.md","audio-fetch.py","voice-score.py","dev-local.json.gz",
   "../p0/corpus.py",*["../../dsh-pulse/authoring/sense/"+k for k in ["audio_model.py","activity.py","voice-head.npz","temporal.py"]]]
def load(part):
    source=json.loads(gzip.decompress((base/(part+"-local.json.gz")).read_bytes()));assert source["part"]==part
    rows=source["rows"];truth=np.array([labels.index(r["label"]) for r in rows])
    for key in ["source","sha","key"]:assert len(set(r[key] for r in rows))==len(rows)
    return rows,truth
def evaluate(y,called):
    hit=int(called[y==3].sum());n=int((y==3).sum());bad=int(called[y==4].sum());u=int((y==4).sum())
    assert n>0 and u>0
    return dict(voice=n,hit=hit,unknown=u,unknownFP=bad,fpr=bad/u,precision=hit/max(1,int(called.sum())),recall=hit/n,
                fp=int(called[y!=3].sum()),correct=int(np.sum(called==(y==3))))
def predict(r,j,opt):
    region=r["conditions"][j]["scores"][modes.index(opt["windowMs"])]
    return intervals(region,opt["cut"],opt["count"])
def train():
    assert not (base/"voice-lock.json").exists()
    rows,y=load("dev");assert len(y)==320
    scores=[]
    for duration in modes:
        for threshold in c["scoreCuts"]:
            for confirm in c["strides"]:
                p=dict(windowMs=duration,count=confirm,cut=threshold)
                metrics=[evaluate(y,np.array([bool(predict(r,j,p)) for r in rows])) for j in [0,1]]
                worstFP=max(t["fpr"] for t in metrics);pmin=min(t["precision"] for t in metrics);rmin=min(t["recall"] for t in metrics)
                rank=[int(worstFP<=.05),int(pmin>=.90),rmin,sum(t["recall"] for t in metrics),pmin,-worstFP,-duration,-confirm]
                scores.append(dict(params=p,metrics=metrics,rank=rank))
    best=max(scores,key=lambda v:v["rank"]);store("voice-grid.json",scores)
    store("voice-lock.json",dict(chosen=best,files={f:digest(f) for f in [*basefiles,"voice-grid.json"]}))
    store(engine/"activity-policy.json",best["params"]);print(best)

def contrast(truth,trial,prior):
    prior=(prior==truth).astype(int);trial=(trial==truth).astype(int)
    d=trial-prior;rng=np.random.default_rng(cfg["seed"]);draw=np.zeros(cfg["bootstrap"])
    for k in np.unique(truth):
        v=d[truth==k];draw+=v[rng.integers(len(v),size=(len(draw),len(v)))].sum(1)
    return dict(gain=int((d==1).sum()),loss=int((d==-1).sum()),net=int(d.sum()),ci=np.percentile(draw,[2.5,97.5]).tolist())

def score(part):
    lock=read("voice-lock.json");params=lock["chosen"]["params"]
    assert params==read(engine/"activity-policy.json")
    for key,h in lock["files"].items():assert digest(key)==h,key
    rows,y=load(part);lookup=[load("dev")[0]]
    if part=="new":
        for k in ["fresh","retained","eval"]:
            folder="p0" if k=="eval" else "live-advisors"
            with np.load(base.parent/folder/(k+"-features.npz"),allow_pickle=False) as z:lookup.append(json.loads(str(z["meta"])))
    for key in ["source","sha","key"]:assert not {r[key] for v in lookup for r in v}&{r[key] for r in rows}
    out=dict(part=part,n=len(rows),distribution=np.bincount(y,minlength=5),source=digest(part+"-local.json.gz"),lock=digest("voice-lock.json"))
    for j,cond in enumerate(["clean","noise"]):
        old=np.array([r["conditions"][j]["baseline"] for r in rows])
        detected=np.array([bool(predict(r,j,params)) for r in rows])
        rescued=np.where((old==4)&detected,3,old)
        if part=="fresh":
            m=np.zeros((5,5),int);np.add.at(m,(y,old),1)
            assert np.array_equal(m,read("../live-advisors/fresh-voice.json")[cond]["temporal"]["matrix"])
        out[cond]=dict(prior=evaluate(y,old==3),local=evaluate(y,detected),rescue=evaluate(y,rescued==3),
            standalone=contrast(y==3,detected,old==3),added=contrast(y,rescued,old),
            oldUnknownAll=int((old[y==4]!=4).sum()),rescuedUnknownAll=int((rescued[y==4]!=4).sum()),
            fusedTotal=int((rescued==y).sum()),priorTotal=int((old==y).sum()),
            recoverable=int(((y==3)&(old==4)&detected).sum()),alreadyKnown=int(((y==3)&(old!=4)&(old!=3)&detected).sum()))
        t=out[cond];print(part,cond,t["prior"]["hit"],t["local"],t["standalone"],t["added"])
    store(part+"-voice.json",out)

if __name__=="__main__":
    for item in sys.argv[1:]:
        if item=="fit":train()
        elif item in ("fresh","new"):score(item)
        else:raise ValueError(item)
