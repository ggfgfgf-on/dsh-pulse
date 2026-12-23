"""Shared deterministic fixture specification. The camera never reads the expected log."""
import random

import cv2
import numpy as np

from native import WIDTH, HEIGHT


SCENES=("static","redraw","corner","move","burst","block","cover","stop")
SPAN=456
PERIOD=24
SKIP=(120,264)


def schedule(repeats):
    rng=random.Random(198711 if repeats==30 else 592)
    rows=[(name,3*seed+i%3) for name in SCENES for i,seed in enumerate(rng.sample(range(1,1000000),repeats))]
    rng.shuffle(rows)
    return rows


def changes(scene):
    if scene=="static":
        return [0]
    return list(range(0,401,16 if scene=="burst" else 40))


def picture(seed,scene,index):
    rng=random.Random(seed)
    px=np.empty((HEIGHT,WIDTH,4),np.uint8)
    px[:]=(rng.randrange(28,54),rng.randrange(17,38),rng.randrange(12,35),255)
    ink=(rng.randrange(105,220),rng.randrange(165,245),37,255)
    pose=0 if scene in ("static","redraw","corner") else index
    x=55+pose*(9 if scene=="burst" else 23)
    if seed%2:
        x=WIDTH-x
    y=106+round(15*np.sin(pose*.7))
    cv2.rectangle(px,(15,18),(WIDTH-16,25),(129,113,88,255),-1)
    cv2.circle(px,(112,171),13,(231,140,50,255),3)
    if seed%3==0:
        cv2.ellipse(px,(x,y),(17,17),0,32,315,ink,4)
        cv2.circle(px,(x,y),5,ink,-1)
    elif seed%3==1:
        glyph=np.array([[2,-20],[-14,3],[-2,3],[-8,20],[15,-4],[3,-4],[10,-20]],np.int32)
        cv2.fillPoly(px,[glyph+np.array([x,y],np.int32)],ink)
    else:
        cv2.rectangle(px,(x-14,y-17),(x+14,y+17),ink,-1)
        for dx in (-5,5):
            cv2.line(px,(x+dx,y-8),(x+dx,y+8),(30,18,12,255),3)
    if scene=="cover" and index>=4:
        cv2.rectangle(px,(x-17,y-21),(x+9,y+21),(95,95,95,255),-1)
    if scene=="corner":
        px[8:10,8:10]=(192,95,50+index*10,255)
    return px
