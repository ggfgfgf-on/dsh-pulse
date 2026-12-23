"""Native readback probes. Deliberately no Python cleanup timer is scheduled."""
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import cv2
import numpy as np

root=Path(__file__).resolve().parent
sys.path.insert(0,str(root))
from shared import TimedCamera,PhaseGuard,MS
from scenarios import selection
from fixture import picture
from score import require


def grab(cam,epoch):
    require(cam.lib.wait_ready(epoch,cam.clock()+400*MS)==1,"WGC did not deliver")
    frame,event,_=cam.read(epoch)
    return cv2.cvtColor(frame,cv2.COLOR_BGRA2BGR),event


def check(dll):
    seed=300
    original=picture(seed,"move",0)
    roi=selection(seed)
    with TimedCamera(dll) as cam:
        for epoch in range(1,7):
            cam.render(np.full_like(original,(31,31,31,255)))
            time.sleep(.04)
            cam.arm(epoch);cam.begin(epoch,cam.clock()+900*MS)
            cam.render(original)
            pixels,event=grab(cam,epoch)
            seq=event["seq"];stamp=event["arrived"]
            tracker=PhaseGuard(pixels,roi,stamp/1e7)
            status,box=tracker.observe(pixels,stamp/1e7)
            require(status=="match" and box==roi,"bad pilot pixels")
            if epoch==1:
                # Deliberately omit callback cleanup: the native reader itself must expire.
                result=cam.bounded(epoch,seq,box,32)
                require(result["until"]==stamp+32*MS and cam.marker(epoch)[2:]==list(box),"wrong readback")
                time.sleep(.036)
                require(cam.marker(epoch) is None,"expired marker returned")
                require(cam.bounded(epoch,seq,box,75)["reason"]=="cancelled","same ticket renewed")
            elif epoch==2:
                time.sleep(.017)
                require(cam.bounded(epoch,seq,box,12)["reason"]=="aged","soft cutoff not enforced")
                require(cam.marker(epoch) is None,"aged result appeared")
                cam.render(picture(seed,"move",1))
                newer,ticket=grab(cam,epoch)
                _,candidate=tracker.observe(newer,ticket["arrived"]/1e7)
                require(candidate is not None,"no fresh measurement")
                require(cam.bounded(epoch,ticket["seq"],candidate,75)["reason"]=="shown","new ticket rejected")
                require(cam.retract(epoch,seq,False)==0 and cam.marker(epoch)[2:]==list(candidate),"old timer won")
            elif epoch==3:
                cam.render(picture(seed,"move",1))
                require(cam.lib.wait_ready(epoch,cam.clock()+300*MS)==1,"new frame missing")
                require(cam.bounded(epoch,seq,box,75)["reason"]=="superseded","new version ignored")
            elif epoch==4:
                time.sleep(.080)
                require(cam.bounded(epoch,seq,box,75)["reason"]=="expired","hard cap ignored")
            else:
                require(cam.bounded(epoch,seq,box,0 if epoch==5 else 76)["reason"]=="expired","bad TTL accepted")
            cam.seal(epoch)
            info=cam.stop()
            require(not info["inputs"] and not info["failure"],"fixture error")
            require(cam.marker(epoch) is None,"stop failed")
            require(cam.bounded(epoch,seq,box,75)["reason"]=="cancelled","late response")
    print("OK: deadline readback, soft veto, new evidence, stale timer, supersession, hard cap, invalid TTL, stop")


def build():
    compiler=Path(os.environ["ProgramFiles(x86)"])/"Microsoft Visual Studio"/"2022"/"BuildTools"/"VC"/"Auxiliary"/"Build"/"vcvars64.bat"
    with tempfile.TemporaryDirectory(prefix="pulse-validity-") as tmp:
        for name in ("FrameSource.cpp","Wake.cpp"):
            shutil.copyfile(root.parent/"frameclock"/name,Path(tmp)/name)
        shutil.copyfile(root.parent/"online"/"Online.cpp",Path(tmp)/"Online.cpp")
        shutil.copyfile(root.parent/"online"/"Session.cpp",Path(tmp)/"Session.cpp")
        shutil.copyfile(root/"Bounded.cpp",Path(tmp)/"Bounded.cpp")
        env={**os.environ,"PULSE_VC_ENV":str(compiler)}
        command=('call "%PULSE_VC_ENV%" >nul && cl /nologo /std:c++17 /EHsc /O2 /utf-8 /W4 /LD /MD '
                 'Bounded.cpp /link /OUT:FrameSource.dll user32.lib gdi32.lib WindowsApp.lib d3d11.lib')
        # cmd.exe interprets the static command line itself, including quoted environment paths.
        subprocess.run("cmd.exe /d /c "+command,cwd=tmp,env=env,check=True,timeout=55)
        subprocess.run([sys.executable,"-I","-B",str(Path(__file__).resolve()),str(Path(tmp)/"FrameSource.dll")],
                       cwd=root,timeout=15,check=True)


if __name__=="__main__":
    if len(sys.argv)==1:build()
    else:check(sys.argv[1])
