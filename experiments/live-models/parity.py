"""Compare incremental execution to the frozen 64-frame policy, never feeding its next index to the model."""
import argparse, json, sys, tempfile, time
from pathlib import Path
import numpy as np
import torch
if not __debug__:raise SystemExit("Keep assertions enabled")
ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/"authoring/runtime"))
sys.path.insert(0,str(ROOT/"experiments/research"))
from engine import CAT, open_model
import replay

def walk(model, rgb, obs, blank=False):
    path=[0];flags=[];timings=[]
    model.reset()
    for j in range(12):
        tick=path[-1];start=time.perf_counter_ns()
        out=model.step(tick*16,float(obs["work"][0,tick]),grid=obs["visual"][0,tick],rgb=rgb[tick],
                       token=None if blank else obs["token"][0,tick],audio=None if blank else obs["audio"][0,tick])
        timings.append(round((time.perf_counter_ns()-start)/1e6,4))
        assert out["depth"]==j+1 and out["interval"]%16==0
        flags.append(out["reason"]);path.append(tick+out["interval"]//16)
    replay.validate(path)
    return path,flags,timings

@torch.inference_mode()
def run(options):
    expected={};rgb,obs=replay.prepare(replay.fixture())
    torch.set_num_threads(1);torch.manual_seed(17)
    for family in replay.BANK:
        with replay.pinned(options.root.resolve(),family):
            for label,f in replay.load_family(family).items():expected[label]=f(rgb,obs)
    result=[]
    for route,spec in CAT["routes"].items():
        label=spec["area"]+"-"+spec["head"]
        with tempfile.TemporaryDirectory(prefix="pulse-parity-") as directory:
            with open_model(options.pack.resolve(),route,Path(directory).resolve(),options.device) as model:
                path,flags,_=walk(model,rgb,obs)
                assert path==expected[label],(route,path,expected[label])
                clean,_,_=walk(model,rgb,obs,True)
                other=rgb.copy();other[32:]=255-other[32:]
                altered={k:v.copy() for k,v in obs.items()}
                for k,v in altered.items():v[:,32:]=(40 if k=="work" else 1)-v[:,32:]
                changed,_,_=walk(model,other,altered,True)
                boundary=next(i for i,t in enumerate(clean) if t>=32)
                assert changed[:boundary+1]==clean[:boundary+1]
                repeated,_,timings=walk(model,rgb,obs,True);assert clean==repeated
                result.append(dict(route=route,label=label,full=path,blank=clean,prefix=boundary,
                                   ms=timings,usable=flags.count("ok")))
    return dict(device=options.device,torch=torch.__version__,routes=result)

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("pack",type=Path)
    p.add_argument("--root",type=Path,default=ROOT.parent);p.add_argument("--device",choices=["cpu","cuda"],default="cpu")
    print(json.dumps(run(p.parse_args()),allow_nan=False))
