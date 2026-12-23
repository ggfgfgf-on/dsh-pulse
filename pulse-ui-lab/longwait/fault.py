"""Native readback, changed geometry and re-selection on an explicitly new epoch."""
import sys
import time
from pathlib import Path

import cv2
import numpy as np

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from setup_lab import MS,Continuity,Gate,normalized,selection
from stimuli import image
from score import require


def grab(cam,epoch,px):
    cam.render(px)
    require(cam.lib.wait_ready(epoch,cam.clock()+300*MS)==1,"missing fixture image")
    raw,event,_=cam.read(epoch)
    return cv2.cvtColor(raw,cv2.COLOR_BGRA2BGR),event


def begin(cam,epoch,px):
    cam.render(np.full_like(px,(31,31,31,255)))
    time.sleep(.04)
    cam.arm(epoch);cam.begin(epoch,cam.clock()+800*MS)
    frame,e=grab(cam,epoch,px)
    b=Continuity(epoch,"target",cam.geometry(),frame,e["seq"],e["arrived"]/MS)
    b.request();b.prepare()
    require(cam.finish(epoch,e["seq"],1)["reason"]=="held","source bound")
    return b


def close(cam,epoch,bridge):
    cam.seal(epoch)
    bridge.stop("cancelled")
    result=cam.stop()
    require(not result["inputs"] and not cam.marker(epoch),"old marker")
    return result


def check(dll):
    seed=804
    px=image("steady",seed,0)
    box=selection(seed)
    l,t,r,b=normalized(box)
    def message(epoch):return dict(kind="candidate",id=epoch,left=l,top=t,right=r,bottom=b)
    with Gate(dll) as cam:
        first=begin(cam,1,px)
        a,e=grab(cam,1,image("twin",seed,4))
        first.frame(a,1,cam.geometry(),e["seq"],e["arrived"]/MS)
        require(cam.finish(1,e["seq"],0)["reason"]=="held","published before reply")
        require(first.accept(message(1),cam.clock()/MS,cam.geometry(),"target")=="ambiguous","forgot twin")
        require(first.accept(message(1),cam.clock()/MS,cam.geometry(),"target")=="inactive","automatic retry")
        close(cam,1,first)
        second=begin(cam,2,px)
        rx=cam.clock()
        require(second.accept(message(1),rx/MS,cam.geometry(),"target")=="foreign","prior generation")
        require(second.accept(message(2),rx/MS,cam.geometry(),"target")=="confirm","fresh selection refused")
        a,e=grab(cam,2,px)
        current=second.frame(a,2,cam.geometry(),e["seq"],e["arrived"]/MS)
        require(current and cam.finish(2,e["seq"],2,rx,*current)["reason"]=="shown","explicit handoff")
        require(cam.finish(1,e["seq"],2,rx,*current)["reason"]=="cancelled","prior ticket")
        require(cam.marker(2)[2:]==list(current[0]),"late reply changed marker")
        close(cam,2,second)
        third=begin(cam,3,px)
        _,before=grab(cam,3,px)
        require(cam.finish(3,before["seq"],2,cam.clock(),box,75)["reason"]=="unbound","pre-reply image")
        close(cam,3,third)
        fourth=begin(cam,4,px)
        rx=cam.clock()
        _,ticket=grab(cam,4,px)
        cam.lib.change_fixture_size.argtypes=[]
        require(cam.lib.change_fixture_size()==1 and not cam.geometry(),"resize not realized")
        require(fourth.accept(message(4),rx/MS,cam.geometry(),"target")=="geometry","stale geometry")
        require(cam.finish(4,ticket["seq"],2,rx,box,75)["reason"] in ("cancelled","geometry"),"old window bound")
        close(cam,4,fourth)
    with Gate(dll) as cam:
        last=begin(cam,5,px)
        require(last.accept(message(5),cam.clock()/MS,cam.geometry(),"revised")=="task-changed","retarget ignored")
        close(cam,5,last)
    print("OK: ambiguity, explicit new selection, old epoch, marker readback, pre-reply image, real resize, reopen, changed task")


if __name__=="__main__":check(sys.argv[1])
