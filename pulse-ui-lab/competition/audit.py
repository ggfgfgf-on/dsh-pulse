"""Rebuild all pixel decisions. No app positions are supplied to this pass."""
from copy import copy
import gzip
import hashlib
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scheduling"))
from live import image, revision, MotionTracker
from competition import PoseMotion


def require(ok, why):
    if not ok:
        raise ValueError(why)


def spatial(prototype, px, box):
    # Run the spatial detector even on byte-identical confirmations. Never let this
    # independent audit update either live velocity estimate or the marker lifetime.
    checker = copy(prototype)
    checker.previous = checker.center, 0
    status, candidate = MotionTracker.observe(checker,px,checker.timestamp+.001)
    return status if not candidate else "unique" if candidate==box else "displaced"


def audit(folder):
    manifest = json.loads((folder/"manifest.json").read_text())
    freq = manifest["meta"]["freq"]
    for files, base in [(manifest["sources"],Path(__file__).resolve().parent),(manifest["files"],folder)]:
        for name,digest in files.items():
            with (base/name).open("rb") as f:
                require(hashlib.file_digest(f,"sha256").hexdigest()==digest, "mismatch: "+name)
    tallies={p:dict(trials=0,captures=0,matches=0,confirmations=0,unique=0,twins=0,otherVeto=0)
             for p in ("local","global","memory","lease")}
    with (folder/"trace.jsonl").open() as log, gzip.open(folder/"raw.gz", "rb") as stream:
        for trial, line in enumerate(log):
            row = json.loads(line)
            require(trial==row["trial"],"lost trial")
            p = row["policy"]
            model = PoseMotion if p in ("memory","lease") else MotionTracker
            counts = tallies[p]
            counts["trials"] += 1
            tracker = prev_raw = prev_mark = prev_frame = None
            closed = False
            for j,s in enumerate(row["samples"]):
                node = f"{trial}:{j}"
                require(not closed,"resume after loss at "+node)
                frames, origins = [], []
                for c in s["captures"]:
                    raw = stream.read(352*208*4)
                    require(len(raw)==352*208*4 and c["revision"]==revision(raw),"image digest at "+node)
                    if raw != prev_raw:
                        first = c["end"]
                    prev_raw = raw
                    origins.append(first)
                    frames.append(image(raw))
                    counts["captures"] += 1
                cancelled = s["reason"] in ("cancelled","expired")
                if not cancelled:
                    require(len(frames)>=1 and s["attempts"],"missing observation at "+node)
                if s["clears"]:
                    require(prev_mark is not None,"empty withdrawal at "+node)
                    x,y,w,h = prev_mark
                    diff = not np.array_equal(prev_frame[y:y+h,x:x+w],frames[0][y:y+h,x:x+w])
                    require(diff or s["attempts"][0].get("stable") is False,"withdrawal without change at "+node)
                reason = marker = None
                for k,attempt in enumerate(s["attempts"]):
                    require(k==0 or (k==1 and reason=="changed"),"unexpected retry at "+node)
                    stamp = s["captures"][k]["end"]/freq
                    if tracker is None:
                        tracker = model(frames[k],row["selection"],stamp)
                    status,box = tracker.observe(frames[k],stamp)
                    counts["matches"] += 1
                    require(status==attempt["status"] and attempt["box"]==(list(box) if box else None),"match at "+node)
                    if not box:
                        reason=status
                        break
                    if cancelled and "stable" not in attempt:
                        break
                    x,y,w,h=box
                    new=frames[k+1]
                    same = np.array_equal(frames[k][y:y+h,x:x+w],new[y:y+h,x:x+w])
                    require(same==attempt["stable"],"local recheck at "+node)
                    if not same:
                        reason="changed"
                        continue
                    counts["confirmations"]+=1
                    result=spatial(tracker,new,box)
                    counts["unique" if result=="unique" else "twins" if result=="ambiguous" else "otherVeto"]+=1
                    if p!="local":
                        identical = np.array_equal(frames[k],new)
                        require(not identical or result=="unique","non-unique fast path at "+node)
                        proof="identical" if identical else result
                        require(proof==attempt["proof"] and attempt["origin"]==origins[k+1],"proof at "+node)
                        if result!="unique":
                            reason=result
                            break
                    if p=="lease" and s["published"]>=origins[k+1]+freq//20:
                        reason="old-evidence"
                    else:
                        reason,marker="match",list(box)
                    break
                if cancelled:
                    require(s["marker"] is None,"late publish at "+node)
                else:
                    require(reason==s["reason"] and marker==s["marker"],"publication at "+node)
                prev_mark=s["marker"]
                prev_frame=frames[-1] if prev_mark else None
                closed=s["reason"] not in ("match","old-evidence","changed")
        require(not stream.read(1),"unscored pixels")
    require(sum(a["trials"] for a in tallies.values())==manifest["meta"]["trials"],"incomplete trials")
    return tallies


if __name__=="__main__":
    folder=Path(sys.argv[1])
    body={"source":hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),"groups":audit(folder)}
    dest=folder/"audit.json"
    if dest.exists():
        require(json.loads(dest.read_text())==body,"audit report mismatch")
    else:
        with dest.open("x") as f:
            json.dump(body,f,indent=2)
    print(json.dumps(body["groups"]))
