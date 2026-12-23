"""Closed-loop timing client. No scene coordinates or application journal enter the tracker."""
import base64
import ctypes
import gzip
import hashlib
import json
import struct
import subprocess
import sys
import threading
import time
from pathlib import Path

import cv2
import numpy as np
import psutil

sys.path.insert(0, str(Path(__file__).resolve().parents[2]/"dsh-pulse"/"visual"))
from motion import MotionTracker
from pacing import Pacer, PreviewGate


def now():
    ticks = ctypes.c_longlong()
    if not ctypes.windll.kernel32.QueryPerformanceCounter(ctypes.byref(ticks)):
        raise OSError("missing QPC")
    return ticks.value


def request(proc, text):
    proc.stdin.write((text+"\n").encode("ascii"))
    proc.stdin.flush()
    if text != "snap":
        return struct.unpack("<q", proc.stdout.read(8))[0]
    start, end, w, h, *extra = struct.unpack("<qq6i", proc.stdout.read(40))
    if (w,h) != (352,208) or any(extra):
        raise ValueError("unexpected capture header")
    pixels = proc.stdout.read(w*h*4)
    if len(pixels) != w*h*4:
        raise EOFError("short capture")
    return start, end, pixels


def image(raw):
    return cv2.cvtColor(np.frombuffer(raw,np.uint8).reshape(208,352,4),cv2.COLOR_BGRA2BGR)


def revision(raw):
    return "352x208/352x208:" + base64.b64encode(hashlib.sha256(raw).digest()).decode("ascii")


def cpu(process):
    cost = process.cpu_times()
    return cost.user + cost.system


def observe(proc, policy, selection, freq, injection):
    # The scheduler only sees its own previous accepted observation and local time.
    unit = freq//1000
    gate = PreviewGate(now,unit)
    pace = Pacer(policy)
    samples, raw_frames = [], []
    armed = request(proc,"arm")
    deadline = armed + 585*unit
    due = armed
    interrupter = None
    while not gate.stopped.is_set() and due < deadline:
        if due > now():
            time.sleep(max(0, (due-now())/freq))
        ticket = gate.begin(deadline)
        if not ticket:
            break
        watchdog = threading.Timer(max(0,(ticket[1]+gate.limit-now())/freq),gate.expire,args=(ticket,))
        watchdog.start()
        start,end,raw = request(proc,"snap")
        pixels = image(raw)
        revision_id = revision(raw)
        compute = now()
        if not samples:
            tracker = MotionTracker(pixels,selection,end/freq)
        # These two injected stressors are external events, never policy hints.
        if len(samples)==2 and injection:
            if injection=="stop":
                interrupter=threading.Timer(.004,gate.stop)
                interrupter.start()
            time.sleep(.100)
        status, box = tracker.observe(pixels,end/freq)
        done = now()
        published,reason,marker = gate.finish(ticket,status,box)
        watchdog.cancel()
        if box is not None and marker is not None:
            pace.accept(end/freq,marker)
        next_due,skipped = pace.next_due(ticket[1],published,unit)
        samples.append(dict(due=due,epoch=ticket[0],issued=ticket[1],start=start,end=end,compute=compute,
                            done=done,published=published,raw=status,found=box,reason=reason,marker=marker,
                            revision=revision_id,period=pace.period,skipped=skipped))
        raw_frames.append(raw)
        due = next_due
    if interrupter:
        interrupter.join(timeout=1)
    # Keep the same wall-time opportunity even after a loss. No automatic retry.
    time.sleep(max(0,(deadline-now())/freq))
    closed = request(proc,"end")
    return dict(armed=armed,closed=closed,cut=gate.cut,expired=gate.expired,samples=samples),raw_frames


def run(exe,folder):
    plan=json.load(sys.stdin)
    proc=subprocess.Popen([exe],cwd=folder,stdin=subprocess.PIPE,stdout=subprocess.PIPE,
                          creationflags=subprocess.CREATE_NO_WINDOW)
    try:
        freq,child=struct.unpack("<qi",proc.stdout.read(12))
        if freq%1000 or freq<1000000:
            raise ValueError("unexpected tick rate")
        processes=[psutil.Process(),psutil.Process(proc.pid),psutil.Process(child)]
        with (folder/"trace.jsonl").open("x",encoding="utf8") as log, gzip.open(folder/"raw.gz","xb",compresslevel=1) as stream:
            for i,task in enumerate(plan):
                ready=request(proc,"{} {} {} {}".format(i,task["seed"],task["scene"],task["direction"]))
                time.sleep(.023)
                base=[cpu(p) for p in processes]
                result,frames=observe(proc,task["policy"],task["selection"],freq,task["injection"])
                costs=[round(1000*(cpu(p)-value),3) for p,value in zip(processes,base)]
                record=dict(trial=i,ready=ready,**task,**result,cpuMs=costs)
                print(json.dumps(record,separators=(",",":")),file=log,flush=True)
                for raw in frames:
                    stream.write(raw)
        peak=[p.memory_info().peak_wset for p in processes]
        print(json.dumps(dict(freq=freq,trials=len(plan),peak=peak,python=sys.version.split()[0],
                              opencv=cv2.__version__,threads=cv2.getNumThreads(),numpy=np.__version__,psutil=psutil.__version__)))
    finally:
        proc.stdin.close()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()
        proc.stdout.close()
        if proc.returncode:
            raise RuntimeError("capture process failed: " + str(proc.returncode))


if __name__ == "__main__":
    run(sys.argv[1],Path(sys.argv[2]).resolve())
