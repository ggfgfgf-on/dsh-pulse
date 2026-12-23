"""Create identical delayed and ordinary inputs. The scheduler receives no event labels."""
from pathlib import Path
import sys,hashlib,gzip,json
import numpy as np
base=Path(__file__).resolve().parent;study=base.parents[1]/"pulse-duplex/study"
sys.path.insert(0,str(study))
from tapes import synth,pack,contexts,digest
from validation import restore,play,genroll
cfg=json.loads((base/"plan.json").read_bytes())["dual"]
lock=json.loads((study/"locked.json").read_bytes())
assert digest(study/"tapes.py")==lock["files"]["tapes.py"]
def make(name):
    if name!="dev":
        assert (base/"event-lock.json").is_file()
    assert name in cfg["seeds"]
    rows=[]
    for j in range(cfg["n"]):
        seed=cfg["seeds"][name]+j
        row=synth(seed,j%4,"train" if name=="dev" else "test")
        if name=="second" or (name=="dev" and j%8>=4):
            rng=np.random.default_rng(seed+1000000)
            for k in ("token","audio"):
                d=int(rng.integers(3,10));row[k][d:]=row[k][:-d].copy();row[k][:d]=0
            row["work"]=np.minimum(31,row["work"]+rng.integers(3,16,64).astype(np.float32))
        rows.append(row)
    data=contexts(pack(rows))
    x=np.concatenate([data[k] for k in ["token","visual","audio"]]+[data["work"][:,:,None]],axis=2).astype("<f4")
    assert x.shape==(cfg["n"],64,35)
    raw=x.tobytes();obs=base/(name+"-timing.f32.gz")
    if obs.exists():assert gzip.decompress(obs.read_bytes())==raw
    else:
        with obs.open("xb") as f:f.write(gzip.compress(raw,mtime=0))
    document={"obs":hashlib.sha256(raw).hexdigest(),"cases":[dict(group=j,mode=row["case"],events=row["events"]) for j,row in enumerate(rows)],"refs":{}}
    ctx=genroll(rows)
    for k in ("dual1","dual2"):
        choice=lock["selected"][k][0];assert choice["seed"]==17
        file=study/choice["path"];assert digest(file)==lock["files"][choice["path"]]
        m=restore(k,file);report,_,_,path=play(m,ctx,details=True)
        document["refs"][k]=dict(report=report,route=path.tolist())
    payload=json.dumps(document,default=lambda v:v.tolist() if hasattr(v,"tolist") else int(v),allow_nan=False).encode()
    dest=base/(name+"-truth.json.gz")
    if dest.exists():assert json.loads(gzip.decompress(dest.read_bytes()))==json.loads(payload)
    else:
        with dest.open("xb") as f:f.write(gzip.compress(payload,mtime=0))
    print(name,len(rows),x.shape,flush=True)
for name in sys.argv[1:]:make(name)
