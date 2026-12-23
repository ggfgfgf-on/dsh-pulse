"""Per-label abstention fixed only from out-of-fold development decisions."""
from pathlib import Path
import sys,json,hashlib,itertools
import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedKFold
from threadpoolctl import threadpool_limits

base=Path(__file__).resolve().parent;source=base.parent/"p0"
sys.path.insert(0,str(source))
from sound import get,report,CLASSES
sha=lambda file:hashlib.sha256(file.read_bytes()).hexdigest()
lock=json.loads((source/"sound-lock.json").read_bytes())
assert sha(source/"sound04.npz")==lock["weights"]
with np.load(source/"sound04.npz",allow_pickle=False) as m:
    w=m["W"];b=m["b"];fixed=float(m["threshold"])

def decide(p,threshold):
    k=np.argmax(p,axis=-1);score=p.max(axis=-1)
    return np.where(score>=np.asarray([*threshold,1])[k],k,4)

def select():
    x,y,meta,model,digest=get("dev");assert digest==lock["dev"]
    assert len(set(k["source"] for k in meta))==len(meta)
    out=np.zeros((*x.shape[:2],5))
    with threadpool_limits(limits=1):
        for train,val in StratifiedKFold(5,shuffle=True,random_state=150241).split(x,y):
            clf=LogisticRegression(C=lock["chosen"]["c"],class_weight="balanced",max_iter=900)
            clf.fit(x[train].reshape(-1,x.shape[-1]),y[train].repeat(2))
            out[val]=clf.predict_proba(x[val].reshape(-1,x.shape[-1])).reshape(-1,2,5)
    # Two views stay together; enforce the false-positive cap separately on each.
    def score(t):
        pred=decide(out,t);wrong=np.max(np.mean(pred[y==4]!=4,axis=0))
        f=[]
        for i in range(4):
            tp=(pred[y==i]==i).sum(0);called=(pred==i).sum(0);truth=(y==i).sum()
            f.extend((2*tp/(truth+called)).tolist())
        return (wrong<=.05,min(f),sum(f)/len(f),-wrong)
    choices=itertools.product([.45,.55,.65,.75,.85,.95],repeat=4)
    best=max(choices,key=score);ok,worst,avg,negative=score(best)
    return dict(thresholds=list(best),meetsUnknown=bool(ok),worstF1=worst,meanF1=avg,maxUnknown=float(-negative),
                weights=lock["weights"],development=digest,program=sha(Path(__file__)))

config=base/"sound-thresholds.json"
if __name__=="__main__":
    chosen=select()
    if not config.exists():
        with config.open("x") as f:json.dump(chosen,f,indent=2)
    assert chosen==json.loads(config.read_bytes())
    x,y,records,model,digest=get("eval");dev=get("dev")[2]
    assert len(y)==270 and digest==json.loads((source/"sound-score.json").read_bytes())["split"]
    for k in ("source","sha","key"):assert not ({r[k] for r in records}&{r[k] for r in dev})
    logit=x@w.T+b;prob=np.exp(logit-logit.max(-1,keepdims=True));prob/=prob.sum(-1,keepdims=True)
    result={"inputs":digest,"program":chosen["program"]}
    for key,t in [("frozen",[fixed]*4),("perClass",chosen["thresholds"])]:
        pred=decide(prob,t)
        result[key]={name:report(y,pred[:,j]) for j,name in enumerate(["clean","noisy12dB"])}
        print(key,t,[(name,int(np.trace(d["matrix"])),d["unknownError"],d["passed"]) for name,d in result[key].items()])
    for k,v in result["frozen"].items():assert v==json.loads((source/"sound-score.json").read_bytes())[k]["candidate"]
    out=base/"vocabulary.json"
    if out.exists():assert result==json.loads(out.read_bytes())
    else:
        with out.open("x") as f:json.dump(result,f,indent=2,allow_nan=False)
