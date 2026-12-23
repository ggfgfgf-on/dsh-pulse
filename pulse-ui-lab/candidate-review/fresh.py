"""Unused public FSD50K evaluation IDs. Retain derived features only, never waveforms."""
import sys,csv,io,zipfile,random,collections
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0,str(Path(__file__).resolve().parent))
from metrics import base,cfg,read,save,verify,np,json
sys.path.insert(0,str(base.parent/"p0"))
import corpus as c
from extract import reader,encode,apply,root
from sound import get

def pool(used):
    raw=c.fetch("ground_truth.zip",0,334701);assert c.sha(raw)==c.SHA
    lines=zipfile.ZipFile(io.BytesIO(raw)).read("FSD50K.ground_truth/eval.csv").decode("utf-8-sig")
    index=c.index("eval");groups={k:[] for k in c.CLASSES}
    for row in csv.DictReader(io.StringIO(lines)):
        key=row["fname"];labels=set(row["labels"].split(","))
        if key in used or key not in index:continue
        if "Siren" in labels:tag="alarm"
        elif "Knock" in labels:tag="knock"
        elif "Ringtone" in labels:tag="notification"
        elif "Speech" in labels and "Alarm" not in labels:tag="speech"
        elif not labels&{"Alarm","Speech","Knock","Telephone","Doorbell","Chatter","Bell"}:tag="unknown"
        else:continue
        groups[tag].append(key)
    rng=random.Random(cfg["sound"]["holdSeed"]);chosen=[]
    for name,wanted in zip(c.CLASSES,cfg["sound"]["target"],strict=True):
        keys=sorted(set(groups[name]),key=int);rng.shuffle(keys)
        chosen.extend((key,name,index[key]) for key in keys[:wanted])
    rng.shuffle(chosen);return chosen

if __name__=="__main__":
    seal=verify("sound");dest=base/"fresh.npz";assert not dest.exists()
    meta=get("dev")[2]+get("eval")[2];seen={k:{r[k] for r in meta} for k in ("key","sha","source")}
    items=pool(seen["key"]);profile=(root/"profile.json").read_bytes()
    assert c.sha(profile)==read("../multimodal/profile03.json")["weights"]
    prior=json.loads(profile);fn=reader();rows=[];features=[];errors=[]
    print("Eligible",collections.Counter(v[1] for v in items),flush=True)
    def download(item):
        try:return c.download(item)
        except Exception as e:return type(e).__name__
    with ThreadPoolExecutor(max_workers=4) as queue:
        for item,result in zip(items,queue.map(download,items),strict=True):
            if isinstance(result,str):errors.append([item[0],item[1],result]);continue
            key,tag,source,offset,x=result;pcm=encode(x)
            rec=dict(key=key,label=tag,source=source,sha=c.sha(pcm))
            if any(rec[k] in ids for k,ids in seen.items()):errors.append([key,tag,"duplicate"]);continue
            for k,ids in seen.items():ids.add(rec[k])
            v,top=fn(pcm);rng=np.random.default_rng(41713+int(key))
            noisy=encode(x+rng.normal(0.,max(1e-5,np.sqrt(np.mean(x*x)))*10**(-12/20),len(x)));vn,tn=fn(noisy)
            rec.update(baseline=apply(pcm,top,prior)["label"],baselineNoise=apply(noisy,tn,prior)["label"])
            rows.append(rec);features.append([v,vn])
    assert len(rows)>0
    save("fresh-sources.json",dict(dataset="https://zenodo.org/records/4060432",split="eval",selected=len(items),
        kept=len(rows),excluded=errors,available=collections.Counter(i[1] for i in items),distribution=collections.Counter(r["label"] for r in rows)))
    with dest.open("xb") as f:np.savez_compressed(f,x=np.array(features),meta=json.dumps(rows),seal=seal)
    print("New recordings",len(rows),"excluded",len(errors))
