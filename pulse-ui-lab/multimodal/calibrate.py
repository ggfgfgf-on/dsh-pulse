"""Train on ESC-50 folds 1 and 2, freeze before scoring fold 3. No private recordings."""
import sys,io,csv,hashlib,json
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from sklearn.linear_model import LogisticRegression
base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from classbench import load,digest,decode,fetch,root
from acoustic_profile import vector,apply,root as cache

labels={"siren":"alarm","door_wood_knock":"knock","rain":"unknown","sea_waves":"unknown","dog":"unknown"}
def readclip(name):
    for attempt in range(3):
        try:return decode(fetch("audio/"+name))[16000:64000]
        except (OSError,TimeoutError):
            if attempt==2:raise

def clips(meta,split):
    seen=set();names=[]
    for r in meta:
        if r["fold"]!=str(split) or r["category"] not in labels or r["src_file"] in seen:continue
        seen.add(r["src_file"]);names.append((r["filename"],labels[r["category"]]))
    with ThreadPoolExecutor(max_workers=5) as pool:
        for (name,y),x in zip(names,pool.map(readclip,[r[0] for r in names])):yield name,y,x
    for i in range((split-1)*4,split*4):
        name=f"{i:02d}-6.wav"
        yield name,"speech",decode((root/"pulse-duplex"/"study"/"voice"/name).read_bytes())[:48000]
    rng=np.random.default_rng(690001+split);t=np.arange(32000)/16000.
    for i in range(12):
        hz=rng.uniform(720,1680);start=rng.uniform(.2,.6);on=rng.uniform(.1,.28)
        tone=.18*np.sin(2*np.pi*hz*t)*((t>=start)&(t<start+on)|((t>start+.65)&(t<start+.65+on)))
        yield f"beep-{split}-{i}","beep",tone+rng.normal(0,rng.uniform(.001,.006),len(t))
    yield "silence","unknown",np.zeros(48000)

def main():
    dest=cache/"profile.json"
    if dest.exists():raise SystemExit("profile exists; will not replace it")
    meta=list(csv.DictReader(io.StringIO(fetch("meta/esc50.csv").decode("utf-8-sig"))))
    predict=load();train=[];test=[];seen={};duplicates=[];rng=np.random.default_rng(7616)
    def encode(x):return np.rint(np.clip(x*32768,-32768,32767)).astype("<i2").tobytes()
    for split in (1,2):
        for name,y,x in clips(meta,split):
            if name=="silence":continue
            samples=[x,x*.6+rng.normal(0,.001,len(x)),np.roll(x,len(x)//4)]
            for wave in samples:
                pcm=encode(wave);seen.setdefault(hashlib.sha256(pcm).hexdigest(),name)
                train.append((name,y,pcm,predict(pcm)))
    vocabulary=sorted({item["label"] for _,_,_,cs in train for item in cs})
    X=np.array([vector(pcm,cs,vocabulary) for _,_,pcm,cs in train])
    clf=LogisticRegression(C=6,max_iter=500,class_weight="balanced").fit(X,[row[1] for row in train])
    profile=dict(model=digest,name="lab03",labels=clf.classes_.tolist(),vocabulary=vocabulary,
                 weights=clf.coef_.tolist(),bias=clf.intercept_.tolist(),minScore=.48)
    payload=json.dumps(profile,sort_keys=True,allow_nan=False).encode()
    frozen=hashlib.sha256(payload).hexdigest()
    print("locked",len(train),frozen,flush=True)
    for name,y,x in clips(meta,3):
        pcm=encode(x);h=hashlib.sha256(pcm).hexdigest()
        if h in seen:
            duplicates.append(dict(name=name,target=y,duplicateOf=seen[h],sha=h))
            continue
        tags=predict(pcm);result=apply(pcm,tags,profile)
        test.append(dict(name=name,sha=h,target=y,actual=result["label"],score=result["score"],top=tags[0]))
    matrix={c:{p:sum(r["target"]==c and r["actual"]==p for r in test) for p in profile["labels"]} for c in profile["labels"]}
    report=dict(weights=frozen,model=digest,train=seen,duplicates=duplicates,matrix=matrix,results=test)
    path=base/"profile03.json"
    if path.exists():assert report==json.loads(path.read_text())
    else:
        with path.open("x") as out:json.dump(report,out,indent=2)
    with dest.open("xb") as out:out.write(payload)
    print(len(test),duplicates,json.dumps(matrix))

if __name__=="__main__":main()
