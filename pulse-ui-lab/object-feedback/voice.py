"""Development-only background calibration and paired out-of-group checks."""
import sys,json,gzip,hashlib,collections
from pathlib import Path
import numpy as np
base=Path(__file__).resolve().parent;engine=base.parents[1]/"dsh-pulse/authoring/sense"
sys.path.insert(0,str(engine))
from noise_gate import supported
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
def predict(records,j,options):
    y=np.array([r["label"]=="speech" for r in records]);u=np.array([r["label"]=="unknown" for r in records])
    seq=[r["conditions"][j] for r in records]
    original=np.array([max(x)>=.60 for _,x,_ in seq])
    boosted=np.array([any(min(a,b)>=.34 for a,b in zip(s,s[1:])) for _,_,s in seq])
    gate=np.array([supported(q,s,options) for q,_,s in seq])
    assert not (gate&~boosted).any()
    return y,u,dict(original=original,union=original|boosted,adaptive=original|gate)
def stats(y,u,a):
    hit=int(a[y].sum());bad=int(a[u].sum());pos=int(y.sum());neg=int(u.sum())
    return dict(voice=pos,unknown=neg,hit=hit,fp=bad,precision=hit/max(1,int(a.sum())),recall=hit/pos,fpr=bad/neg,correct=int((y==a).sum()))
def fit():
    rows=load("dev");assert len(rows)==176;search=[]
    for cut in c["cuts"]:
        for votes in c["votes"]:
            for guard in c["guard"]:
                p=dict(cut=cut,votes=votes,guard=guard);results={}
                for j,mode in enumerate(modes):
                    y,u,arms=predict(rows,j,p);results[mode]=stats(y,u,arms["adaptive"])
                metrics=list(results.values());bad=max(d["fpr"] for d in metrics);prec=min(d["precision"] for d in metrics)
                worst=min(d["recall"] for d in metrics[1:]);total=sum(d["recall"] for d in metrics)
                rank=[int(bad<=.05),int(prec>=.90),worst,total,prec,-bad,-guard]
                search.append(dict(params=p,stats=results,rank=rank))
    best=max(search,key=lambda v:v["rank"]);save("voice-dev.json",search);save(engine/"noise-policy.json",best["params"])
    files=["plan.json","PROTOCOL.zh.md","voice.py","noise.py","audio-fetch.py","dev-local.json.gz","voice-dev.json","../p0/corpus.py",
           *["../../dsh-pulse/authoring/sense/"+s for s in ("activity.py","audio_model.py","enhance-policy.json","enhance.py","noise-policy.json","noise_gate.py","edges.py")]]
    save("voice-lock.json",dict(chosen=best,files={s:sha(s) for s in files}));print(best)
def delta(y,a,b):
    d=(a==y).astype(int)-(b==y).astype(int);rng=np.random.default_rng(cfg["seed"]);draws=np.zeros(cfg["draws"])
    for k in (True,False):
        z=d[y==k];draws+=z[rng.integers(len(z),size=(len(draws),len(z)))].sum(1)
    return dict(win=int((d==1).sum()),loss=int((d==-1).sum()),net=int(d.sum()),ci=np.percentile(draws,[2.5,97.5]).round(4).tolist())
def evaluate():
    locked=read("voice-lock.json");opt=locked["chosen"]["params"]
    for name,h in locked["files"].items():assert sha(name)==h,name
    trials=load("new");prior=load("dev")
    for part in ("auto-observe","feedback-loop"):prior+=json.loads(gzip.decompress((base.parent/part/"new-local.json.gz").read_bytes()))["rows"]
    for key in ("key","source","sha"):assert not {v[key] for v in prior}&{v[key] for v in trials}
    out=dict(sha=sha("new-local.json.gz"),lock=sha("voice-lock.json"),params=opt)
    for batch,name in enumerate(["first","second"]):
        rows=[r for r in trials if r["batch"]==batch];out[name]={}
        for j,mode in enumerate(modes):
            y,u,arms=predict(rows,j,opt);scores={k:stats(y,u,v) for k,v in arms.items()}
            scores["vsBase"]=delta(y,arms["adaptive"],arms["original"]);scores["vsUnion"]=delta(y,arms["adaptive"],arms["union"])
            scores["kinds"]=collections.Counter(r["conditions"][j][0]["kind"] for r in rows)
            out[name][mode]=scores;print(name,mode,[(k,scores[k]["hit"],scores[k]["fp"]) for k in arms],scores["vsUnion"])
    save("voice.json",out)
if __name__=="__main__":
    if sys.argv[1:]==["fit"]:fit()
    else:evaluate()
