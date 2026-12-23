import sys
from pathlib import Path
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from voice import engine,sha,save,load,read,stats,delta,predict,modes,np
from agreement import overlap_support
c=read("confirmation.json")
def compare(rows,j,params):
    y,u,arms=predict(rows,j,read("voice-lock.json")["chosen"]["params"])
    flag=np.array([overlap_support(*r["conditions"][j],params) for r in rows])
    arms["confirmed"]=arms["original"]|flag;assert np.all(arms["confirmed"]<=arms["union"])
    return y,u,arms
def fit():
    training=load("dev");candidates=[]
    for minimum in c["thresholds"]:
        for count in c["persistent"]:
            params=dict(minimum=minimum,count=count);measures=[]
            for j,mode in enumerate(modes):
                y,u,arms=compare(training,j,params);measures.append(stats(y,u,arms["confirmed"]))
            fpr=max(t["fpr"] for t in measures);prec=min(t["precision"] for t in measures)
            rank=[int(fpr<=c["maxFP"]),int(prec>=c["minPrecision"]),min(t["hit"] for t in measures[1:]),sum(t["hit"] for t in measures),prec,-fpr]
            candidates.append(dict(params=params,rank=rank,metrics=measures))
    win=max(candidates,key=lambda t:t["rank"]);save("confirmation-dev.json",candidates);save(engine/"agreement.json",win["params"])
    files=["confirmation.json","CONFIRMATION.zh.md","confirmation-dev.json","confirm.py","extra-fetch.py","voice.py","voice-lock.json","dev-local.json.gz","new-local.json.gz",
           "../../dsh-pulse/authoring/sense/agreement.py","../../dsh-pulse/authoring/sense/agreement.json"]
    save("confirmation-lock.json",dict(win=win,files={s:sha(s) for s in files}));print(win)
def evaluate():
    choice=read("confirmation-lock.json")
    for s,h in choice["files"].items():assert sha(s)==h,s
    rows=load("check");prior=load("dev")+load("new")
    for k in ["key","source","sha"]:assert not {r[k] for r in rows}&{r[k] for r in prior}
    out=dict(selected=choice["win"]["params"],source=sha("check-local.json.gz"))
    for i,part in enumerate(("first","second")):
        subset=[r for r in rows if r["batch"]==i];measures={};a=[];b=[]
        for j,mode in enumerate(modes):
            y,u,arms=compare(subset,j,out["selected"]);s={k:stats(y,u,v) for k,v in arms.items()}
            s["vsBase"]=delta(y,arms["confirmed"],arms["original"]);s["vsUnion"]=delta(y,arms["confirmed"],arms["union"])
            a.append(arms["confirmed"]==y);b.append(arms["union"]==y);measures[mode]=s
            print(part,mode,[(k,s[k]["hit"],s[k]["fp"]) for k in ["original","union","confirmed"]])
        diff=np.mean(a,0)-np.mean(b,0);rng=np.random.default_rng(210532);draw=np.zeros(5000)
        for k in (True,False):
            z=diff[y==k];draw+=z[rng.integers(len(z),size=(5000,len(z)))].sum(1)
        ci=np.percentile(draw,[2.5,97.5]);upper=max(z["confirmed"]["fpr"] for z in measures.values())
        out[part]=dict(metrics=measures,net=float(diff.sum()),ci=ci.tolist(),gate=bool(ci[0]>0 and upper<=.05))
    save("confirmation-results.json",out)
if __name__=="__main__":
    if sys.argv[1:]==["fit"]:fit()
    else:evaluate()
