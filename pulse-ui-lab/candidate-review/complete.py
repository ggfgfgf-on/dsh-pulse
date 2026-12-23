"""Retain the first retrieval and score only the two originally selected ranges that failed."""
import sys,runpy
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
import fresh
from metrics import np,base,read,save,verify,json,sha
from scipy.special import softmax
method=runpy.run_path(str(base/"sound-study.py"));predict=method["predict"];report=method["report"];contrast=method["contrast"]
seal=verify("sound");failed=read("fresh-sources.json")["excluded"]
assert all(reason=="AssertionError" for _,_,reason in failed)
with np.load(base/"fresh.npz",allow_pickle=False) as d:
    x=d["x"];items=json.loads(str(d["meta"]));assert str(d["seal"])==seal
patch=base/"completed-items.npz"
if not patch.exists():
    idx=fresh.c.index("eval");fn=fresh.reader();old=(fresh.root/"profile.json").read_bytes()
    assert fresh.c.sha(old)==read("../multimodal/profile03.json")["weights"]
    labels=[];features=[]
    for key,tag,_ in failed:
        for attempt in range(3):
            try:
                _,_,source,_,wave=fresh.c.download((key,tag,idx[key]));break
            except AssertionError:
                if attempt==2:raise
        pcm=fresh.encode(wave);rng=np.random.default_rng(41713+int(key))
        noisy=fresh.encode(wave+rng.normal(0.,max(1e-5,np.sqrt(np.mean(wave*wave)))*10**(-12/20),len(wave)))
        v,top=fn(pcm);vn,tn=fn(noisy)
        labels.append(dict(key=key,label=tag,sha=fresh.c.sha(pcm),source=source,baseline=fresh.apply(pcm,top,json.loads(old))["label"],
                     baselineNoise=fresh.apply(noisy,tn,json.loads(old))["label"]))
        features.append([v,vn])
    with patch.open("xb") as f:np.savez_compressed(f,meta=json.dumps(labels),x=np.array(features),seal=seal)
with np.load(patch,allow_pickle=False) as d:
    labels=json.loads(str(d["meta"]));assert str(d["seal"])==seal
    assert [(r["key"],r["label"]) for r in labels]==[(k,t) for k,t,_ in failed]
    X=np.concatenate([x,d["x"]]);allrows=items+labels
assert len(allrows)==read("fresh-sources.json")["selected"]
oldrows=fresh.get("dev")[2]+fresh.get("eval")[2]
for k in ("key","source","sha"):
    assert len(set(r[k] for r in allrows))==len(allrows) and not set(r[k] for r in oldrows).intersection(r[k] for r in allrows)
order=fresh.c.CLASSES;mapping={**{k:i for i,k in enumerate(order)},"beep":2}
y=np.array([order.index(r["label"]) for r in allrows]);counts=np.bincount(y,minlength=5)
def probability(p):
    with np.load(base/p,allow_pickle=False) as m:return softmax(X@m["W"].T+m["b"],axis=-1)
a=probability("../p0/sound04.npz");b=probability("head.npz")
values={"lab03":np.array([[mapping[r[k]] for k in ("baseline","baselineNoise")] for r in allrows]),
        "sound04":predict(a,[.75]*4),"v15":predict(a,read("../field-integration/sound-thresholds.json")["thresholds"]),
        "v17":predict(b,read("sound-dev.json")["best"]["thresholds"])}
out=dict(n=len(y),counts=counts,classes=order,seal=seal,first=sha("fresh.npz"),supplement=sha(patch))
initial=read("sound-fresh.json")
for i,kind in enumerate(("clean","noise")):
    scores={}
    for key,data in values.items():
        v=data[:,i];n=len(items)
        assert report(y[:n],v[:n])["matrix"]==initial[kind]["scores"][key]["matrix"]
        s=report(y,v);s["correct"]=int((v==y).sum());s["unique"]=int(np.logical_and.reduce([v==y]+[z[:,i]!=y for k,z in values.items() if k!=key]).sum())
        s["vsLab"]=contrast(v,values["lab03"][:,i],y);s["vs15"]=contrast(v,values["v15"][:,i],y)
        s["recallShortfall"]=[max(0,int(np.ceil(nt*.9))-s["matrix"][j][j]) for j,nt in enumerate(counts[:4])]
        s["fpExcess"]=max(0,int(counts[4]-s["matrix"][4][4]-np.floor(counts[4]*.05)))
        scores[key]=s
    union=np.stack([z[:,i]==y for z in values.values()]).any(0)
    out[kind]=dict(scores=scores,anyCorrect=np.bincount(y[union],minlength=5),none=int((~union).sum()))
    print(kind,counts.tolist(),[(k,s["correct"],s["unique"],s["unknownError"]) for k,s in scores.items()])
save("sound-complete.json",out)
