"""Time the publication gate against the unchanged self-drawn scheduling fixture."""
import gzip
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

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scheduling"))
from live import request, now, image, revision, cpu, Pacer
from competition import reviewer


def observe(proc, policy, selection, freq, injection):
    unit = freq//1000
    track = reviewer(policy, selection, now, freq)
    gate = track.gate
    pace = Pacer("fast")
    samples, raw_frames = [], []
    armed = request(proc,"arm")
    deadline = armed + 585*unit
    due = armed
    interrupter = None

    def take():
        nonlocal interrupter
        start, end, raw = request(proc, "snap")
        pixels = image(raw)
        captures.append(dict(start=start, end=end, revision=revision(raw), ready=now()))
        raw_frames.append(raw)
        if injection and len(samples)==2 and len(captures)==1:
            if injection=="stop":
                interrupter=threading.Timer(.004,gate.stop)
                interrupter.start()
            time.sleep(.100)
        return pixels,end

    while not gate.stopped.is_set() and due < deadline:
        time.sleep(max(0,(due-now())/freq))
        ticket=gate.begin(deadline)
        if not ticket:
            break
        captures=[]
        watchdog=threading.Timer(max(0,(ticket[1]+gate.limit-now())/freq),gate.expire,args=(ticket,))
        watchdog.start()
        try:
            result=track.observe(ticket,take)
        finally:
            watchdog.cancel()
        next_due,skipped=pace.next_due(ticket[1],result["published"],unit)
        samples.append(dict(due=due,issued=ticket[1],epoch=ticket[0],captures=captures,skipped=skipped,**result))
        due=next_due
    if interrupter:
        interrupter.join(timeout=1)
    time.sleep(max(0,(deadline-now())/freq))
    closed=request(proc,"end")
    if policy != "local":
        gate.close()
    return dict(armed=armed,closed=closed,cut=gate.cut,expired=gate.expired,
                timeouts=getattr(gate,"timeouts",[]),samples=samples),raw_frames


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
