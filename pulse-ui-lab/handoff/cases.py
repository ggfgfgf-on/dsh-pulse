"""Self-drawn controls. Only the scripted responder and scorer know the selected pose."""
import math
import random

import cv2

from wire import Handoff,WIDTH,HEIGHT
from fixture import picture
from scenarios import selection


CASES=("steady","corner","nudge","walk","hidden-return","flash-twin","twin","cover","jump",
       "origin-twin","silent","pause","late","stop","cut","race","after-twin")
SPAN=316
SAFE=("steady","corner","nudge","walk","after-twin")


def plan(n):
    if n not in (1,30):raise ValueError("invalid sample size")
    rng=random.Random(920441 if n==30 else 5520)
    lo=7000000 if n==30 else 6800000
    seeds=iter(rng.sample(range(lo,lo+100000),n*len(CASES)))
    blocks=[]
    for scene in CASES:
        for i in range(n):
            seed=next(seeds)*3+i%3
            modes=list(Handoff.MODES)
            rng.shuffle(modes)
            blocks.append([(scene,seed,m) for m in modes])
    rng.shuffle(blocks)
    return [trial for block in blocks for trial in block]


def normalized(box):
    x,y,w,h=box
    return (math.ceil(x*1000/WIDTH),math.ceil(y*1000/HEIGHT),
            (x+w)*1000//WIDTH-1,(y+h)*1000//HEIGHT-1)


def scripted(scene,seed):
    # A controlled, correct model proposal for the ORIGINAL image, even on a later move.
    line="box "+" ".join(map(str,normalized(selection(seed))))
    if scene=="pause":line="pause"
    return line,(237 if scene=="late" else 124)


def draw(scene,seed):
    x,y,w,h=selection(seed)
    for i in range(1 if scene=="silent" else 8):
        pos=0
        if scene=="nudge" and i>=2:pos=1
        if scene=="walk":pos=i
        if scene=="jump" and i>=2:pos=16
        frame=picture(seed,"burst",pos)
        if scene=="corner":frame[7:9,8:10]=(231,105+i*9,85,255)
        if scene=="hidden-return" and i in (1,2):frame[y:y+h,x:x+w]=frame[0,0]
        if scene=="cover" and i>=2:
            cv2.rectangle(frame,(x+1,y),(x+32,y+43),(92,92,92,255),-1)
        if ((scene=="flash-twin" and i in (1,2)) or (scene=="twin" and i>=2) or
                (scene=="origin-twin" and i==0) or (scene=="after-twin" and i>=6)):
            opposite=WIDTH-x-w
            frame[y:y+h,opposite:opposite+w]=frame[y:y+h,x:x+w]
        yield i*40,frame
