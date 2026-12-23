"""Post-hoc diagnostic only: repairable misses, regressions and same-event latency."""
import gzip,os,struct,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from metrics import root,base,read,save,sha,rnd,np,paired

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

def retention():
    path=root/"pulse-vision";os.chdir(path);sys.path.insert(0,str(path))
    import retention as keep
    rows,_=keep.external_same_format();truth=keep.truth(rows)
    key=path/"output/second.npz"
    with np.load(key,allow_pickle=False) as z:
        values={k:np.stack([keep.measure(z[k+str(i)].astype(int),truth)[0] for i in range(3)]) for k in ("uniform","pll","learned","hybrid")}
    group=np.array([x["group"] for x in rows])[truth[0]];labels=np.array([x["view"] for x in rows])[truth[0]]
    assert round(float(values["hybrid"].mean()),2)==57.80
    return values,group,labels,sha(key)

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

def compare(data,checks):
    methods,groups,labels,h=data;items={}
    for new,old in checks:
        a,b=np.broadcast_arrays(methods[new],methods[old]);result=paired(a,b,groups)
        exclusive=(a<300).copy()
        for other,c in methods.items():
            if other!=new:exclusive &= (np.broadcast_to(c,a.shape)==300)
        result["uniqueInSet"]=rnd(exclusive.sum(1).mean())
        result["by"]={}
        for k in np.unique(labels):
            mask=labels==k;u=a[:,mask];v=b[:,mask]
            result["by"][str(k)]=dict(events=int(mask.sum()),delta=rnd((u-v).mean()),missPct=rnd(100*(u==300).mean()),
                baseMissPct=rnd(100*(v==300).mean()),win=rnd(((u<300)&(v==300)).sum(1).mean()),loss=rnd(((u==300)&(v<300)).sum(1).mean()))
        result.update(method=new,versus=old);items[new+"/"+old]=result
    return dict(candidates=list(methods),source=h,pairs=items)

if __name__=="__main__":
    results={}
    for name,data,pairs in [
      ("N12",load("sync","routes.npz","delay"),[("dual2","dual1"),("dual2","pre2"),("dual1","pre1")]),
      ("N13",load("gate","routes.npz","delay"),[("gate","dual")]),
      ("N14a",load("value","routes.npz","cost"),[("residual","dual"),("critic","dual")]),
      ("N14b",load("value","second-routes.npz","cost"),[("residual","dual"),("residual","fixedStep"),("critic","dual")]),
      ("N15",load("dynamics","paths.npz","d"),[("residual","pll"),("world","pll")]),
      ("N16a",load("vision","output/external.npz","delay"),[("resnet-ltc-gdn","pll"),("resnet-ltc-gdn","resnet-ltc")]),
      ("N16b",retention(),[("hybrid","learned"),("learned","pll")]),
      ("N17a",load("world","output/external.npz","cost"),[("resnet-gru","prior08")]),
      ("N17b",load("world","replication/windows.npz","cost"),[("resnet-gru","prior08"),("resnet-gru","holdover")]),
      ("N20",load("filter","output/external.npz","cost"),[("neural-kalman-gdn","gru"),("neural-kalman-gdn","prior08")]),
      ("N21",online(),[("hybrid","gru"),("ekf","gru")])]:
        results[name]=compare(data,pairs)
        for key,v in results[name]["pairs"].items():print(name,key,[v[k] for k in ("n","win","loss","uniqueInSet","sharedLag","delta","ci95")])
    save("tradeoffs.json",results)
