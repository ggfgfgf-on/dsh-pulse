"""Controlled speech head. Abstain unless supported by a development-only threshold."""
import json,sys,hashlib
from pathlib import Path
import numpy as np
from scipy.special import expit,softmax
from sklearn.model_selection import StratifiedKFold
from sklearn.linear_model import LogisticRegression
from threadpoolctl import threadpool_limits
base=Path(__file__).resolve().parent;prior=base.parent/"candidate-review"
cfg=json.loads((base/"plan.json").read_bytes());plan=cfg["sound"]
classes=["alarm","knock","notification","speech","unknown"]
files=["plan.json","PROTOCOL.zh.md","temporal.py","audio-inputs.py","voice.py","dev-features.npz","../candidate-review/head.npz",
       "../candidate-review/sound-dev.json","../p0/sound04.npz","../field-integration/sound-thresholds.json","../p0/corpus.py","../p0/extract.py"]
def sha(n):return hashlib.sha256((base/n).read_bytes()).hexdigest()
def read(n):return json.loads((base/n).read_bytes())
def store(path,d):
    text=json.dumps(d,allow_nan=False,indent=2,default=lambda a:a.tolist())
    if (base/path).exists():assert read(path)==json.loads(text)
    else:
        with (base/path).open("x") as f:f.write(text)

def get(part):
    with np.load(base/(part+"-features.npz"),allow_pickle=False) as z:
        meta=json.loads(str(z["meta"]));y=np.array([classes.index(r["label"]) for r in meta])
        inputs={k:z[k].astype(float) for k in plan["modes"]}
        assert all(v.shape[:2]==(len(y),2) and np.isfinite(v).all() for v in inputs.values())
        assert len({r["source"] for r in meta})==len(y)
        return meta,y,inputs

def fixed(x,path,cut):
    with np.load(path,allow_pickle=False) as w:
        p=softmax(x@w["W"].T+w["b"],axis=-1)
    k=p.argmax(-1);return np.where(p.max(-1)>=np.asarray([*cut,1.01])[k],k,4)

def classify(x):return fixed(x,prior/"head.npz",read("../candidate-review/sound-dev.json")["best"]["thresholds"])

def train(feat,rows,y,c,mode):
    blocks=[];mean=[];std=[]
    for k in plan["modes"]:
        z=feat[k][rows].reshape(len(rows)*2,-1)
        if k=="pooled":mu=np.zeros(z.shape[1]);scale=np.ones(z.shape[1])
        else:mu=z.mean(0);scale=np.maximum(.03,z.std(0))*np.sqrt(z.shape[1])
        mean.extend(mu);std.extend(scale);blocks.append((z-mu)/scale)
        if k==mode:break
    reg=LogisticRegression(C=c,class_weight="balanced",max_iter=700)
    reg.fit(np.column_stack(blocks),np.repeat(y[rows]==3,2))
    W=reg.coef_[0]/np.array(std);return W,float(reg.intercept_[0]-np.dot(W,mean))

def features(feat,mode):return np.concatenate([feat[k] for k in plan["modes"][:plan["modes"].index(mode)+1]],axis=2)
def decide(prob,cut,old):
    # A rescue-only branch cannot overwrite an existing non-speech classification.
    return np.where((old==4)&(prob>=cut),3,old)

def select():
    assert not (base/"voice-lock.json").exists();_,y,x=get("dev")
    assert len(y)==320
    folds=list(StratifiedKFold(5,shuffle=True,random_state=plan["seed"]).split(x["pooled"],y))
    ranking={};chosen={};weights={}
    # Rank the binary branch directly on out-of-fold predictions, without using the old model’s eligibility mask.
    for mode in plan["modes"]:
        X=features(x,mode);ranking[mode]=[]
        for c in plan["strength"]:
            vals=np.zeros((len(y),2))
            for learn,valid in folds:
                w,b=train(x,learn,y,c,mode);vals[valid]=expit(X[valid]@w+b)
            for cut in plan["thresholds"]:
                out=vals>=cut;tp=out[y==3].sum(0);p=tp/np.maximum(1,out.sum(0));r=tp/(y==3).sum()
                fp=out[y==4].mean(0);f1=2*p*r/np.maximum(1e-12,p+r)
                key=[int(fp.max()<=.05),int(p.min()>=.9),float(f1.min()),float(f1.mean()),-float(fp.max()),-c]
                ranking[mode].append(dict(strength=c,threshold=cut,key=key,recall=r,precision=p,falsePositive=fp))
        best=max(ranking[mode],key=lambda s:s["key"]);chosen[mode]=best
        w,b=train(x,np.arange(len(y)),y,best["strength"],mode);weights[mode]=w;weights[mode+"_b"]=b
    with (base/"voice-weights.npz").open("xb") as f:np.savez_compressed(f,**weights)
    store("voice-grid.json",ranking)
    store("voice-lock.json",dict(chosen=chosen,hashes={n:sha(n) for n in files+["voice-grid.json","voice-weights.npz"]}))
    print([(k,t["strength"],t["threshold"],t["recall"].tolist(),t["precision"].tolist()) for k,t in chosen.items()])

def cohort(d,k):
    use=d==k;return int(use.sum())
def counts(v,y):
    m=np.zeros((5,5),int);np.add.at(m,(y,v),1);hit=int(m[3,3]);pred=int(m[:,3].sum())
    return dict(correct=int(np.trace(m)),matrix=m,voice=hit,called=pred,precision=round(hit/max(1,pred),6),
                recall=round(hit/cohort(y,3),6),unknownFP=cohort(y,4)-int(m[4,4]))

def delta(x,a,y):
    d=(x==y).astype(int)-(a==y).astype(int);rng=np.random.default_rng(cfg["confidence"]["seed"]);draw=cfg["confidence"]["draws"]
    boot=np.zeros(draw)
    for k in np.unique(y):
        z=d[y==k];boot+=z[rng.integers(len(z),size=(draw,len(z)))].sum(1)
    return dict(gain=cohort(d,1),loss=cohort(d,-1),net=int(d.sum()),ci=np.percentile(boot,[2.5,97.5]).tolist())

def assess(part):
    lock=read("voice-lock.json")
    for n,v in lock["hashes"].items():assert sha(n)==v,n
    meta,y,x=get(part);previous=get("dev")[0];X=x["pooled"];old=classify(X)
    if part=="fresh":
        previous+=get("retained")[0]
        with np.load(base.parent/"p0/eval-features.npz",allow_pickle=False) as src:previous+=json.loads(str(src["meta"]))
    for k in ("key","source","sha"):assert not {r[k] for r in meta}&{r[k] for r in previous}
    if part=="retained":
        orig=[]
        for n in ["fresh.npz","completed-items.npz"]:
            with np.load(prior/n,allow_pickle=False) as s:orig.extend(json.loads(str(s["meta"])))
        assert [r["sha"] for r in orig]==[r["sha"] for r in meta]
        mapping={**{c:i for i,c in enumerate(classes)},"beep":2}
        lab=np.array([[mapping[r[k]] for k in ("baseline","baselineNoise")] for r in orig])
        v15=fixed(X,base.parent/"p0/sound04.npz",read("../field-integration/sound-thresholds.json")["thresholds"])
        raw=fixed(X,base.parent/"p0/sound04.npz",[.75]*4)
    probability={}
    with np.load(base/"voice-weights.npz",allow_pickle=False) as net:
        for mode in plan["modes"]:probability[mode]=expit(features(x,mode)@net[mode]+float(net[mode+"_b"]))
    results=dict(split=part,stamp=sha(part+"-features.npz"),lock=sha("voice-lock.json"),n=len(y),classes=classes,distribution=np.bincount(y,minlength=5))
    for j,name in enumerate(("clean","noise")):
        priorGuess=old[:,j];scores={"v17":counts(priorGuess,y)};guess={}
        if part=="retained":
            missed=(y==3)&np.logical_and.reduce([v[:,j]!=3 for v in (old,lab,v15,raw)])
            assert int(missed.sum())==(23 if j==0 else 22)
            assert scores["v17"]["correct"]==(150 if j==0 else 136)
        for mode in plan["modes"]:
            prob=probability[mode][:,j];v=decide(prob,lock["chosen"][mode]["threshold"],priorGuess);guess[mode]=v
            stats=counts(v,y);stats["vs17"]=delta(v,priorGuess,y);stats["vsPooled"]=delta(v,guess["pooled"],y)
            assert np.all(v[priorGuess!=4]==priorGuess[priorGuess!=4])
            if mode=="temporal":stats["vsLevel"]=delta(v,guess["level"],y)
            if part=="retained":stats["rescued"]=int((v[missed]==3).sum())
            scores[mode]=stats
        results[name]=scores
        print(part,name,[(k,s["voice"],s["unknownFP"],s["correct"],s.get("rescued")) for k,s in scores.items()])
    store(part+"-voice.json",results)

if __name__=="__main__":
    with threadpool_limits(limits=1):
        for mode in sys.argv[1:]:
            if mode=="fit":select()
            elif mode in ("retained","fresh"):assess(mode)
            else:raise ValueError(mode)
