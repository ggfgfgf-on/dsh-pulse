"""Development-only background calibration and paired out-of-group checks."""
import sys,json,gzip,hashlib,collections
from pathlib import Path
import numpy as np
base=Path(__file__).resolve().parent;engine=base.parents[1]/"dsh-pulse/authoring/sense"
sys.path.insert(0,str(engine))
from frame_activity import spans,agree
cfg=json.loads((base/"plan.json").read_bytes());c=cfg["audio"];modes=["clean",*c["noises"]]
def sha(file):return hashlib.sha256((base/file).read_bytes()).hexdigest()
def read(file):return json.loads((base/file).read_bytes())
def save(name,data):
    file=base/name;raw=json.dumps(data,allow_nan=False,indent=2,default=lambda v:v.tolist())+"\n"
    if file.exists():assert read(name)==json.loads(raw),name
    else:
        with file.open("x",encoding="utf8",newline="\n") as f:f.write(raw)
def load(part):
    d=json.loads(gzip.decompress((base/(part+"-local.json.gz")).read_bytes()));assert d["part"]==part
    for k in ("source","key","sha"):assert len(d["rows"])==len(set(r[k] for r in d["rows"]))
    return d["rows"]
def predict(records,j,p):
    y=np.array([r["label"]=="speech" for r in records]);u=np.array([r["label"]=="unknown" for r in records])
    seq=[r["conditions"][j] for r in records];runs=[spans(s["vad"][p["mode"]-1],p["run"]) for s in seq]
    local=np.array([any(x[2]>=.6 for x in s["segments"]) for s in seq])
    union=local|np.array([any(min(a,b)>=.34 for a,b in zip(s["filtered"],s["filtered"][1:])) for s in seq])
    detect=np.array([bool(r) for r in runs])
    weak=np.array([bool(agree(r,s["segments"],p["weak"])) for s,r in zip(seq,runs)])
    rawRuns=[spans(s["raw"],15) for s in seq]
    paired=local|np.array([bool(agree(r,s["segments"],.34)) for s,r in zip(seq,rawRuns)])
    return y,u,dict(original=local,union=union,raw=np.array([bool(r) for r in rawRuns]),paired=paired,cleanVAD=detect,supported=local|weak)
def stats(y,u,a):
    hit=int(a[y].sum());bad=int(a[u].sum());pos=int(y.sum());neg=int(u.sum())
    return dict(voice=pos,unknown=neg,hit=hit,fp=bad,precision=hit/max(1,int(a.sum())),recall=hit/pos,fpr=bad/neg,correct=int((y==a).sum()))
def fit():
    rows=load("dev");assert len(rows)==176;grid=[]
    for mode in c["modes"]:
        for interval in c["runs"]:
            for threshold in c["weak"]:
                settings=dict(mode=mode,run=interval,weak=threshold);quality={}
                for j,kind in enumerate(modes):
                    y,u,a=predict(rows,j,settings);quality[kind]=stats(y,u,a["supported"])
                values=list(quality.values());worst=max(k["fpr"] for k in values);prec=min(k["precision"] for k in values)
                rank=[int(worst<=.05),int(prec>=.9),min(k["recall"] for k in values[1:]),sum(k["recall"] for k in values),prec,-worst]
                grid.append(dict(params=settings,rank=rank,scores=quality))
    best=max(grid,key=lambda s:s["rank"]);save("voice-dev.json",grid);save(engine/"floor-policy.json",best["params"])
    files=["plan.json","PROTOCOL.zh.md","voice.py","noise.py","audio-fetch.py","dev-local.json.gz","voice-dev.json","../p0/corpus.py",
       *["../../dsh-pulse/authoring/sense/"+n for n in ("frame_activity.py","floor-policy.json","steady_floor.py","activity.py","enhance.py","audio_model.py")]]
    save("voice-lock.json",dict(selection=best,files={n:sha(n) for n in files}));print(best)
def delta(y,a,b):
    d=(a==y).astype(int)-(b==y).astype(int);rng=np.random.default_rng(cfg["seed"]);draws=np.zeros(cfg["draws"])
    for k in (True,False):
        z=d[y==k];draws+=z[rng.integers(len(z),size=(len(draws),len(z)))].sum(1)
    return dict(win=int((d==1).sum()),loss=int((d==-1).sum()),net=int(d.sum()),ci=np.percentile(draws,[2.5,97.5]).round(4).tolist())
def evaluate():
    lock=read("voice-lock.json");params=lock["selection"]["params"]
    for n,want in lock["files"].items():assert sha(n)==want,n
    rows=load("new");old=load("dev")
    for parent,filename in [("continuous-evidence","new"),("object-feedback","new"),("object-feedback","check"),("auto-observe","new"),("feedback-loop","new")]:
        old+=json.loads(gzip.decompress((base.parent/parent/(filename+"-local.json.gz")).read_bytes()))["rows"]
    for key in ("key","sha","source"):assert not {v[key] for v in old}&{v[key] for v in rows}
    assert len(rows)==224 and collections.Counter((r["batch"],r["label"]) for r in rows)==collections.Counter({(k,m):56 for k in range(2) for m in ["speech","unknown"]})
    result=dict(source=sha("new-local.json.gz"),params=params,n=len(rows))
    for batch,part in enumerate(("first","second")):
        trial=[r for r in rows if r["batch"]==batch];result[part]={}
        for j,kind in enumerate(modes):
            y,u,a=predict(trial,j,params);s={k:stats(y,u,v) for k,v in a.items()}
            for arm in ("original","union","paired"):s["vs"+arm]=delta(y,a["supported"],a[arm])
            result[part][kind]=s;print(part,kind,[(k,s[k]["hit"],s[k]["fp"]) for k in a])
    save("voice.json",result)
if __name__=="__main__":
    if sys.argv[1:]==["fit"]:fit()
    else:evaluate()
