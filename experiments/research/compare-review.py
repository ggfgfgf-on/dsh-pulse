"""Paired replay of fixed picture choices, not a live model benchmark."""
import argparse,hashlib,json,sys
from collections import Counter
from pathlib import Path
import cv2
import numpy as np

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parents[1]/"visual"))
from recovery import Recovery
from semantic_review import SemanticReview

PIN=[100,200,300,440]
EVENT="f80dca43-ab1c-4444-8951-405c1e4e9b4d"


def example(k,variant,groups,crops,topic):
    rng=np.random.default_rng((636117 if variant else 846310)+k)
    ids=[i for i,r in enumerate(groups) if r["category"]==topic and r["split"]=="test"]
    order=rng.permutation(ids);a,b,c=crops[order[:3]]
    spots=[(24,60),(130,106),(228,37)];indices=list(rng.permutation(3))
    if variant:
        kind=["turn","reverse","lighting","twin","empty","turn","flip","reverse","lighting","turn","flip","vanish"][k]
    else:
        kind=["same","scale","changed","vanish","twin","empty","same","scale","changed","same","empty","changed"][k]
    def frame(n):
        im=np.full((200,320,3),41,np.uint8);truth=None
        if n<8:im[40:88,32:96]=a;truth=(32,40,96,88)
        if n>=13:
            for spot,index in zip(spots,indices):
                target=index==0;tile=(a,b,c)[index]
                if kind=="empty" and target or kind=="vanish" and target and n>14:continue
                if kind=="twin" and index==1:tile=a
                w,h=(80,60) if kind=="scale" else (64,48)
                if kind=="changed":
                    tile=cv2.convertScaleAbs(tile,alpha=.78,beta=39)
                    w,h=72,50
                if target and kind in ("turn","flip","reverse","lighting"):
                    if kind in ("flip","reverse"):tile=cv2.flip(tile,1)
                    angle={"flip":0,"reverse":14,"turn":-27,"lighting":9}[kind]
                    tile=cv2.warpAffine(tile,cv2.getRotationMatrix2D((32,24),angle,.88),(64,48),borderMode=cv2.BORDER_REFLECT_101)
                    if kind in ("lighting","turn"):tile=cv2.convertScaleAbs(tile,alpha=.67,beta=39)
                x,y=spot;x+=n-13 if x<200 else -(n-13)
                im[y:y+h,x:x+w]=cv2.resize(tile,(w,h))
                if target and kind!="twin":truth=(x,y,x+w,y+h)
        return im,truth
    return frame

def measure(box,target):
    if not box:return "withheld" if target else "empty"
    if not target:return "false"
    x,y,r,b=target;l,t,u,v=[round(z*k/1000) for z,k in zip(box,(320,200,320,200))]
    i=max(0,min(r,u)-max(l,x))*max(0,min(b,v)-max(t,y))
    return "hit" if i/((r-x)*(b-y)+(u-l)*(v-t)-i)>=.5 else "wrong"


def simulate(frames,mode,answer,delay):
    tracker=Recovery(PIN) if mode!="model" else None
    review=SemanticReview(PIN,mode) if mode!="local" else None
    result=Counter();first=None
    for i in range(30):
        image,target=frames(i)
        if tracker:o=tracker.step(image,80*i)
        else:o=dict(status="searching",reason="review-wait",region=None,segment=1,scale="full")
        if review:
            # Hold evidence timing fixed across both assisted paths. Only the
            # measured frames after the choice are used to locate the object.
            packet={"event":EVENT,"images":True} if i==13 else None
            if i==13+delay:packet={"answer":dict(event=EVENT,**answer)}
            o=review.step(image,80*i,o,packet)
        if i>=13:
            mark=measure(o["region"],target);result[mark]+=1
            if mark=="hit" and first is None:first=i-13
    return result,first


if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("cache",type=Path,help="crops.npy verified by verify-real.py")
    cli.add_argument("--delay-frames",type=int,choices=range(1,31),default=3)
    args=cli.parse_args()
    cv2.setNumThreads(1);cv2.ocl.setUseOpenCL(False);cv2.setRNGSeed(1234)
    groups=json.loads((HERE/"real-objects.json").read_text(encoding="utf8"))
    crops=np.load(args.cache,allow_pickle=False)
    if crops.shape!=(len(groups),48,64,3) or crops.dtype!=np.uint8:raise ValueError("cache shape")
    if any(hashlib.sha256(c.tobytes()).hexdigest()!=r["pixels"] for c,r in zip(crops,groups)):
        raise ValueError("different photos")
    fixture=json.loads((HERE/"review-fixture.json").read_text(encoding="utf8"))
    for variant,key in enumerate(("basic","changed")):
        for mode in ("local","model","hybrid"):
            counts=Counter();first=[]
            for k,answer in enumerate(fixture[key]):
                frames=example(k,variant,groups,crops,fixture["categories"][k])
                stats,found=simulate(frames,mode,answer,args.delay_frames)
                counts.update(stats);first.append(found)
            print(json.dumps(dict(set=key,mode=mode,delayMs=80*args.delay_frames,results=counts,firstHits=first)),flush=True)
