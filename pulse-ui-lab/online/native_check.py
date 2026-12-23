"""Readback controls on an isolated native source, outside the timing experiment."""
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
from adapter import MS
from session import SessionCamera
from competition import PoseMotion
from fixture import picture
from score import require


def take(cam,epoch):
    require(cam.lib.wait_ready(epoch,cam.clock()+500*MS)==1,"expected WGC arrival")
    data=cam.read(epoch)
    require(data is not None,"missing frame")
    px,event,_=data
    return cv2.cvtColor(px,cv2.COLOR_BGRA2BGR),event


def start(cam,epoch,frame):
    cam.render(np.full_like(frame,(31,31,31,255)))
    time.sleep(.04)
    cam.arm(epoch);cam.begin(epoch,cam.clock()+1200*MS)
    cam.render(frame)
    return take(cam,epoch)


def submit(cam,epoch,data,event,roi):
    stamp=event["arrived"]/1e7
    worker=PoseMotion(data,roi,stamp)
    status,box=worker.observe(data,stamp)
    require(status=="match" and box==roi,"unexpected initial pose")
    reply=cam.decide(epoch,event["seq"],True,box)
    require(reply["reason"]=="shown" and cam.marker(epoch)[2:]==list(box),"readback failed")
    return worker,reply


def stop(cam,epoch):
    cam.seal(epoch)
    info=cam.stop()
    require(not info["inputs"] and not info["failure"],"fixture fault")
    require(cam.marker(epoch) is None and cam.read(epoch) is None,"non-empty stop")


def checks(dll):
    # One DLL connection per session; generations remain monotone across reopens.
    with SessionCamera(dll) as cam:
        # No cleanup timer: marker() itself must enforce the exact evidence horizon.
        original=picture(222,"move",0)
        roi=(33,84,44,44)
        pixels,event=start(cam,1,original)
        _,r=submit(cam,1,pixels,event,roi)
        time.sleep(.090)
        require(cam.clock()>=r["until"] and cam.marker(1) is None,"expiry bypass")
        require(cam.decide(1,event["seq"],True,roi)["reason"]=="cancelled","ticket reused")
        stop(cam,1)

        pixels,event=start(cam,2,original)
        tracker,_=submit(cam,2,pixels,event,roi)
        shifted=picture(222,"move",8)
        cam.render(shifted)
        pixels,event=take(cam,2)
        reason,box=tracker.observe(pixels,event["arrived"]/1e7)
        require(reason=="jump" and box is None,"discontinuity did not stop")
        require(cam.decide(2,event["seq"],True,box)["reason"]=="lost","loss not applied")
        require(cam.marker(2) is None,"old marker persisted")
        stop(cam,2)

        # A distinct simulated selection, never derived from the failed detector.
        pixels,event=start(cam,3,shifted)
        new_box=(217,75,44,44)
        submit(cam,3,pixels,event,new_box)
        require(not cam.retract(2,event["seq"],False),"previous timer affected a new epoch")
        require(cam.decide(2,event["seq"],False,roi)["reason"]=="cancelled","old response admitted")
        require(cam.marker(3)[2:]==list(new_box),"old epoch cleared a new selection")
        stop(cam,3)
        # Mismatched ContentSize must reject any pending geometry, including a late result.
        pixels,event=start(cam,4,original)
        cam.lib.change_fixture_size.argtypes=[]
        cam.lib.capture_failed.argtypes=[]
        require(cam.lib.change_fixture_size()==1,"resize was not applied")
        until=time.monotonic()+1
        while not cam.lib.capture_failed() and time.monotonic()<until:
            time.sleep(.005)
        require(cam.lib.capture_failed(),"no geometry fault")
        require(cam.decide(4,event["seq"],True,roi)["reason"]=="cancelled","geometry accepted")
        require(cam.marker(4) is None,"old geometry visible")
        cam.seal(4)
        info=cam.stop()
        require(info["failure"] and not info["inputs"],"incorrect resize state")
    # New capture session and explicit selection after the geometry fault.
    for epoch in range(5,15):
        with SessionCamera(dll) as cam:
            pixels,event=start(cam,epoch,original)
            submit(cam,epoch,pixels,event,roi)
            stop(cam,epoch)
    print("OK: expiry, duplicate, jump, reselection, old timer, old response, resize, restart, shutdown")


def build():
    compiler=Path(os.environ["ProgramFiles(x86)"])/"Microsoft Visual Studio"/"2022"/"BuildTools"/"VC"/"Auxiliary"/"Build"/"vcvars64.bat"
    with tempfile.TemporaryDirectory(prefix="pulse-online-") as tmp:
        for name in ("FrameSource.cpp","Wake.cpp"):
            shutil.copyfile(root.parent/"frameclock"/name,Path(tmp)/name)
        shutil.copyfile(root/"Online.cpp",Path(tmp)/"Online.cpp")
        shutil.copyfile(root/"Session.cpp",Path(tmp)/"Session.cpp")
        shutil.copyfile(root/"FixtureCheck.cpp",Path(tmp)/"FixtureCheck.cpp")
        env={**os.environ,"PULSE_VC_ENV":str(compiler)}
        command=('call "%PULSE_VC_ENV%" >nul && cl /nologo /std:c++17 /EHsc /O2 /utf-8 /W4 /LD /MD '
                 'FixtureCheck.cpp /link /OUT:FrameSource.dll user32.lib gdi32.lib WindowsApp.lib d3d11.lib')
        # cmd.exe interprets the static command line itself, including quoted environment paths.
        subprocess.run("cmd.exe /d /c "+command,cwd=tmp,env=env,check=True,timeout=55)
        subprocess.run([sys.executable,"-I","-B",str(Path(__file__).resolve()),str(Path(tmp)/"FrameSource.dll")],
                       cwd=root,check=True,timeout=15)


if __name__=="__main__":
    if len(sys.argv)==1:
        build()
    else:
        checks(sys.argv[1])
