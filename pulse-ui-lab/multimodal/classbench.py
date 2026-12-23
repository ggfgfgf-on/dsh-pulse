"""Held-out clips for testing the optional classifier, not the input gate or a command parser."""
import csv
import hashlib
import io
import json
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly

base=Path(__file__).resolve().parent
root=base.parents[1]
sys.path.insert(0,str(root/"dsh-pulse"/"authoring"/"sense"))
from audio_model import load,digest

# Freeze the mapping before seeing any held-out prediction. Other AudioSet classes
# are unknown with respect to these four use cases. Only the top prediction counts.
groups={"speech":["Speech","Speech synthesizer","Child speech, kid speaking"],
        "alarm":["Alarm","Siren","Civil defense siren","Police car (siren)","Ambulance (siren)","Fire engine, fire truck (siren)"],
        "knock":["Knock"],"beep":["Beep, bleep","Chirp tone","Ping","Busy signal","Dial tone"]}
source="https://raw.githubusercontent.com/karolpiczak/ESC-50/master/"

def fetch(name):
    with urllib.request.urlopen(source+name,timeout=12) as f:
        return f.read(500000)

def decode(data):
    hz,s=wavfile.read(io.BytesIO(data))
    assert s.dtype==np.int16
    v=s.astype(np.float32)/32768
    if v.ndim==2:v=v.mean(axis=1)
    k=np.gcd(hz,16000)
    return resample_poly(v,16000//k,hz//k)

def examples(split):
    meta=csv.DictReader(io.StringIO(fetch("meta/esc50.csv").decode("utf-8-sig")))
    lookup={"siren":"alarm","door_wood_knock":"knock","rain":"unknown","dog":"unknown","sea_waves":"unknown"}
    used=set();files=[]
    for row in meta:
        if row["fold"]!=split or row["category"] not in lookup or row["src_file"] in used:continue
        used.add(row["src_file"]);files.append((row["filename"],lookup[row["category"]]))
    with ThreadPoolExecutor(max_workers=4) as worker:
        for (name,y),data in zip(files,worker.map(lambda x:fetch("audio/"+x[0]),files)):
            yield name,y,decode(data)[16000:64000]
    for idx in (range(18,24) if split=="5" else range(12,18)):
        name=str(idx)+"-3.wav"
        yield name,"speech",decode((root/"pulse-duplex"/"study"/"voice"/name).read_bytes())[:48000]
    t=np.arange(32000)/16000.
    for i in range(12):
        rng=np.random.default_rng((513968 if split=="5" else 318462)+i)
        tone=.16*np.sin(2*np.pi*((740 if split=="5" else 775)+80*i)*t)*((t>=.4)&(t<.66)|((t>.91)&(t<1.16)))
        yield "beep-"+str(i),"beep",tone+rng.normal(0,.001 if i%2 else .007,len(t))
    yield "silence","unknown",np.zeros(48000)

def evaluate(split):
    predict=load();results=[]
    for name,y,x in examples(split):
        pcm=np.rint(np.clip(x*32768,-32768,32767)).astype("<i2").tobytes()
        top=predict(pcm)[0]
        original=predict(pcm,baseline=True)[0]
        label=next((c for c,labels in groups.items() if top["label"] in labels and top["score"]>=.4),"unknown")
        results.append(dict(name=name,sha=hashlib.sha256(pcm).hexdigest(),target=y,actual=label,top=top,original=original))
    matrix={}
    for c in [*groups,"unknown"]:
        row=[r for r in results if r["target"]==c]
        assert row,c
        matrix[c]={label:sum(r["actual"]==label for r in row) for label in [*groups,"unknown"]}
    return dict(model=digest,fold=split,implementation=hashlib.sha256((root/"dsh-pulse"/"authoring"/"sense"/"audio_model.py").read_bytes()).hexdigest(),
                protocol=hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),matrix=matrix,results=results)

if __name__=="__main__":
    split=sys.argv[1] if len(sys.argv)>1 else "4"
    assert split in ("4","5")
    report=evaluate(split);path=base/("sounds-fold"+split+".json")
    if path.exists():assert report==json.loads(path.read_text())
    else:
        with path.open("x") as f:json.dump(report,f,indent=2)
    print(len(report["results"]),json.dumps(report["matrix"]))
