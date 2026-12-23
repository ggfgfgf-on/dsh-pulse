"""CPU classifier, locked from development inputs alone. Do not retune against eval."""
from pathlib import Path
import json
import sys
import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import f1_score
from sklearn.model_selection import StratifiedKFold

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from corpus import CLASSES,sha


def get(split):
    path=base/(split+"-features.npz")
    with np.load(path,allow_pickle=False) as z:
        x=z["x"];meta=json.loads(str(z["meta"]));model=str(z["model"])
    assert x.shape==(len(meta),2,2592) and np.isfinite(x).all(),x.shape
    assert len({m["key"] for m in meta})==len(meta)
    y=np.array([CLASSES.index(r["label"]) for r in meta])
    return x,y,meta,model,sha(path.read_bytes())


def sources():
    names=("corpus.py","extract.py","sound.py","SOUND_PROTOCOL.zh.md")
    return {k:sha((base/k).read_bytes()) for k in names}


def classify(prob,threshold):
    return np.where(prob.max(axis=1)>=threshold,prob.argmax(axis=1),4)


def train():
    X,y,rows,model,data=get("dev")
    taken=set();idx=[]
    for i,r in enumerate(rows):
        if r["sha"] in taken:continue
        idx.append(i);taken.add(r["sha"])
    X=X[idx];y=y[idx]
    splits=list(StratifiedKFold(5,shuffle=True,random_state=467113).split(X,y))
    def fit(c,x,y):
        reg=LogisticRegression(C=c,class_weight="balanced",max_iter=900,solver="lbfgs")
        reg.fit(x.reshape(-1,x.shape[2]),y.repeat(2));return reg
    candidates=[]
    for c in (1,5,25):
        pred=np.zeros((len(y),2,5))
        for tr,va in splits:
            reg=fit(c,X[tr],y[tr])
            pred[va]=reg.predict_proba(X[va].reshape(-1,X.shape[2])).reshape(-1,2,5)
        for t in (.35,.45,.55,.65,.75,.85):
            p=classify(pred.reshape(-1,5),t);truth=y.repeat(2)
            wrong=float((p[truth==4]!=4).mean())
            f=float(f1_score(truth,p,labels=range(4),average="macro"))
            candidates.append(dict(c=c,threshold=t,unknownError=wrong,macroF1=f))
    best=max(candidates,key=lambda v:(v["unknownError"]<=.05,v["macroF1"]-max(0,v["unknownError"]-.05),-v["c"]))
    bestModel=fit(best["c"],X,y)
    path=base/"sound04.npz"
    with path.open("xb") as f:np.savez_compressed(f,W=bestModel.coef_,b=bestModel.intercept_,labels=CLASSES,threshold=best["threshold"])
    lock=dict(chosen=best,settings=candidates,model=model,dev=data,weights=sha(path.read_bytes()),sources=sources(),n=len(y))
    with (base/"sound-lock.json").open("x") as f:json.dump(lock,f,indent=2)
    print("locked",best,len(y),lock["weights"])


def report(y,p):
    m=np.zeros((5,5),dtype=int)
    for a,b in zip(y,p,strict=True):m[a,b]+=1
    stats={}
    for i,key in enumerate(CLASSES):
        stats[key]=dict(n=int(m[i].sum()),hit=int(m[i,i]),predicted=int(m[:,i].sum()),
                        recall=round(float(m[i,i]/max(1,m[i].sum())),4),
                        precision=round(float(m[i,i]/max(1,m[:,i].sum())),4))
    wrong=round(float(m[4,:4].sum()/max(1,m[4].sum())),4)
    ok=wrong<=.05 and all(stats[k]["n"]>=50 and min(stats[k]["recall"],stats[k]["precision"])>=.90 for k in CLASSES[:4])
    return dict(matrix=m.tolist(),byClass=stats,unknownError=wrong,passed=ok)


def score():
    lock=json.loads((base/"sound-lock.json").read_text())
    assert lock["sources"]==sources()
    path=base/"sound04.npz"
    assert lock["weights"]==sha(path.read_bytes())
    _,_,dev,devModel,devHash=get("dev");assert lock["dev"]==devHash
    X,y,rows,model,data=get("eval");assert model==lock["model"]==devModel
    seen={k:set(r[k] for r in dev) for k in ("sha","key","source")}
    keep=[];excluded=[]
    for i,row in enumerate(rows):
        if any(row[k] in vals for k,vals in seen.items()):excluded.append(row["key"]);continue
        for k,vals in seen.items():vals.add(row[k])
        keep.append(i)
    with np.load(path,allow_pickle=False) as f:
        assert list(f["labels"])==CLASSES and float(f["threshold"])==lock["chosen"]["threshold"]
        logits=X[keep]@f["W"].T+f["b"]
        exp=np.exp(logits-logits.max(axis=-1,keepdims=True));prob=exp/exp.sum(axis=-1,keepdims=True)
        estimates=classify(prob.reshape(-1,5),float(f["threshold"])).reshape(-1,2)
    legacy={**{k:i for i,k in enumerate(CLASSES)},"beep":2}
    prior=np.array([[legacy[rows[i][k]] for k in ("baseline","baselineNoise")] for i in keep])
    out=dict(locked=lock["weights"],split=data,n=len(keep),excluded=excluded,order=CLASSES)
    for j,k in enumerate(["clean","noisy12dB"]):
        out[k]=dict(candidate=report(y[keep],estimates[:,j]),lab03=report(y[keep],prior[:,j]))
    out["cases"]=[dict(key=rows[i]["key"],target=rows[i]["label"],sha=rows[i]["sha"],
                       candidate=[CLASSES[p] for p in estimates[j]],lab03=[CLASSES[p] for p in prior[j]]) for j,i in enumerate(keep)]
    dest=base/"sound-score.json"
    if dest.exists():assert json.loads(dest.read_text())==out
    else:
        with dest.open("x") as f:json.dump(out,f,indent=2)
    for k in ("clean","noisy12dB"):print(k,out[k]["candidate"]["byClass"],out[k]["lab03"]["matrix"])
    print("n",len(keep),"excluded",len(excluded))


if __name__=="__main__":
    {"train":train,"score":score}[sys.argv[1]]()
