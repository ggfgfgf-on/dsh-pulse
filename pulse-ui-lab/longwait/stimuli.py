"""Application-only scene code. The estimator sees neither the poses nor the script."""
import random

import cv2

from setup_lab import WIDTH,normalized,selection
from fixture import picture

POSITIVE=("steady","corner","slide","travel","reverse")
NEGATIVE=("twin","vanish","broken","gap","silent","stop","pause","race")
CASES=POSITIVE+NEGATIVE
DELAYS=(1050,2050,3050)
PERIOD=50
TEXTS=("Find the turquoise open circular symbol with a dot inside, not the blue ring.",
       "Find the turquoise lightning bolt, not the blue ring.",
       "Find the turquoise pause button with two vertical dark slots, not the blue ring.")


def plan(mode):
    if mode=="flash":
        return [(scene,602100+i,0) for i,scene in enumerate(("steady","slide","travel","twin","vanish",
                "reverse","corner","slide","broken","steady","travel","reverse"))]
    if mode not in ("pilot","run"):raise ValueError("bad run mode")
    n=18 if mode=="run" else 1
    rng=random.Random(801173 if mode=="run" else 801174)
    seeds=iter(rng.sample(range(8000000,8900000),len(CASES)*n))
    tasks=[(scene,3*next(seeds)+(i//3+j)%3,DELAYS[i%3] if mode=="run" else 1050)
           for j,scene in enumerate(CASES) for i in range(n)]
    rng.shuffle(tasks)
    return tasks


def script(scene,seed):
    return "pause" if scene=="pause" else "box "+" ".join(map(str,normalized(selection(seed))))


def position(scene,i):
    if scene=="slide":return min(i//3,9)
    if scene=="travel":return min(i//2,21)
    if scene=="reverse":return 12-abs(i%24-12)
    return 0


def image(scene,seed,i):
    step=position(scene,i)
    data=picture(seed,"burst",step)
    # Keep the renderer blank outside simple, isolated high-contrast shapes.
    x,y,w,h=selection(seed)
    if scene=="corner":data[6:8,6:8]=(180,120+i%90,51,255)
    if scene in ("twin","broken") and 3<=i<=5:
        other=WIDTH-x-w;data[y:y+h,other:other+w]=data[y:y+h,x:x+w]
    if scene=="broken" and i>5:
        data[y:y+h,x:x+w]=data[0,0]
        cv2.rectangle(data,(x+5,y+4),(x+w-6,y+h-5),(170,122,31,255),-1)
    if scene=="vanish" and i in (4,5):data[y:y+h,x:x+w]=data[0,0]
    return data


def frames(scene,seed,span):
    for i,offset in enumerate(range(0,span-12,PERIOD)):
        if scene=="silent" and i:break
        if scene=="gap" and i in (4,5,6):continue
        yield i,offset,image(scene,seed,i)
