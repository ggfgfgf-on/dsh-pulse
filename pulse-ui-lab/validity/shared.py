"""No external capture target. One independent lifetime clock per fixture trial."""
import ctypes as c
import random
import sys
from pathlib import Path

BASE=Path(__file__).resolve().parent
ONLINE=BASE.parent/"online"
sys.path.insert(0,str(ONLINE))
from adapter import MS,Tick,REASONS
from session import SessionCamera
from validity import Validity
from phase_guard import PhaseGuard
from fixture import picture
from scenarios import SCENES as ORIGINAL, stimulus as baseline


SCENES=(*ORIGINAL,"turn","tempo")
ARMS=Validity.RULES


def plan(repeats):
    if repeats not in (1,30):raise ValueError("invalid sample size")
    rng=random.Random(381241 if repeats==30 else 971)
    lo=5500000 if repeats==30 else 5100000
    unique=iter(rng.sample(range(lo,lo+350000),len(SCENES)*repeats))
    groups=[]
    for scene in SCENES:
        for j in range(repeats):
            seed=3*next(unique)+j%3
            arms=list(ARMS)
            rng.shuffle(arms)
            groups.append([(scene,seed,p) for p in arms])
    rng.shuffle(groups)
    return [t for group in groups for t in group]


def render(scene,seed):
    if scene=="turn":
        for i in range(21):
            # Reverse at 200 ms; no instantaneous large teleport.
            pos=i if i<=10 else 20-i
            frame=picture(seed,"burst",pos)
            frame[8:10,8:10]=(195,80+i,120,255)
            yield i*20,frame
    elif scene=="tempo":
        # Slow start, acceleration to 16 ms, then decelerate and coast.
        for i,ms in enumerate((0,40,80,120,136,152,168,184,200,216,232,248,264,280,320,360,400)):
            yield ms,picture(seed,"burst",i)
    else:
        yield from baseline(scene,seed)


class TimedCamera(SessionCamera):
    def __init__(self,dll):
        super().__init__(dll)
        self.commit=self.lib.commit_bounded
        self.commit.restype=c.c_int
        self.commit.argtypes=[Tick,Tick,c.c_int,c.c_int,c.c_int,c.c_int,c.c_int,c.POINTER(Tick)]

    def bounded(self,epoch,seq,box,ttl):
        out=(Tick*3)()
        code=self.commit(epoch,seq,ttl,*(box or (0,0,0,0)),out)
        reason="aged" if code==7 else REASONS[code]
        return dict(reason=reason,at=out[0],latest=out[1],until=out[2])
