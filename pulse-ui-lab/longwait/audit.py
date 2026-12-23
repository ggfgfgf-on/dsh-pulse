"""Offline only. Recompute tracks from saved WGC bytes; no model or network access."""
import base64
import gzip
import hashlib
import json
import sys
from collections import Counter
from pathlib import Path

import cv2
import numpy as np

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from assess import verify,rows,sha,load,require,MS,WIDTH,HEIGHT,Continuity,script
from setup_lab import Script
from stimuli import TEXTS
from score import BYTES,queue_check
from watch import array_bytes
from freshness import unchanged


def pixels(folder,tasks):
    traces=rows(folder/"observations.jsonl")
    with gzip.open(folder/"raw.gz","rb") as stream:
        for epoch,(task,log) in enumerate(zip(tasks,traces,strict=True),1):
            require(log["epoch"]==epoch,"wrong epoch")
            source=log["stream"]
            queue_check(source,log["reads"],log["cutoff"],epoch)
            frames={}
            for event in source["events"]:
                raw=stream.read(BYTES)
                require(len(raw)==BYTES and hashlib.sha256(raw).hexdigest()==event["digest"],"bad raw image")
                frames[event["seq"]]=cv2.cvtColor(np.frombuffer(raw,np.uint8).reshape(HEIGHT,WIDTH,4),cv2.COLOR_BGRA2BGR)
            yield epoch,task,log,frames
        require(not stream.read(1),"trailing evidence")


def replay(folder):
    counts=Counter()
    tasks=verify(folder)
    with Script() as offline:
        for epoch,(scene,seed,delay),t,frames in pixels(folder,tasks):
            reply=t["reply"];packet=reply["packet"];delivered=False;last=None
            geometry=(epoch,WIDTH,HEIGHT,96);text=TEXTS[seed%3]
            counts["images"]+=len(frames);counts["trials"]+=1
            def accept():
                if t["accepted"]["status"]=="inactive" and tracker.stage!="closed":
                    require(t["end"]<=t["accepted"]["at"],"unexpected termination")
                    tracker.stop(t["closed"])
                status=tracker.accept(packet,reply["received"]/MS,geometry,text)
                require(status==t["accepted"]["status"],"different response admission")
                return True
            for i,row in enumerate(t["reads"]):
                event=row["event"];seq=event["seq"]
                frame=frames[seq];stamp=event["arrived"]/MS
                label=f"{epoch}:{seq}"
                if not i:
                    tracker=Continuity(epoch,text,geometry,frame,seq,stamp)
                    request=tracker.request()
                    require(hashlib.sha256(base64.b64decode(request["jpeg"],validate=True)).hexdigest()==reply["jpeg"],"wrong JPEG")
                    line=script(scene,seed) if delay else reply["remote"].get("line")
                    if line is not None:
                        replayed=offline.answer(request,line,0,lambda:0)
                        require(replayed["packet"]==packet,"wrong wire replay")
                        counts["decoded"]+=1
                    else:
                        require(packet==dict(kind="pause",id=epoch),"malformed response was not paused")
                        counts["onlyPause"]+=1
                    tracker.prepare()
                    require(row["role"]==1 and not row["box"],"source bound")
                else:
                    if row["rx"] and not delivered:delivered=accept()
                    require(tracker.stage==row["before"] and tracker.stage!="closed","unexpected stage "+label)
                    if last:
                        old,image,box=last
                        changed=not unchanged(image,frame,box)
                        removed=next((x for x in t["clears"] if x["seq"]==old),None)
                        if changed:require((removed and row["sampled"]<=removed["at"]<=row["started"]) or t["seal"]["at"]<=row["started"],"missing withdrawal")
                        else:require(not removed,"early withdrawal")
                    proposal=tracker.frame(frame,epoch,geometry,seq,stamp)
                    if proposal:
                        box,ttl=proposal
                        require(list(box)==row["box"] and ttl==row["ttl"],"different proposal "+label)
                        tracker.committed(row["reason"])
                    else:require(not row["box"] and row["role"]==0,"unsolicited proposal")
                if row["reason"]=="shown":
                    require(reply["received"]<=event["arrived"] and seq==row["latest"] and
                            row["at"]<min(t["seal"]["at"],row["until"]),"stale handoff")
                    last=(seq,frame,row["box"]);counts["published"]+=1
                else:last=None
                require(tracker.stage==row["stage"] and json.loads(json.dumps(tracker.snapshot()))==row["tracks"],"track mismatch "+label)
                require(not tracker.window and array_bytes(tracker)==row["retained"],"unexpected memory "+label)
                counts["reads"]+=1
            if not delivered:accept()
            if tracker.stage!="closed":
                require(t["closed"] in ("no-fresh-frame","stopped","deadline","timeout"),"incorrect end")
                tracker.stop(t["closed"])
            require(tracker.reason==t["closed"] and not array_bytes(tracker),"retained buffers")
    return dict(manifest=sha(folder/"manifest.json"),source=sha(Path(__file__)),counts=counts)


if __name__=="__main__":
    folder=Path(sys.argv[1]);result=replay(folder)
    dest=folder/"audit.json"
    if dest.exists():require(load(dest)==result,"changed audit")
    else:
        with dest.open("x") as f:json.dump(result,f,indent=2)
    print(json.dumps(result["counts"]))
