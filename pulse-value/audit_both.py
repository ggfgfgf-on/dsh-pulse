from value import *
import base64, gzip, json, math
import platform
def joined():
    allN=0;total=0;summary={};hashes={};people=set()
    for n,file,rf in [("primary","data/external.jsonl.gz","routes.npz"),("repeat","data/second.jsonl.gz","second-routes.npz")]:
        data=np.load(rf,allow_pickle=False);report=read("results.json" if n=="primary" else "replicated.json");raw=[]
        with gzip.open(file,"rt",encoding="utf-8") as src:raw=[json.loads(x) for x in src]
        ids=data["group"];table=[];schedule=[]
        assert len(ids)==4*len(raw)
        hashes[file]=sha(file);hashes[rf]=sha(rf)
        for group,lane,mode in zip(ids,data["lane"],data["mode"]):
            b=raw[int(group)];assert b["group"]==group;row=b["rows"][lane];start=row.get("B",1e6);stop=row.get("E",1024)
            assert mode==row["mode"] and row["speaker"] not in people;people.add(row["speaker"])
            if n=="repeat":assert row["schedule"]==data["schedule"][len(table)]
            scores=[];i=-1;f=b["frames"]
            for step in range(64):
                t=16*step
                while i+1<len(f) and f[i+1][1]<=t:i+=1
                if i>=0 and f[i][0]>=start and t<stop and base64.b64decode(f[i][2])[17*lane+16]==1:scores.append(t-start)
                else:scores.append(300.)
            table.append(scores)
        stats={};mistakes={};allN+=len(table);table=np.array(table)
        for name,score in report["scores"].items():
            errs=[];dur=[]
            for seed in P["seeds"]:
                tag=f"{name}_{seed}";pt=data[tag+"_path"].astype(int);step=np.diff(pt);total+=len(pt)
                assert pt.shape==(len(raw)*4,13) and np.all(pt[:,0]==0) and np.all(pt[:,-1]==63) and ((step>=2)&(step<=8)).all()
                if tag+"_base" in data:
                    shift=step-data[tag+"_base"];assert np.all((shift!=0).sum(1)<=1)
                    if name in ("fixedStep","residual"):assert np.abs(shift).max()<=1
                    assert np.all((shift!=0).any(1)==(data[tag+"_first"]>=0))
                c=table[np.arange(len(pt))[:,None],pt].min(1);assert np.allclose(c,data[tag+"_cost"]) and np.array_equal(c==300,data[tag+"_miss"])
                errs.append(c==300);dur.append(c)
            s=score["all" if n=="primary" else "overall"];assert abs(np.mean(dur)-s["cost"])<1e-6 and abs(np.sum(errs)/3-s["miss"])<1e-6
            stats[name]=np.array(dur);mistakes[name]=np.array(errs)
        summary[n]={}
        for k in ["residual","critic"]+(["fixedStep"] if n=="repeat" else []):
            b=mistakes["dual"];m=mistakes[k];d=stats[k]-stats["dual"];ok=~(m|b)
            summary[n][k]=dict(recovered=float((b&~m).sum()/3),added=float((m&~b).sum()/3),both=float(ok.sum()/3),
             diffBothMean=float(d[ok].mean()),diffBothMedian=float(np.median(d[ok])),p95Diff=float(np.percentile(d[ok],95)),bothBetter=float(((d<0)&ok).sum()/3),bothWorse=float(((d>0)&ok).sum()/3),
             missPenalty={str(p):float((np.where(m,p,stats[k])-np.where(b,p,stats["dual"])).mean()) for p in (100,150,200,300,500)})
        assert np.array_equal(stats["dual"],stats["uncertain"])
    assert len(people)==allN==1056 and total==25632
    out=dict(speakers=len(people),paths=total,summary=summary,hashes=hashes,torch=torch.__version__,python=platform.python_version())
    print(json.dumps(out));dump("second-audit.json",out)
if __name__=="__main__":joined()
