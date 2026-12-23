"""Fetch only registered public corpus ranges; persist derived scores, not waveforms."""
import json,io,zipfile,csv,sys,random,collections,gzip,time
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor,as_completed
import numpy as np
base=Path(__file__).resolve().parent;plugin=base.parents[1]/"dsh-pulse/authoring/sense";last=base.parent/"live-advisors"
sys.path[:0]=[str(base),str(plugin),str(base.parent/"p0")]
import corpus as root
from audio_model import load
from enhance import enhance
from noise import corrupt
from frame_activity import activity
from steady_floor import suppress
from activity import local_scores
cfg=json.loads((base/"plan.json").read_bytes())["audio"]
encode=lambda v:np.rint(np.clip(v*32768,-32768,32767)).astype("<i2").tobytes()
def retry(fn):
    for attempt in range(4):
        try:return fn()
        except (AssertionError,OSError):
            if attempt==3:raise
            time.sleep(1+attempt)
def meta(part):
    path=(base.parent/"p0" if part=="eval" else last)/(part+"-features.npz")
    with np.load(path,allow_pickle=False) as d:return json.loads(str(d["meta"]))
old={k:meta(k) for k in ("dev","eval","retained","fresh")}
previous=sum(old.values(),[])
previous+=json.loads(gzip.decompress((base.parent/"auto-observe/new-local.json.gz").read_bytes()))["rows"]
previous+=json.loads(gzip.decompress((base.parent/"feedback-loop/new-local.json.gz").read_bytes()))["rows"]
for oldset in ("new","check"):previous+=json.loads(gzip.decompress((base.parent/"object-feedback"/(oldset+"-local.json.gz")).read_bytes()))["rows"]
previous+=json.loads(gzip.decompress((base.parent/"continuous-evidence/new-local.json.gz").read_bytes()))["rows"]
def entrants(index):
    archive=retry(lambda:root.fetch("ground_truth.zip",0,334701));assert root.sha(archive)==root.SHA
    table=zipfile.ZipFile(io.BytesIO(archive)).read("FSD50K.ground_truth/dev.csv").decode("utf-8-sig")
    seen={r["key"] for r in previous};pool={"speech":[],"unknown":[]}
    for row in csv.DictReader(io.StringIO(table)):
        key=row["fname"];labels=set(row["labels"].split(","))
        if key in seen or key not in index or labels&{"Knock","Siren","Ringtone"}:continue
        if index[key][2]>=3000000 or index[key][3]>5000000:continue
        if "Speech" in labels and "Alarm" not in labels:pool["speech"].append(key)
        elif not labels&{"Alarm","Speech","Telephone","Doorbell","Chatter","Bell"}:pool["unknown"].append(key)
    rng=random.Random(cfg["seed"]);out=[]
    print("eligible",{tag:len(set(keys)) for tag,keys in pool.items()},flush=True)
    for label,data in pool.items():
        keys=sorted(set(data),key=int);rng.shuffle(keys)
        assert len(keys)>=2*cfg["perClass"]
        out.extend({"key":key,"label":label,"batch":i//cfg["perClass"]} for i,key in enumerate(keys[:2*cfg["perClass"]]))
    rng.shuffle(out);return out

def fetch_group(part):
    dest=base/(part+"-local.json.gz");assert not dest.exists()
    index=retry(lambda:root.index("dev"))
    records=entrants(index) if part=="new" else old[part]
    if part=="dev":
        count=collections.Counter();rows=[]
        for r in records:
            label=r["label"];count[label]+=1
            if label in ("speech","unknown") or count[label]<=cfg["devControls"]:rows.append(r)
        records=rows
    rootdir=base/("work-"+part);rootdir.mkdir(exist_ok=True)
    stamp=root.sha((base/"plan.json").read_bytes()+(base/"audio-fetch.py").read_bytes()+(plugin/"activity.py").read_bytes()+(plugin/"enhance.py").read_bytes()+(base/"noise.py").read_bytes()+(plugin/"frame_activity.py").read_bytes()+(plugin/"steady_floor.py").read_bytes())
    def file(i):return rootdir/(str(i)+".json")
    def retrieve(i):
        row=records[i];ident=row["key"];label=row["label"]
        item=ident,label,index[ident];key,tag,source,_,x=retry(lambda:root.download(item))
        pcm=encode(x);h=root.sha(pcm)
        if part!="new":assert row["sha"]==h and row["source"]==source
        cases=[pcm]+[encode(corrupt(x,key,kind,cfg["snr"])) for kind in cfg["noises"]]
        return dict(key=key,label=tag,source=source,sha=h,stamp=stamp,batch=row.get("batch",-1)),cases
    predict=load();errors=[]
    def derive(pcm):
        scores=local_scores(pcm,predict,480);filtered=local_scores(enhance(pcm),predict,480)
        cleaned=suppress(pcm)
        return dict(segments=scores,filtered=[v[2] for v in filtered],raw=activity(pcm,1),vad=[activity(cleaned,m) for m in cfg["modes"]])
    pending=[i for i in range(len(records)) if not file(i).exists()]
    print(part,len(records),"pending",len(pending),flush=True)
    with ThreadPoolExecutor(max_workers=5) as pool:
        jobs={pool.submit(retrieve,i):i for i in pending}
        for j,completed in enumerate(as_completed(jobs),1):
            i=jobs.pop(completed)
            try:r,waves=completed.result()
            except Exception as e:errors.append((i,type(e).__name__));continue
            r["conditions"]=[derive(clip) for clip in waves]
            with file(i).open("x") as f:json.dump(r,f,allow_nan=False)
            if j%48==0:print(part,j,"processed",len(errors),"pending errors",flush=True)
    if errors:raise RuntimeError(errors[:12])
    seen={k:({r[k] for r in previous} if part=="new" else set()) for k in ["key","sha","source"]};accepted=[];excluded=[]
    for j,original in enumerate(records):
        r=json.loads(file(j).read_bytes());assert r["stamp"]==stamp and r["key"]==original["key"]
        if any(r[k] in seen[k] for k in seen):excluded.append(r["key"]);continue
        accepted.append(r)
        for k in seen:seen[k].add(r[k])
    payload=dict(rows=accepted,excluded=excluded,part=part)
    with dest.open("xb") as f:f.write(gzip.compress(json.dumps(payload,allow_nan=False).encode(),mtime=0))
    assert json.loads(gzip.decompress(dest.read_bytes()))==payload
    for i in range(len(records)):file(i).unlink()
    rootdir.rmdir();print(part,collections.Counter(r["label"] for r in accepted),len(excluded),"removed",flush=True)

if __name__=="__main__":
    for part in sys.argv[1:]:
        if part not in ("dev","new"):raise ValueError(part)
        fetch_group(part)
