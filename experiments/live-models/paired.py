"""Equal-budget held-out synthetic inputs. Only current frames enter the live policy."""
import argparse, json, random, sys, tempfile
from pathlib import Path
import numpy as np
import torch
ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/"authoring/runtime"))
from engine import CAT,open_model

if not __debug__:raise SystemExit("Assertions required")

def scene(seed):
    rng=random.Random(seed);hint=seed<59055
    period=rng.choice([11,13,15,17,19,21]);first=rng.randint(7,period+3)
    width=rng.randint(2,4);starts=[]
    while first+width<=63:
        starts.append(first);first+=period+rng.choice([-1,0,0,1])
    shift=rng.randint(1,6);events=[(t,t+width) for t in starts]
    def frame(t):
        # Simulated progress and status illumination. No hit flag, onset, or progress value leaves this function.
        image=np.full((32,48,3),[28,36,50],dtype=np.uint8)
        if hint:
            next_on=next((a for a in starts if a>t),starts[-1]+period)
            position=max(0,min(1,1-(next_on-t)/period))
        else:position=((t+shift)%9)/9
        image[2:7,2:2+round(44*position)]=[82,137,194]
        image[14:22,13+shift:30+shift]=[21,195,86] if any(a<=t<b for a,b in events) else [43,69,80]
        return image
    return hint,events,frame

def run_one(model,seed):
    hint,events,frame=scene(seed);path=[0];weak=0
    if model is not None:model.reset()
    for j in range(12):
        t=path[-1]
        if model is None:nxt=round((j+1)*63/12)
        else:
            image=frame(t)
            luminance=image.astype(float)@np.array([.299,.587,.114])
            grid=(luminance.reshape(4,8,4,12).mean((1,3))/255).ravel()
            result=model.step(t*16,4+(t%5),grid=grid,rgb=image)
            gap=result["interval"]//16
            if result["reason"]!="ok":weak+=1;gap=5
            nxt=max(t+2,63-(11-j)*8,min(t+gap,t+8,63-(11-j)*2))
        assert 2<=nxt-t<=8;path.append(nxt)
    assert len(path)==13 and path[-1]==63
    # Compare exactly the same complete event windows after collecting all decisions.
    latencies=[next(((t-a)*16 for t in path if a<=t<b),None) for a,b in events]
    return dict(seed=seed,hint=hint,events=events,path=path,weak=weak,latencies=latencies)

def main(pack):
    output={};seeds=range(59031,59079)
    torch.set_num_threads(1);torch.set_num_interop_threads(1)
    output["fixed"]=[run_one(None,seed) for seed in seeds]
    for route in CAT["routes"]:
        with tempfile.TemporaryDirectory(prefix="pulse-equal-") as directory:
            with open_model(pack,route,Path(directory).resolve()) as m:
                output[route]=[run_one(m,seed) for seed in seeds]
        print(route,sum(x is not None for r in output[route] for x in r["latencies"]),flush=True)
    return dict(synthetic=True,device="cpu",tickMs=16,budget=13,rows=output)

if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("pack",type=Path);p.add_argument("--record",action="store_true");a=p.parse_args()
    result=main(a.pack.resolve())
    if a.record:
        with (ROOT/"results/live-models-dev/paired.json").open("x",encoding="utf8",newline="\n") as f:
            json.dump(result,f,indent=1,allow_nan=False);f.write("\n")
