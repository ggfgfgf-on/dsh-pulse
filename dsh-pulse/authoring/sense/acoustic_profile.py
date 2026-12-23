"""Optional local audio profile: same 521-way interpreter plus a small task vocabulary."""
import json
import struct
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from audio_model import load, root, digest

def acoustic(pcm, predictions):
    import numpy as np
    x=np.frombuffer(pcm,dtype="<i2").astype(float)/32768
    x=np.pad(x,(0,(-len(x))%256)).reshape(-1,256)
    power=abs(np.fft.rfft(x*np.hanning(256),axis=1))**2
    env=np.sqrt(np.mean(x*x,axis=1))
    active=env>max(.0008,env.max()*.08)
    f=power[active] if active.any() else power[:1]*0
    spectrum=f/(f.sum(axis=1,keepdims=True)+1e-16)
    peak=np.argmax(spectrum,axis=1)
    concentration=np.sort(spectrum,axis=1)[:,-3:].sum(axis=1)
    h=np.histogram(peak,bins=[0,3,6,10,16,24,32,48,64,129])[0]/len(peak)
    env/=env.max()+1e-12
    sharp=np.mean(np.abs(np.diff(env))) if len(env)>1 else 0
    levels=np.quantile(env,[.15,.35,.5,.75,.9,.95])
    center=(spectrum*np.arange(129)[None,:]).sum(axis=1)/128.
    bins=np.concatenate([np.quantile(concentration,[.25,.5,.9]),levels,h,
        [active.mean(),sharp,center.mean(),center.std(),len(np.unique(peak))/129.]])
    return bins

def vector(pcm,predictions,vocabulary):
    import numpy as np
    scores={s["label"]:s["score"] for s in predictions}
    return np.r_[acoustic(pcm,predictions),[scores.get(name,0.) for name in vocabulary]]

def apply(pcm,predictions,profile):
    import numpy as np
    if profile["model"]!=digest:raise ValueError("wrong audio model")
    x=vector(pcm,predictions,profile["vocabulary"])
    scores=np.array(profile["weights"])@x+profile["bias"]
    prob=np.exp(scores-scores.max());prob/=prob.sum()
    k=int(prob.argmax())
    return dict(label=profile["labels"][k] if prob[k]>=profile["minScore"] else "unknown",
                score=round(float(prob[k]),5),profile=profile["name"])

if __name__=="__main__":
    if sys.argv[1:]!=["serve"]:raise SystemExit("serve only")
    config=root/"profile.json"
    profile=json.loads(config.read_text(encoding="utf8")) if config.is_file() else None
    predict=load();print("ready",flush=True)
    while data:=sys.stdin.buffer.read(4):
        n,=struct.unpack("<I",data)
        if not 2<=n<=96000 or n%2:raise ValueError("invalid length")
        pcm=sys.stdin.buffer.read(n)
        if len(pcm)!=n:break
        values=predict(pcm)
        result={"candidates":values}
        if profile:result["local"]=apply(pcm,values,profile)
        print(json.dumps(result,allow_nan=False),flush=True);del pcm
