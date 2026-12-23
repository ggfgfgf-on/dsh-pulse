"""Read-only, self-drawn WGC experiment. Network is enabled only by the flash command."""
import hashlib
import base64
import json
import subprocess
import sys
from pathlib import Path

BASE=Path(__file__).resolve().parent
sys.path.insert(0,str(BASE.parent/"handoff"))
from wire import MS,WIDTH,HEIGHT,Gate,Script
from continuity import Continuity
from cases import normalized,selection
from score import require


class Flash(Script):
    def __enter__(self):
        self.node=subprocess.Popen(["node",str(BASE/"flash.mjs")],stdin=subprocess.PIPE,stdout=subprocess.PIPE,
                                   text=True,encoding="utf-8",cwd=BASE)
        if self.node.stdout.readline().strip()!="ready":
            self.__exit__();raise RuntimeError("official model not available")
        return self

    def answer(self,packet,line,delay,clock):
        digest=hashlib.sha256(base64.b64decode(packet["jpeg"],validate=True)).hexdigest()
        sent=clock()
        print(json.dumps(packet,separators=(",",":")),file=self.node.stdin,flush=True)
        msg=json.loads(self.node.stdout.readline())
        arrived=clock()
        require(msg["digest"]==digest,"image mismatch")
        return dict(sent=sent,received=arrived,jpeg=digest,packet=msg["response"],remote=msg["result"])
