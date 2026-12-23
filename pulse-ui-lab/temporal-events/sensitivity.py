"""Sensitivity with the original windows kept paired. Never load object arrays or alter the frozen runs."""
from pathlib import Path
import sys,json,hashlib,gzip,struct,numpy as np
base=Path(__file__).resolve().parent;root=base.parents[1]
def read(p):return json.loads(p.read_bytes())
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def filter_group():
    groups=[];condition=[]
    with gzip.open(root/"pulse-filter/external.gz","rb") as f:
        def unpack(fmt):return struct.unpack("<"+fmt,f.read(struct.calcsize("<"+fmt)))
        for g in range(unpack("i")[0]):
            unpack("13i");n=0
            while True:
                kind,=unpack("B")
                if kind==0:break
                if kind==1:n+=int(unpack("d")[0]<=1008)
                elif kind==2:unpack("d")
                else:assert kind==3 and len(f.read(32+96*64*4))==32+96*64*4
            groups.extend([g]*(4*n));condition.extend(np.repeat(["clear","stripe","blackout","dropout"],n))
        assert not f.read(1)
    return np.array(groups),np.array(condition)

def load(folder,path,suffix):
    file=root/("pulse-"+folder)/path;rows={}
    with np.load(file,allow_pickle=False) as z:
        for k in z.files:
            if not k.endswith("_"+suffix):continue
            tag,seed,_=k.rsplit("_",2);assert seed.isdigit()
            rows.setdefault(tag,{})[int(seed)]=z[k].astype(float)
        values={k:np.stack([d[i] for i in sorted(d)]) for k,d in rows.items()}
        if folder=="filter":groups,labels=filter_group()
        elif folder=="world":
            lane=z["lane"];groups=z["group"][lane];start=z["start"];on=z["on"][lane];dur=z["duration"][lane]
            labels=np.where((start>=on)&(start<on+dur*16),"obscured","other")
        else:
            groups=z["group"];labels=z["view"] if folder=="vision" else z["mode"]
        assert len(groups)==len(labels) and all(v.shape[1]==len(groups) for v in values.values())
        assert all(len(r) in (1,3) for r in rows.values())
    return values,groups,labels,sha(file)

def online():
    p=root/"pulse-hybrid/runs/main/result.json";data=read(p);values={}
    for k,events in data["events"].items():
        if k=="dense":continue # 64 reads are not comparable to 13.
        by={(e["group"],e["condition"],e["start"],e["stop"]):e["cost"] for e in events}
        assert len(by)==len(events)==572
        if not values:keys=sorted(by)
        assert sorted(by)==keys
        values[k]=np.array([[by[idx] for idx in keys]])
    return values,np.array([x[0] for x in keys]),np.array([x[1] for x in keys]),sha(p)

patterns=[("N12",load("sync","routes.npz","delay"),"dual2","pre2"),("N13",load("gate","routes.npz","delay"),"gate","dual"),
    ("N14",load("value","second-routes.npz","cost"),"residual","fixedStep"),("N16",load("vision","output/external.npz","delay"),"resnet-ltc-gdn","pll"),
    ("N17",load("world","replication/windows.npz","cost"),"resnet-gru","prior08"),("N20",load("filter","output/external.npz","cost"),"neural-kalman-gdn","gru"),
    ("N21",online(),"hybrid","gru")]
source=read(root/"pulse-ui-lab/candidate-review/tradeoffs.json")
rows={}
for code,(methods,groups,labels,checksum),candidate,reference in patterns:
    ref={"N14":"N14b","N16":"N16a","N17":"N17b"}.get(code,code);assert source[ref]["source"]==checksum
    a,b=np.broadcast_arrays(methods[candidate],methods[reference]);keys,ids=np.unique(groups,return_inverse=True);n=len(keys);g=np.bincount(ids);assert n>1
    assert a.shape==b.shape and np.isfinite(a+b).all() and (a>=0).all() and (b>=0).all();rng=np.random.default_rng(42342)
    sample=rng.integers(n,size=(5000,n));sweep=[]
    for penalty in (100,300,600):
        d=(np.where(a==300,penalty,a)-np.where(b==300,penalty,b)).mean(0)
        sums=np.bincount(ids,weights=d);delete=(d.sum()-sums)/(len(d)-g);bootstrap=sums[sample].sum(1)/g[sample].sum(1)
        ci=np.percentile(bootstrap,[2.5,97.5]).round(5).tolist()
        sweep.append(dict(penalty=penalty,delta=round(float(d.mean()),5),ci=ci,leaveOne=[round(float(delete.min()),5),round(float(delete.max()),5)],wins=int((sums<0).sum()),losses=int((sums>0).sum())))
    regress=float(np.mean((a==300).sum(1)-(b==300).sum(1)))
    out=dict(id=code,input=checksum,candidate=candidate,reference=reference,groups=n,events=a.shape[1],seeds=a.shape[0],missDelta=round(regress,4),costs=sweep,robust=bool(regress<=0 and all(t["ci"][1]<0 and t["leaveOne"][1]<0 for t in sweep)))
    rows[code]=out;print(code,n,out["events"],[v["delta"] for v in sweep],out["missDelta"],out["robust"])
target=base/"sensitivity.json"
if target.exists():assert read(target)==rows
else:
    with target.open("x") as f:json.dump(rows,f,allow_nan=False,indent=1)
