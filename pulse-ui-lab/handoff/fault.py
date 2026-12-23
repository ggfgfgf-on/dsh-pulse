"""Explicit generation, resize, duplicate and pre-response attacks on the private source."""
import sys
import time
from pathlib import Path

import cv2
import numpy as np

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from wire import Handoff,Gate,MS
from cases import draw,selection,normalized
from score import require


def take(cam,epoch,px):
    cam.render(px)
    require(cam.lib.wait_ready(epoch,cam.clock()+400*MS)==1,"missing frame")
    bgra,e,_=cam.read(epoch)
    return cv2.cvtColor(bgra,cv2.COLOR_BGRA2BGR),e


def begin(cam,epoch,px):
    cam.render(np.full_like(px,(31,31,31,255)))
    time.sleep(.035)
    cam.arm(epoch);cam.begin(epoch,cam.clock()+750*MS)
    image,event=take(cam,epoch,px)
    h=Handoff("chain",epoch,cam.geometry(),image,event["seq"],event["arrived"]/MS)
    h.request("test")
    require(cam.finish(epoch,event["seq"],1)["reason"]=="held","source published")
    return h


def end(cam,epoch):
    cam.seal(epoch)
    report=cam.stop()
    require(cam.marker(epoch) is None and report["inputs"]==0,"uncleared marker or input")
    return report["failure"]


def check(dll):
    seed=101
    px=next(draw("steady",seed))[1]
    box=selection(seed)
    l,t,r,b=normalized(box)
    def message(epoch):return dict(kind="candidate",id=epoch,left=l,top=t,right=r,bottom=b)
    with Gate(dll) as cam:
        first=begin(cam,1,px)
        _,before=take(cam,1,px)
        require(cam.finish(1,before["seq"],2,cam.clock(),box,75)["reason"]=="unbound","old evidence admitted")
        require(not end(cam,1),"capture fault")
        first.stop("cut")
        second=begin(cam,2,px)
        arrived=cam.clock()
        require(second.accept(message(1),arrived/MS,cam.geometry())=="foreign","foreign response")
        require(first.accept(message(1),arrived/MS,cam.geometry())=="inactive","late reply")
        require(second.accept(message(2),arrived/MS,cam.geometry())=="confirm","fresh selection not admitted")
        image,e=take(cam,2,px)
        position,_=second.frame(image,2,cam.geometry(),e["seq"],e["arrived"]/MS)
        require(cam.finish(2,e["seq"],2,arrived,position,75)["reason"]=="shown","valid handoff failed")
        require(cam.finish(1,e["seq"],2,arrived,box,75)["reason"]=="cancelled","late ticket admitted")
        require(cam.marker(2)[2:]==list(box),"old reply changed active preview")
        require(not end(cam,2),"capture fault")
        h=begin(cam,3,px)
        received=cam.clock()
        _,ticket=take(cam,3,px)
        cam.lib.change_fixture_size.argtypes=[]
        require(cam.lib.change_fixture_size()==1 and not cam.geometry(),"fixture resize not realized")
        require(h.accept(message(3),received/MS,cam.geometry())=="geometry","wrong geometry accepted")
        status=cam.finish(3,ticket["seq"],2,received,box,75)["reason"]
        require(status in ("geometry","cancelled") and cam.marker(3) is None,"stale native geometry")
        end(cam,3)
    with Gate(dll) as cam:
        h=begin(cam,4,px)
        rx=cam.clock()
        require(h.accept(message(4),rx/MS,cam.geometry())=="confirm","reopen")
        image,e=take(cam,4,px)
        proposal=h.frame(image,4,cam.geometry(),e["seq"],e["arrived"]/MS)
        require(proposal and cam.finish(4,e["seq"],2,rx,*proposal)["reason"]=="shown","rebind after resize")
        require(not end(cam,4),"reopen failure")
    print("OK: old image, prior ID and epoch, independent seal, late reply, actual resize, native veto, explicit reopen")


if __name__=="__main__":check(sys.argv[1])
