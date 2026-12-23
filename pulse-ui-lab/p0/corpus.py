"""Read only selected public Freesound clips via ZIP central-directory ranges. No waveform cache."""
import binascii
import csv
import hashlib
import io
import json
import math
import random
import re
import struct
import time
import urllib.request
import zipfile
import zlib
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import soundfile as sf
from scipy.signal import resample_poly

BASE=Path(__file__).resolve().parent
ROOT=BASE.parents[1]
URL="https://zenodo.org/records/4060432/files/FSD50K."
TABLE={"dev":(5,2302700512,3962717,"a52c8e77acf8c01e5108a3872461a65f2a583b2ddc3e0bb6554e51dc7ae12c5f"),
       "eval":(1,3036675385,1000284,"6cb5e5d62d9a0930e0624a61977b441d7e88b80caa608b9a3cbf2ccab4e9db75")}
SHA="db2396260a7b1fb06feb6ccac71685794fc89917d71c3a8d64a1de85c2cc0ebf"
CLASSES=["alarm","knock","notification","speech","unknown"]

def sha(b):return hashlib.sha256(b).hexdigest()

def fetch(path,start,size):
    end=start+size-1
    for attempt in range(4):
        try:
            header={"Range":f"bytes={start}-{end}"} if start else {}
            req=urllib.request.Request(URL+path,headers=header)
            with urllib.request.urlopen(req,timeout=14) as res:
                if start:
                    assert res.status==206 and res.getheader("Content-Range","").startswith(f"bytes {start}-{end}/")
                raw=res.read(size+1);assert len(raw)==size
                return raw
        except OSError:
            if attempt==3:raise
            time.sleep(1+2*attempt)

def index(split):
    last,start,size,expected=TABLE[split]
    buf=fetch(split+"_audio.zip",start,size);assert sha(buf)==expected
    paths={};pos=0
    while pos<len(buf):
        v=struct.unpack_from("<4s6H3I5H2I",buf,pos);assert v[0]==b"PK\x01\x02"
        filename=buf[pos+46:pos+46+v[10]].decode();pos+=46+sum(v[10:13])
        if not filename.endswith(".wav"):continue
        assert v[4]==8 and v[13]<=last
        part="zip" if v[13]==last else f"z{v[13]+1:02d}"
        if v[16] and v[8]+v[16]+170<3221225472:
            paths[Path(filename).stem]=(split+"_audio."+part,v[16],v[8],v[9],v[7])
    return paths

def entries(split):
    raw=fetch("ground_truth.zip",0,334701);assert sha(raw)==SHA
    csvfile=zipfile.ZipFile(io.BytesIO(raw)).read(f"FSD50K.ground_truth/{split}.csv").decode("utf-8-sig")
    db=index(split);pool={c:[] for c in CLASSES}
    for row in csv.DictReader(io.StringIO(csvfile)):
        key=row["fname"];labels=set(row["labels"].split(","))
        if key not in db:continue
        if "Siren" in labels:target="alarm"
        elif "Knock" in labels:target="knock"
        elif "Ringtone" in labels:target="notification"
        elif "Speech" in labels and "Alarm" not in labels:target="speech"
        elif not (labels & {"Alarm","Speech","Knock","Telephone","Doorbell","Chatter","Bell"}):target="unknown"
        else:continue
        pool[target].append(key)
    rng=random.Random(883121 if split=="eval" else 992913)
    wanted=[]
    for label in CLASSES:
        keys=sorted(set(pool[label]),key=int);rng.shuffle(keys)
        count=60 if split=="dev" else 50
        if label=="unknown":count+=20
        assert len(keys)>=count,(label,len(keys))
        wanted.extend((k,label,db[k]) for k in keys[:count])
    assert len(wanted)==len(set(k for k,_,_ in wanted));rng.shuffle(wanted)
    return wanted

def download(item):
    key,label,(part,offset,packed,size,crc)=item
    assert 0<packed<3000000 and size<=5000000
    data=fetch(part,offset,packed+160)
    assert data[:4]==b"PK\x03\x04"
    name,extra=struct.unpack_from("<HH",data,26);k=30+name+extra
    assert data[30:30+name].decode().endswith("/"+key+".wav") and k<=160
    blob=zlib.decompress(data[k:k+packed],-15)
    assert len(blob)==size and binascii.crc32(blob)==crc
    x,hz=sf.read(io.BytesIO(blob),dtype="float32",always_2d=True)
    g=math.gcd(hz,16000);x=resample_poly(x.mean(axis=1),16000//g,hz//g)
    # Same selection for all classes: choose one maximum-energy 3 s window, 50 ms steps.
    when=0
    if len(x)>48000:
        power=np.r_[0.,np.cumsum(x.astype(float)**2)]
        a=np.r_[np.arange(0,len(x)-48000,800),len(x)-48000]
        when=int(a[np.argmax(power[a+48000]-power[a])]);x=x[when:when+48000]
    return key,label,sha(blob),when,x

if __name__=="__main__":
    from collections import Counter
    for split in ("dev","eval"):
        items=entries(split);print(split,Counter(item[1] for item in items),sum(item[2][2] for item in items))
        print([(key,label,len(x)) for key,label,h,at,x in [download(items[0])]])
