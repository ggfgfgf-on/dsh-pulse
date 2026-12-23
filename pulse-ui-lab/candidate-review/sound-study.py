"""Five-fold development selection; never load the secondary corpus in fit mode."""
import sys,itertools
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from metrics import base,cfg,read,sha,save,freeze,verify,np,rnd,json
from threadpoolctl import threadpool_limits
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedKFold
import scipy.special as sp
sys.path.insert(0,str(base.parent/"p0"))
from sound import get,report,CLASSES
plan=cfg["sound"]

def scale(parts):return np.repeat(parts,[1024,1024,521,23])
def predict(p,t):
    k=p.argmax(-1);return np.where(p.max(-1)>=np.asarray([*t,1.01])[k],k,4)
def train(x,y,c):
    m=LogisticRegression(C=c,class_weight="balanced",max_iter=1200)
    return m.fit(x.reshape(-1,x.shape[-1]),np.repeat(y,2))

def select(prob,y):
    # Precompute precision, recall and unknown-FP contribution of each label/threshold.
    T=plan["thresholds"];choices=np.array(list(itertools.product(range(len(T)),repeat=4)))
    marks=np.zeros((4,len(T),2,3));ids=prob.argmax(-1);maxima=prob.max(-1)
    for k in range(4):
        for j,t in enumerate(T):
            accepted=(ids==k)&(maxima>=t);tp=accepted[y==k].sum(0)
            marks[k,j,:,0]=tp/np.maximum(1,accepted.sum(0));marks[k,j,:,1]=tp/(y==k).sum()
            marks[k,j,:,2]=accepted[y==4].sum(0)
    table=marks[np.arange(4)[None,:],choices]
    unknown=table[:,:,:,2].sum(1).max(1)/(y==4).sum()
    minpr=table[:,:,:,0].min((1,2));minrec=table[:,:,:,1].min((1,2))
    f1=2*table[:,:,:,0]*table[:,:,:,1]/np.maximum(1e-12,table[:,:,:,:2].sum(-1))
    mean=f1.mean((1,2));weakest=np.minimum(minpr,minrec)
    rank=np.lexsort((-unknown,mean,weakest,minpr>=.90,unknown<=.05))[-1]
    key=(bool(unknown[rank]<=.05),bool(minpr[rank]>=.9),rnd(weakest[rank]),rnd(mean[rank]),-rnd(unknown[rank]))
    return key,[T[i] for i in choices[rank]]

def fit():
    assert not (base/"sound-lock.json").exists()
    X,y,meta,model,hash0=get("dev");assert hash0==read("../p0/sound-lock.json")["dev"]
    assert len(set(r["source"] for r in meta))==len(y)==320
    folds=list(StratifiedKFold(5,shuffle=True,random_state=plan["seed"]).split(X,y))
    scores=[]
    with threadpool_limits(limits=1):
        for parts,c in itertools.product(plan["features"],plan["C"]):
            x=X*scale(parts);p=np.empty((len(y),2,5))
            for tr,va in folds:
                m=train(x[tr],y[tr],c);p[va]=sp.softmax(x[va]@m.coef_.T+m.intercept_,axis=-1)
            key,t=select(p,y);scores.append(dict(blocks=parts,C=c,thresholds=t,selection=key))
        best=max(scores,key=lambda z:(z["selection"],-z["C"]))
        weights=scale(best["blocks"]);final=train(X*weights,y,best["C"])
    with (base/"head.npz").open("xb") as f:np.savez_compressed(f,W=final.coef_*weights,b=final.intercept_)
    save("sound-dev.json",dict(best=best,candidates=scores,counts=np.bincount(y)))
    freeze("sound",["sound-study.py","fresh.py","head.npz","sound-dev.json","../p0/dev-features.npz",
        "../p0/sound.py","../p0/extract.py","../p0/corpus.py","../p0/sound04.npz","../field-integration/sound-thresholds.json",
        "../../dsh-pulse/authoring/sense/audio_model.py","../../dsh-pulse/authoring/sense/acoustic_profile.py"])
    print(best)

def contrast(a,b,y):
    win=(a==y)&(b!=y);loss=(a!=y)&(b==y);delta=win.astype(int)-loss.astype(int)
    rng=np.random.default_rng(cfg["ciSeed"]);samples=np.zeros(cfg["bootstrap"])
    for k in np.unique(y):
        arr=delta[y==k];samples+=arr[rng.integers(len(arr),size=(len(samples),len(arr)))].sum(1)
    return dict(win=int(win.sum()),loss=int(loss.sum()),net=int(delta.sum()),ci95=np.percentile(samples,[2.5,97.5]).tolist(),
                winByClass=np.bincount(y[win],minlength=5),lossByClass=np.bincount(y[loss],minlength=5))

def evaluate(split):
    seal=verify("sound")
    if split=="old":
        X,y,rows,model,h=get("eval");assert h==read("../p0/sound-score.json")["split"]
    else:
        with np.load(base/"fresh.npz",allow_pickle=False) as d:
            X=d["x"];rows=json.loads(str(d["meta"]));y=np.array([CLASSES.index(r["label"]) for r in rows]);assert str(d["seal"])==seal
        h=sha("fresh.npz")
    other=get("dev")[2]+(get("eval")[2] if split=="fresh" else [])
    for k in ["key","sha","source"]:
        assert len({r[k] for r in rows})==len(y) and not ({r[k] for r in rows}&{r[k] for r in other})
    def prob(path):
        with np.load(path,allow_pickle=False) as f:return sp.softmax(X@f["W"].T+f["b"],axis=-1)
    a=prob(base.parent/"p0/sound04.npz");b=prob(base/"head.npz")
    aliases={**{k:i for i,k in enumerate(CLASSES)},"beep":2}
    values={"lab03":np.array([[aliases[r[k]] for k in ("baseline","baselineNoise")] for r in rows]),
            "sound04":predict(a,[.75]*4),"v15":predict(a,read("../field-integration/sound-thresholds.json")["thresholds"]),
            "v17":predict(b,read("sound-dev.json")["best"]["thresholds"])}
    counts=np.bincount(y,minlength=5);out=dict(split=split,seal=seal,data=h,counts=counts,n=len(y),classes=CLASSES)
    for j,noise in enumerate(("clean","noise")):
        stats={}
        for name,both in values.items():
            v=both[:,j];s=report(y,v);s["correct"]=int((v==y).sum())
            s["unique"]=int(np.logical_and.reduce([v==y]+[u[:,j]!=y for k,u in values.items() if k!=name]).sum())
            s["vsLab"]=contrast(v,values["lab03"][:,j],y);s["vs15"]=contrast(v,values["v15"][:,j],y)
            s["recallShortfall"]=[max(0,int(np.ceil(nt*.9))-s["matrix"][i][i]) for i,nt in enumerate(counts[:4])]
            s["fpExcess"]=max(0,int(counts[4]-s["matrix"][4][4]-np.floor(counts[4]*.05)))
            stats[name]=s
        union=np.stack([v[:,j]==y for v in values.values()]).any(0)
        out[noise]=dict(scores=stats,anyCorrect=np.bincount(y[union],minlength=5),none=int((~union).sum()))
        print(split,noise,counts.tolist(),{k:(s["correct"],s["unknownError"],s["passed"]) for k,s in stats.items()})
    save("sound-"+split+".json",out)

if __name__=="__main__":
    for mode in sys.argv[1:]:
        assert mode in ("fit","old","fresh")
        if mode=="fit":fit()
        else:evaluate(mode)
