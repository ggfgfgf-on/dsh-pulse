"""Public dataset only. Retry selected IDs, store no audio or transcripts."""
import io,sys,json,time,csv,zipfile,random,collections
from concurrent.futures import ThreadPoolExecutor,as_completed
from pathlib import Path
import numpy as np
base=Path(__file__).resolve().parent;prior=base.parent/"candidate-review"
sys.path[:0]=[str(base),str(base.parent/"p0")]
import corpus as c
from sound import get
from temporal import temporal
plan=json.loads((base/"plan.json").read_bytes())["sound"]

def retry(fn):
    for i in range(3):
        try:return fn()
        except (OSError,AssertionError):
            if i==2:raise
            time.sleep(i+1)

def previous():
    with np.load(prior/"fresh.npz",allow_pickle=False) as a,np.load(prior/"completed-items.npz",allow_pickle=False) as b:
        return np.concatenate([a["x"],b["x"]]),json.loads(str(a["meta"]))+json.loads(str(b["meta"]))

def new_set(index,exclude):
    content=retry(lambda:c.fetch("ground_truth.zip",0,334701));assert c.sha(content)==c.SHA
    data=zipfile.ZipFile(io.BytesIO(content)).read("FSD50K.ground_truth/eval.csv").decode("utf-8-sig")
    pool={"speech":[],"unknown":[]}
    for entry in csv.DictReader(io.StringIO(data)):
        tags=set(entry["labels"].split(","));key=entry["fname"]
        if key not in index or key in exclude or set(["Siren","Knock","Ringtone"])&tags:continue
        if index[key][2]>=3000000 or index[key][3]>5000000:continue
        if "Speech" in tags and "Alarm" not in tags:pool["speech"].append(key)
        elif not tags&{"Alarm","Speech","Knock","Telephone","Doorbell","Chatter","Bell"}:pool["unknown"].append(key)
    rng=random.Random(plan["newId"]);rows=[]
    for (tag,vals),n in zip(pool.items(),plan["extra"],strict=True):
        ids=sorted(set(vals),key=int);rng.shuffle(ids);assert len(ids)>=n
        rows.extend(dict(label=tag,key=k) for k in ids[:n])
    rng.shuffle(rows);return rows

def encode(x):return np.rint(np.clip(32768*x,-32768,32767)).astype("<i2").tobytes()
def collect(split):
    assert split in ("dev","retained","fresh")
    target=base/(split+"-features.npz");assert not target.exists()
    staged=base/("parts-"+split);staged.mkdir(exist_ok=True)
    existing=get("dev")[2]+get("eval")[2]+previous()[1]
    index=retry(lambda:c.index("dev" if split=="dev" else "eval"))
    if split=="dev":x,_,rows,*_=get("dev")
    elif split=="retained":x,rows=previous()
    else:
        from extract import reader
        fn=reader();rows=new_set(index,{row["key"] for row in existing})
    inputs=[(r["key"],r["label"],index[r["key"]]) for r in rows]
    dest=lambda i:staged/(str(i)+".npz")
    key=c.sha((base/"temporal.py").read_bytes()+(base/"plan.json").read_bytes()+c.SHA.encode())
    pending=[i for i in range(len(inputs)) if not dest(i).exists()]
    print(split,len(inputs),len(pending),"pending",flush=True)
    def fetch(i):
        ident,label,source,_,wave=retry(lambda:c.download(inputs[i]))
        clean=encode(wave);rms=np.sqrt(np.mean(wave*wave))
        noisy=encode(wave+np.random.default_rng(41713+int(ident)).normal(0.,max(1e-5,rms)*10**(-12/20),len(wave)))
        meta=dict(key=ident,label=label,source=source,sha=c.sha(clean))
        if split!="fresh":assert all(rows[i][k]==v for k,v in meta.items())
        stat,seq=zip(*(temporal(pcm) for pcm in (clean,noisy)))
        return meta,np.stack(stat),np.stack(seq),[clean,noisy] if split=="fresh" else []
    failures=[]
    with ThreadPoolExecutor(max_workers=6) as pool:
        jobs={pool.submit(fetch,i):i for i in pending}
        for step,f in enumerate(as_completed(jobs),1):
            i=jobs.pop(f)
            try:meta,stat,seq,data=f.result()
            except Exception as e:failures.append((i,type(e).__name__));continue
            basic=np.stack([fn(pcm)[0] for pcm in data]) if data else x[i]
            with dest(i).open("xb") as output:np.savez_compressed(output,meta=json.dumps(meta),stamp=key,level=stat,temporal=seq,pooled=basic)
            if step%40==0:print(split,step,"processed",len(failures),"missing",flush=True)
    if failures:raise RuntimeError((split,len(failures),failures[:10]))
    data={name:[] for name in ("pooled","level","temporal")};meta=[]
    for i,r in enumerate(rows):
        with np.load(dest(i),allow_pickle=False) as f:
            entry=json.loads(str(f["meta"]));assert entry["key"]==r["key"] and str(f["stamp"])==key
            meta.append(entry)
            for name in data:data[name].append(f[name])
    for name in ("source","key","sha"):
        assert len({r[name] for r in meta})==len(rows)
        if split=="fresh":assert not {r[name] for r in existing}&{r[name] for r in meta}
    assert all(np.isfinite(a).all() for a in data.values())
    with target.open("xb") as output:np.savez_compressed(output,meta=json.dumps(meta),stamp=key,**data)
    with np.load(target,allow_pickle=False) as z:
        assert all(np.array_equal(z[name],value) for name,value in data.items())
    for i in range(len(rows)):dest(i).unlink()
    staged.rmdir();print(split,collections.Counter(m["label"] for m in meta),flush=True)

if __name__=="__main__":
    for name in sys.argv[1:]:collect(name)
