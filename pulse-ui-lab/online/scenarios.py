"""Deterministic independent scenes; no renderer clock or pose is given to matching."""
import random


from adapter import WIDTH, HEIGHT
from fixture import picture, changes

POLICIES=("direct","fence","clear")
SCENES=("static","redraw","corner","move","burst","cover","twin","race","block","lag","stop")
HAZARDS=("twin","cover")
SPAN=456


def plan(n):
    if n not in (1,30):
        raise ValueError("expected pilot or full sample")
    rng=random.Random(56741 if n==1 else 700091)
    seeds=iter(rng.sample(range(100000,2000000),len(SCENES)*n))
    groups=[]
    for scene in SCENES:
        for j in range(n):
            seed=next(seeds)*3+j%3
            policies=list(POLICIES)
            rng.shuffle(policies)
            groups.append([(scene,seed,p) for p in policies])
    rng.shuffle(groups)
    return [r for group in groups for r in group]


def selection(seed):
    return (275 if seed%2 else 33,84,44,44)


def stimulus(scene,seed):
    base="corner" if scene in ("twin","stop","lag") else "move" if scene=="race" else scene
    for i,offset in enumerate(changes(base)):
        px=picture(seed,base,i)
        if scene=="twin" and i>=4:
            x,y,w,h=selection(seed)
            other=WIDTH-x-w
            px[y:y+h,other:other+w]=px[y:y+h,x:x+w]
        yield offset,px
