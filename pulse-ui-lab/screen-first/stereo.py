"""Blind two-channel estimate. Waveforms are processed only in memory."""
from pathlib import Path
import sys,os,collections,gzip,json,hashlib,random,warnings
from concurrent.futures import ThreadPoolExecutor,as_completed
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base.parent/"p0"))
for what in ["OPENBLAS_NUM_THREADS","MKL_NUM_THREADS","OMP_NUM_THREADS"]:os.environ[what]="1"
import corpus
import numpy as np
from sklearn.decomposition import FastICA
from sklearn.exceptions import ConvergenceWarning
def digest(raw):return hashlib.sha256(raw).hexdigest()
def pairs():
    raw=(base.parent/"live-continuity/new-local.json.gz").read_bytes();rows=json.loads(gzip.decompress(raw))["rows"];out=[]
    for part in (0,1):
        group=[r for r in rows if r["batch"]==part and r["label"]=="speech"];assert len(group)==56
        random.Random(244101+part).shuffle(group)
        for j in range(0,len(group),2):out.append((part,j//2,group[j:j+2]))
    return out
def sisdr(s,r):
    target=r*((s*r).sum()/max(1e-12,(r*r).sum()));residual=s-target
    return float(10*np.log10(max(1e-12,(target*target).sum())/max(1e-12,(residual*residual).sum())))
def score(est,reference):
    return max(sum(sisdr(est[:,i],reference[:,j]) for i,j in enumerate(order))*.5 for order in [(0,1),(1,0)])
def separate(signal):
    # Source order and gain are intentionally unspecified. A rank-one recording
    # cannot provide two independent observations.
    eig=np.linalg.eigvalsh(np.cov(signal.T))
    if eig[0]<1e-5*eig[1] or eig[1]<1e-10:return None,"rank"
    model=FastICA(n_components=2,whiten="unit-variance",max_iter=250,tol=1e-5,random_state=24144)
    estimate=model.fit_transform(signal)
    if model.n_iter_==250:return None,"unconverged"
    return estimate,"ok"
def runpair(group,index):
    part,j,rows=group;audio=[]
    for r in rows:
        _,_,sha,_,x=corpus.download((r["key"],"speech",index[r["key"]]))
        pcm=np.rint(np.clip(x*32768,-32768,32767)).astype("<i2").tobytes()
        assert sha==r["source"] and digest(pcm)==r["sha"];audio.append(x.astype(float))
    n=min(map(len,audio));signals=np.stack([x[(len(x)-n)//2:(len(x)-n)//2+n] for x in audio],axis=1)
    signals-=signals.mean(0);signals/=np.maximum(signals.std(0),1e-6);values={}
    rng=np.random.default_rng(242981+part*100+j)
    for name,leak in [("spaced",.32),("close",.88),("echo",.42),("mono",1.)]:
        mixed=signals@np.array([[1.,leak],[leak,1.]])
        if name=="echo":
            for a in [0,1]:
                d=int(rng.integers(16,64));mixed[d:,a]+=.52*signals[:-d,1-a]
        if name!="mono":mixed+=rng.normal(0,.02,size=mixed.shape)
        before=score(mixed,signals);out,reason=separate(mixed);after=score(out,signals) if out is not None else None
        values[name]=dict(reason=reason,before=round(before,5),after=None if after is None else round(after,5),gain=None if after is None else round(after-before,5))
    return dict(batch=part,index=j,samples=n,sources=[r["source"] for r in rows],scores=values)
def evaluate(rows):
    totals={}
    for part in (0,1):
        group=[x for x in rows if x["batch"]==part];assert len(group)==28;totals[str(part)]={}
        for mode in ("spaced","close","echo","mono"):
            scores=[x["scores"][mode] for x in group];v=np.array([x["gain"] for x in scores if x["gain"]!=None]);rng=np.random.default_rng(24519)
            ci=np.percentile(np.median(v[rng.integers(len(v),size=(5000,len(v)))],axis=1),[2.5,97.5]).round(5).tolist() if len(v) else None
            totals[str(part)][mode]=dict(n=len(group),scored=len(v),rejected=len(group)-len(v),negative=int((v<0).sum()),
                median=round(float(np.median(v)),5) if len(v) else None,ci=ci,reasons=collections.Counter(s["reason"] for s in scores))
    return totals
if __name__=="__main__":
    warnings.simplefilter("ignore",ConvergenceWarning);source=pairs();dest=base/"stereo.json"
    lock=digest(Path(__file__).read_bytes()+(base/"STEREO.zh.md").read_bytes()+(base.parent/"live-continuity/new-local.json.gz").read_bytes())
    if dest.exists():
        data=json.loads(dest.read_bytes());assert data["stamp"]==lock;rows=data["rows"]
    else:
        index=corpus.index("dev");root=base/"work-stereo";root.mkdir(exist_ok=True);file=lambda i:root/(str(i)+".json")
        errors=[]
        with ThreadPoolExecutor(max_workers=5) as pool:
            jobs={pool.submit(runpair,record,index):i for i,record in enumerate(source) if not file(i).exists()}
            for task in as_completed(jobs):
                i=jobs[task]
                try:r=task.result()
                except Exception as err:errors.append((i,type(err).__name__));continue
                with file(i).open("x") as f:json.dump(dict(stamp=lock,data=r),f,allow_nan=False)
        if errors:raise RuntimeError(errors)
        stored=[json.loads(file(i).read_bytes()) for i in range(len(source))];assert all(z["stamp"]==lock for z in stored)
        rows=[r["data"] for r in stored]
    assert all(r["sources"]==[s["source"] for s in pair] and r["batch"]==b and r["index"]==j for r,(b,j,pair) in zip(rows,source,strict=True))
    assert len(set(k for r in rows for k in r["sources"]))==112
    result=dict(stamp=lock,rows=rows,totals=evaluate(rows));print(result["totals"])
    if dest.exists():assert result==data
    else:
        with dest.open("x") as f:json.dump(result,f,indent=1,allow_nan=False)
        assert json.loads(dest.read_bytes())==result
        for i in range(len(source)):file(i).unlink()
        root.rmdir()
