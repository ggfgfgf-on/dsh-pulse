"""Precommitted 96 paired scenes. No event label, seed or future frame is sent to a policy."""
from pathlib import Path
import argparse, json, random, tempfile, sys
import numpy as np
import torch

if not __debug__: raise SystemExit("Assertions required")
ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/"authoring/runtime"))
from automatic import sampling_model, AUTO

FIRST=60201 if "--confirm" in sys.argv else 60001
GROUPS=("progress","decoy","low","stress")
POLICIES=("fixed","sync","value","filter",*AUTO)
def generate(seed):
    rng=random.Random(seed);group=GROUPS[(seed-FIRST)//24]
    period=rng.randint(10,21);phase=rng.randint(6,period);width=rng.randint(2,4)
    times=[];tick=phase
    while tick+width<64:
        times.append([tick,tick+width]);tick+=period+rng.choice([-2,-1,0,1,2])
    x,y=rng.randint(2,24),rng.randint(13,21);shift=rng.randint(0,11)
    images=[];work=[]
    for t in range(64):
        base=25 if group!="stress" or t<35 else 150
        frame=np.full((32,48,3),base,np.uint8)
        if group!="low":
            frac=((t-phase)%period)/period if group=="progress" else ((t+shift)%11)/11
            frame[2:8,2:2+round(43*frac)]=[72,150,197]
        if group=="stress" and t>27:
            frame[9:14,::2]=[110,170,120] if t%3 else [12,55,85]
        if any(a<=t<b for a,b in times):
            frame[y:y+7,x:x+16]=[40,202,84] if group!="low" else [34,58,43]
        images.append(frame)
        work.append((25 if 14<=t<22 else 13 if 36<=t<47 else 4) if group=="stress" else rng.randint(2,7))
    return group,times,images,work

def run_one(policy,model,images,costs):
    path=[0];details=[]
    if model:model.reset()
    for j in range(12):
        t=path[-1];frame=images[t]
        if model:
            grid=(frame.astype(np.float32)@np.array([.299,.587,.114],np.float32)).reshape(4,8,4,12).mean((1,3)).ravel()/255.
            args={"rgb":frame} if model.pixels else {"grid":grid}
            out=model.step(t*16,costs[t],**args)
            chosen=out.get("choice",policy);basis=out.get("basis","manual")
            weak=out["reason"]!="ok";desired=5 if weak else out["interval"]//16
            next_tick=max(t+2,63-8*(11-j),min(t+desired,t+8,63-2*(11-j)))
            details.append([chosen,basis,weak,int(out["depth"]),out["interval"],costs[t]])
        else:next_tick=round((j+1)*63/12)
        assert 2<=next_tick-t<=8;path.append(next_tick)
    assert path[-1]==63
    return path,details

def run(pack):
    scenes={seed:generate(seed) for seed in range(FIRST,FIRST+96)}
    report={"scenes":[[seed,s[0],s[1]] for seed,s in scenes.items()],"rows":{},"prefixChecks":0}
    def test(policy,m):
        rows=[]
        for seed,(_,events,images,costs) in scenes.items():
            path,detail=run_one(policy,m,images,costs)
            if policy in AUTO:
                variant=images[:32]+[255-f for f in images[32:]]
                alt,tags=run_one(policy,m,variant,costs[:32]+[30]*32)
                cut=next(i for i,t in enumerate(path) if t>=32)
                assert alt[:cut+1]==path[:cut+1] and detail[:cut]==tags[:cut]
                report["prefixChecks"]+=1
            latency=[next(((n-a)*16 for n in path if a<=n<b),None) for a,b in events]
            rows.append([seed,path,detail,latency])
        report["rows"][policy]=rows
        print(policy,sum(x is not None for r in rows for x in r[-1]),sum(len(r[-1]) for r in rows),flush=True)
    torch.set_num_threads(1);torch.set_num_interop_threads(1)
    for name in POLICIES:
        if name=="fixed":test(name,None);continue
        with tempfile.TemporaryDirectory(prefix="pulse-paired-") as root:
            with sampling_model(pack,name,Path(root).resolve(),"cpu") as m:test(name,m)
    return report

if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("pack",type=Path);p.add_argument("--record",action="store_true");p.add_argument("--confirm",action="store_true");args=p.parse_args()
    data=run(args.pack.resolve())
    if args.record:
        dest=ROOT/"results/auto-sampler-dev"/("confirm.json" if args.confirm else "paired.json");dest.parent.mkdir(exist_ok=True,parents=True)
        with dest.open("x",encoding="utf8",newline="\n") as f:json.dump(data,f,indent=1);f.write("\n")
