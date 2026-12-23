"""Choose only on known development clips; one vote sequence per recording and condition."""
import sys,json,hashlib,gzip
from pathlib import Path
import numpy as np
base=Path(__file__).resolve().parent;engine=base.parents[1]/"dsh-pulse/authoring/sense"
cfg=json.loads((base/"plan.json").read_bytes());audio=cfg["audio"];kinds=["clean",*audio["noises"]]
def digest(file):return hashlib.sha256((base/file).read_bytes()).hexdigest()
def load(name):return json.loads((base/name).read_bytes())
def save(name,data):
    file=base/name;text=json.dumps(data,indent=2,allow_nan=False,default=lambda x:x.tolist())+"\n"
    if file.exists():assert load(file)==json.loads(text),file
    else:
        with file.open("x",newline="\n") as f:f.write(text)
def examples(part):
    d=json.loads(gzip.decompress((base/(part+"-local.json.gz")).read_bytes()));assert d["part"]==part
    for k in ("key","source","sha"):assert len({r[k] for r in d["rows"]})==len(d["rows"])
    return d["rows"]
def above(values,cut,count):
    n=0
    for v in values:
        n=n+1 if v>=cut else 0
        if n>=count:return True
    return False
def classify(rows,j,p):
    y=np.array([r["label"]=="speech" for r in rows]);unknown=np.array([r["label"]=="unknown" for r in rows])
    raw=np.array([above(r["conditions"][j][0],.6,1) for r in rows])
    denoised=np.array([above(r["conditions"][j][1],p["cut"],p["votes"]) for r in rows])
    return y,unknown,dict(prior=raw,filtered=denoised,union=raw|denoised)
def score(y,u,p):
    hit=int(p[y].sum());fp=int(p[u].sum());n=int(y.sum());m=int(u.sum())
    return dict(voice=n,unknown=m,hit=hit,falsePositive=fp,precision=hit/max(1,int(p.sum())),recall=hit/n,fpr=fp/m,correct=int((p==y).sum()))
def train():
    rows=examples("dev");assert len(rows)==176;grid=[]
    for cut in audio["thresholds"]:
        for votes in audio["votes"]:
            params=dict(cut=cut,votes=votes);quality=[]
            for j in range(3):
                y,u,arms=classify(rows,j,params);quality.append(score(y,u,arms["union"]))
            worst=max(v["fpr"] for v in quality);precision=min(v["precision"] for v in quality)
            ranking=[int(worst<=.05),int(precision>=.9),min(x["recall"] for x in quality[1:]),sum(x["recall"] for x in quality),precision,-worst,-votes]
            grid.append(dict(params=params,ranking=ranking,stats=quality))
    winner=max(grid,key=lambda r:r["ranking"])
    save("dev-search.json",grid);save(engine/"enhance-policy.json",winner["params"])
    inputs=["plan.json","PROTOCOL.zh.md","audio-fetch.py","noise.py","voice.py","dev-search.json","dev-local.json.gz","../p0/corpus.py",
      *["../../dsh-pulse/authoring/sense/"+n for n in ("audio_model.py","activity.py","enhance.py","enhance-policy.json","edges.py")]]
    save("voice-lock.json",dict(winner=winner,files={f:digest(f) for f in inputs}))
    print(winner)
def difference(y,t,p):
    d=(t==y).astype(int)-(p==y).astype(int);rng=np.random.default_rng(cfg["seed"]);values=np.zeros(cfg["draws"])
    for flag in [True,False]:
        z=d[y==flag];values+=z[rng.integers(len(z),size=(len(values),len(z)))].sum(1)
    return dict(win=int((d==1).sum()),loss=int((d==-1).sum()),net=int(d.sum()),ci=np.percentile(values,[2.5,97.5]).round(4))
def held():
    lock=load("voice-lock.json");params=lock["winner"]["params"]
    for n,want in lock["files"].items():assert digest(n)==want,n
    records=examples("new");old=examples("dev")
    for k in ("key","source","sha"):assert not {r[k] for r in old}&{r[k] for r in records}
    result=dict(source=digest("new-local.json.gz"),lock=digest("voice-lock.json"),params=params)
    for group,name in enumerate(["first","second"]):
        rows=[r for r in records if r["batch"]==group];stats={}
        for j,kind in enumerate(kinds):
            y,u,arms=classify(rows,j,params);values={k:score(y,u,v) for k,v in arms.items()}
            values["pair"]=difference(y,arms["union"],arms["prior"])
            values["onlyFiltered"]=difference(y,arms["filtered"],arms["prior"])
            stats[kind]=values
            print(name,kind,[(k,values[k]["hit"],values[k]["falsePositive"]) for k in arms],values["pair"])
        result[name]=stats
    save("voice-results.json",result)
if __name__=="__main__":
    if sys.argv[1:]==["fit"]:train()
    else:held()
