"""Independent shared-cadence episodes. Labels/true periods remain in scorer-only metadata."""
from pathlib import Path
import numpy as np,torch,json,hashlib
P=json.loads(Path("protocol.json").read_text())
T=64;H=32;W=48;MS=np.arange(T)*16
def rgen(seed):return np.random.default_rng(seed)
def color(style):
    return [(np.array([25,32,43]),np.array([55,62,73]),np.array([70,132,184]),2,2,44,4),
      (np.array([242,236,225]),np.array([202,196,185]),np.array([117,28,90]),24,2,40,4),
      (np.array([24,48,38]),np.array([39,94,77]),np.array([229,163,61]),6,3,39,3)][style]
def episode(seed,mode,style):
    rng=rgen(seed);i=rng.integers;pa=int(i(121,154));pb=int(i(203,251))
    if rng.random()<.5:pa,pb=pb,pa
    if mode==0:pa=pb=int(i(134,231))
    phase=float(rng.random());history=[];freq=[];events=[];cue=np.zeros(T,bool);p=pa;length=int(i(3,9))
    change=int(i(14,43))
    for t in range(T):
        if mode==1 and t>=change:p=pb
        elif mode==2:p=pa+(pb-pa)*np.clip((t-change)/18,0,1)
        elif mode==3:p=pa if int(t/11)%2==0 else pb
        if t:phase+=16/p
        if phase>=1:
            phase-=1;end=min(64,t+length);events.append((t,end));cue[t:end]=True
            if mode==3:p=int(i(122,251))
        history.append(phase);freq.append(1000/p)
    age=i(2,15,T);age[0]=-1
    theta=np.asarray(history,dtype=np.float32);omega=np.asarray(freq,dtype=np.float32)
    bg,track,bar,y,x,width,height=color(style)
    rgb=np.empty((T,H,W,3),np.uint8);blank=np.empty_like(rgb);black=np.empty_like(rgb);contrast=np.empty((T,3),np.float32)
    for t in range(T):
        frame=np.empty((H,W,3),np.uint8);frame[:]=bg
        # Clutter moves independently from signal and rate.
        for j in range(3):
            yy=10+j*5;xx=(t*(j+2)*2+7*j+seed%11)%41;frame[yy:yy+1,xx:xx+5]=np.clip(bg.astype(int)+29,0,255)
        barpos=np.clip(theta[t]*width-np.arange(width),0,1);raster=track[None]+barpos[:,None]*(bar-track)[None]
        frame[y:y+height,x:x+width]=raster[None].astype(np.uint8)
        if cue[t]:frame[16:22,19:29]=[60,179,113]
        stripe=frame.copy();stripe[y:y+height,x:x+width]=bg
        full=np.empty_like(frame);full[:]=[28,33,43]
        rgb[t]=frame;blank[t]=stripe;black[t]=full
        lum=lambda q:(.2126*q[...,0].astype(np.float32)+.7152*q[...,1].astype(np.float32)+.0722*q[...,2].astype(np.float32))
        contrast[t,0]=np.std(lum(frame[:,0:12]))/40
        contrast[t,1]=np.std(lum(stripe[:,0:12]))/40
        contrast[t,2]=np.std(lum(full[:,0:12]))/40
    return dict(rgb=rgb,stripe=blank,black=black,contrast=contrast,age=age.astype(np.float32),phase=theta,omega=omega,cue=cue,events=np.array(events,dtype=np.int16),mode=mode,style=style,seed=seed,change=change,period0=pa,period1=pb,y=y,x=x,w=width,h=height)

def generate(split):
    n=P[split+"Groups"];seed=P[split+"Seed"];rows=[]
    for j in range(n):
        mode=j%4;style=(j//4)%3;rows.append(episode(seed+j,mode,style))
    dest=Path("raw")/(split+".pt");dest.parent.mkdir(exist_ok=True)
    if dest.exists() and "--refresh" not in __import__("sys").argv:raise FileExistsError(dest)
    temp=dest.with_suffix(".new");torch.save(rows,temp);temp.replace(dest)
    print(split,n,"timelines",sum(len(x["events"]) for x in rows),"bytes",dest.stat().st_size,flush=True)

if __name__=="__main__":
    import sys
    if "--held" in sys.argv:
        assert Path("lock.json").is_file();generate("test")
    else:
        for split in ["train","validation"]:generate(split)
