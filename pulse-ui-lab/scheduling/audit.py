"""Re-run the visual observer on every captured pixel, without access to app truth."""
import argparse
import base64
import gzip
import hashlib
import json
import sys
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2]/"dsh-pulse"/"visual"))
from motion import MotionTracker
from pacing import Pacer


def require(ok, msg):
    if not ok:
        raise ValueError(msg)


def audit(folder):
    meta=json.loads((folder/"manifest.json").read_text())
    archive={"../../dsh-pulse/visual/pacing.py", "bench.mjs", "live.py"}
    require("version" not in meta or meta["version"]==2,"unknown capture format")
    for paths, base in [(meta["sources"],Path(__file__).resolve().parent), (meta["files"],folder)]:
        for filename,digest in paths.items():
            path = base/filename
            if paths is meta["sources"] and "version" not in meta and filename in archive:
                path = base/"frozen"/"online01"/(path.name+".txt")
            require(hashlib.sha256(path.read_bytes()).hexdigest()==digest, "source or log mismatch: "+filename)
    freq=meta["meta"]["freq"]
    rows=[json.loads(s) for s in (folder/"trace.jsonl").read_text().splitlines()]
    require(len(rows)==meta["meta"]["trials"],"incomplete trial set")
    count=0
    with gzip.open(folder/"raw.gz","rb") as stream:
        for r in rows:
            pacer=Pacer(r["policy"])
            due=r["armed"]
            done=False
            for j,s in enumerate(r["samples"]):
                label=f"{r['trial']}:{j}"
                if meta.get("version")==2:
                    require(s["issued"] < r["armed"]+585*(freq//1000),"post-deadline admission at "+label)
                require(not done and s["due"]==due,"backlog, old ticket or wrong period at "+label)
                data=stream.read(352*208*4)
                value=base64.b64encode(hashlib.sha256(data).digest()).decode("ascii")
                require("352x208/352x208:"+value==s["revision"],"pixel digest mismatch at "+label)
                frame=cv2.cvtColor(np.frombuffer(data,np.uint8).reshape(208,352,4),cv2.COLOR_BGRA2BGR)
                stamp=s["end"]/freq
                if j==0:
                    tracker=MotionTracker(frame,r["selection"],stamp)
                status,box=tracker.observe(frame,stamp)
                require(status==s["raw"] and (list(box) if box else None)==s["found"],"raw result mismatch at "+label)
                done=s["reason"]!="match"
                if not done:
                    require(box is not None and s["marker"]==list(box),"wrong marker at "+label)
                    pacer.accept(stamp,box)
                else:
                    require(s["marker"] is None,"uncleared marker at "+label)
                require(pacer.period==s["period"],"schedule cannot be reproduced at "+label)
                due,skips=pacer.next_due(s["issued"],s["published"],freq//1000)
                require(skips==s["skipped"],"wrong tick count at "+label)
                count+=1
        require(not stream.read(1),"extra frames")
    return {"trials":len(rows),"frames":count,"pixelAndPacingReplay":"ok"}


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("folder",type=Path)
    print(json.dumps(audit(parser.parse_args().folder)))
