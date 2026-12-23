from __future__ import annotations
import math, json
from pathlib import Path
import numpy as np
import torch

def rng(seed):return np.random.default_rng(seed)
def make(n,seed,seq=96,scenario="standard"):
    r=rng(seed); token=np.zeros((n,seq,10),np.float32);visual=np.zeros((n,seq,16),np.float32);audio=np.zeros((n,seq,8),np.float32);history=np.zeros((n,seq,10),np.float32);dt=np.zeros((n,seq),np.float32)
    yv=np.zeros_like(visual);yi=np.zeros((n,seq),np.float32);ym=np.zeros((n,seq),np.float32);yr=np.zeros((n,seq),np.float32);yh=np.zeros((n,seq),np.float32);reset=np.zeros((n,seq),np.bool_)
    for b in range(n):
        phase=r.random()*6.28;speed=.02+r.random()*.11;events=[]
        for _ in range(7):events.append((r.integers(12,seq-8),r.integers(4,15),1 if r.random()>.18 else 2))
        events.sort();last_event=-1;last_interval=.8;pending=0.
        for t in range(seq):
            step=float(r.uniform(.016,.145) if scenario!="shifted" else r.uniform(.008,.26));dt[b,t]=step
            phase+=speed*step*(1.7 if scenario=="shifted" else 1.)
            event=next(((at,dur,kind) for at,dur,kind in events if at<=t<at+dur),None)
            future=next(((at,dur,kind) for at,dur,kind in events if t<at<=t+7),None)
            change=abs(math.sin(phase)-math.sin(phase-speed*step))
            motion=min(1,change*3.2+r.random()*.03)
            # Visual features: motion, phase, coarse luminance/edge/color blocks.
            visual[b,t]=[motion,math.sin(phase),math.cos(phase),float(event is not None),float(bool(event and event[2]==1)),float(bool(event and event[2]==2)),
                (t%12)/11, r.random()*.15, float(future is not None),0.,
                float(scenario=="shifted"),float(scenario=="unannounced"),float(event is not None and t%3==0),speed,step,1.]
            # Token stream features: prefix shape, pause, command type and generation age.
            kind=(t+int(phase*3))%4; prefix=(t%9)/8;rate=1/(step+.002)
            token[b,t]=[kind==0,kind==1,kind==2,kind==3,prefix,min(1,rate/80),float(pending>0),0.,float(event is not None),float(t%5==0)]
            voice=(t%23<3) or (event is not None and r.random()<.45);barge=bool(voice and t%17==0)
            audio[b,t]=[voice,barge,float(event is not None),0.,r.random(),min(1,rate/100),float(scenario=="shifted"),1.]
            history[b,t]=[pending,last_interval,1 if last_event>=0 else 0,((t-last_event)/20 if last_event>=0 else 1),float(barge),float(event is not None),0.,step,rate/100,1.]
            yv[b,t]=visual[b,min(seq-1,t+7)]
            imminent=future is not None
            yi[b,t]=.15 if imminent else (0.95 if scenario=="unannounced" else .8)
            ym[b,t]=float(imminent and future[2]==1 and (step>.08 or scenario=="shifted"))
            yr[b,t]=float(event is not None and event[2]==1)
            yh[b,t]=float(barge)
            if event is not None:last_event=t
            pending=max(0.,pending-step);pending+=.04 if event is not None else 0
            last_interval=yi[b,t]
        reset[b,0]=True
    return {"token":torch.from_numpy(token),"visual":torch.from_numpy(visual),"audio":torch.from_numpy(audio),"history":torch.from_numpy(history),"dt":torch.from_numpy(dt),"future_visual":torch.from_numpy(yv),"interval":torch.from_numpy(yi),"miss":torch.from_numpy(ym),"ready":torch.from_numpy(yr),"handoff":torch.from_numpy(yh),"reset":torch.from_numpy(reset)}

def save(path,data):
    torch.save(data,path)
def main():
    Path("data").mkdir(exist_ok=True)
    plan=json.loads(Path("plan.json").read_text())
    for split,n,seed in [("train",1200,1401),("val",300,2401),("test",600,3401)]:
        save(f"data/{split}.pt",{"standard":make(n//3,seed,scenario="standard"),"shifted":make(n//3,seed+1,scenario="shifted"),"unannounced":make(n-n//3*2,seed+2,scenario="unannounced")})
    print("saved train/val/test")
if __name__=="__main__":main()
