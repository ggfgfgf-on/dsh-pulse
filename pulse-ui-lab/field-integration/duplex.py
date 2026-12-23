"""One closed-loop benchmark, same exogenous tapes and deadline for every model."""
import sys,json,hashlib
from pathlib import Path
import numpy as np
import torch

base=Path(__file__).resolve().parent
root=base.parents[1]/"pulse-duplex"/"study"
sys.path.insert(0,str(root))
from validation import restore,play,genroll,synth
torch.set_num_threads(1)
lock=json.loads((root/"locked.json").read_bytes())
for file in ["validation.py","policy.py","refine.py","model.py","tapes.py"]:
    assert hashlib.sha256((root/file).read_bytes()).hexdigest()==lock["files"][file],file

def load(name):
    # First predeclared seed, no reselection based on observed scores.
    entry=lock["selected"][name][0];assert entry["seed"]==17
    path=entry["path"];assert hashlib.sha256((root/path).read_bytes()).hexdigest()==lock["files"][path]
    return restore(name,root/path)

def stress(mode):
    rows=[synth(15022301+i,i%4,"test") for i in range(256)]
    if mode=="shift":
        for i,row in enumerate(rows):
            rng=np.random.default_rng(15101990+i)
            # Missing earlier bins are not back-filled after the delayed stream starts.
            for key in ("audio","token"):
                d=int(rng.integers(3,10));row[key][d:]=row[key][:-d].copy();row[key][:d]=0
            row["work"]+=rng.integers(3,16,64).astype(np.float32)
    return genroll(rows)

@torch.inference_mode()
def run():
    bench={k:stress(k) for k in ("regular","shift")};metrics={}
    for name in ("fixed","ewma","dual1","dual2","ltc64","cfc64","gdn64","gru64","lstm64","transformer64","hybrid64","hybrid64-visual","hybrid64-noaudio","hybrid64-notoken"):
        model=load(name) if name in lock["selected"] else name
        if not isinstance(model,str):
            x=torch.randn((4,12,44),generator=torch.Generator().manual_seed(23))
            alt=x.clone();alt[1:]=0;alt[:,7:]*=-2
            for a,b in zip(model(x),model(alt),strict=True):
                assert torch.isfinite(a).all() and torch.allclose(a[0,:7],b[0,:7],atol=1e-5),name
        scores={}
        for kind,env in bench.items():
            report,loss,miss,route=play(model,env,details=True)
            assert route.shape==(256,13) and np.all(np.diff(route)<=8)
            report["pathSha"]=hashlib.sha256(route.astype("u1").tobytes()).hexdigest()
            scores[kind]=report
        metrics[name]=scores
    return dict(ids=["N08","N09","N10","N11"],tapes=256,checks=13,seed=17,rows=metrics)

if __name__=="__main__":
    out=run();path=base/"duplex-score.json"
    if path.exists():assert json.loads(path.read_bytes())==out
    else:
        with path.open("x") as f:json.dump(out,f,allow_nan=False,indent=2)
    print([(n,round(s["regular"]["score"],3),round(s["shift"]["score"],3)) for n,s in out["rows"].items()])
