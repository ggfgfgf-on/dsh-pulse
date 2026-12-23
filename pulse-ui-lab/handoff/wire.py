"""Bridge to the locked, handle-free fixture and the local streamed planner double."""
import base64
import ctypes as c
import hashlib
import json
import subprocess
import sys
from pathlib import Path

BASE=Path(__file__).resolve().parent
sys.path.insert(0,str(BASE.parent/"online"))
from adapter import Tick,MS,WIDTH,HEIGHT,REASONS
from session import SessionCamera
from handoff import Handoff,pixel_box


class Gate(SessionCamera):
    def __init__(self,dll):
        super().__init__(dll)
        self.lib.geometry.argtypes=[c.POINTER(Tick)]
        self.lib.geometry.restype=c.c_int
        self.lib.settle.argtypes=[Tick,Tick,c.c_int,Tick,*([c.c_int]*5),c.POINTER(Tick)]
        self.lib.settle.restype=c.c_int

    def geometry(self):
        out=(Tick*4)()
        return tuple(out) if self.lib.geometry(out) else ()

    def finish(self,epoch,seq,role,reply=0,box=None,ttl=0):
        out=(Tick*3)()
        n=self.lib.settle(epoch,seq,role,reply,ttl,*(box or (0,0,0,0)),out)
        labels={**REASONS,7:"aged",8:"held",9:"geometry",10:"unbound"}
        return dict(reason=labels[n],at=out[0],latest=out[1],until=out[2])


class Script:
    def __enter__(self):
        self.node=subprocess.Popen(["node",str(BASE/"mock.mjs")],stdin=subprocess.PIPE,stdout=subprocess.PIPE,
                                   text=True,encoding="utf-8",cwd=BASE)
        if self.node.stdout.readline().strip()!="ready":
            self.__exit__();raise RuntimeError("planner not ready")
        return self

    def answer(self,packet,line,delay,clock):
        digest=hashlib.sha256(base64.b64decode(packet["jpeg"],validate=True)).hexdigest()
        sent=clock()
        wire=dict(sight=packet,fixture=dict(line=line,ms=delay))
        print(json.dumps(wire,separators=(",",":")),file=self.node.stdin,flush=True)
        msg=json.loads(self.node.stdout.readline())
        received=clock()
        if digest!=msg["digest"] or not msg["response"]:raise ValueError("model adapter mismatch")
        return dict(sent=sent,received=received,jpeg=digest,packet=msg["response"])

    def __exit__(self,*args):
        self.node.stdin.close()
        try:
            if self.node.wait(timeout=3):raise RuntimeError("local model adapter failed")
        except subprocess.TimeoutExpired:
            self.node.kill();self.node.wait();raise
        finally:
            self.node.stdout.close()
