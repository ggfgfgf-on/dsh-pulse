"""Rebuild handoff state from WGC bytes. No fixture geometry or renderer draws as inputs."""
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
from wire import MS,Handoff,WIDTH,HEIGHT,Script
from cases import scripted
from assess import verify,MODES
from score import BYTES,require,sha,load,rows,queue_check
from freshness import unchanged


def audit(folder):
    tasks=verify(folder)
    records=rows(folder/"observations.jsonl")
    groups={k:Counter() for k in MODES}
    with Script() as planner,gzip.open(folder/"raw.gz","rb") as tape:
        for epoch,((scene,seed,mode),record) in enumerate(zip(tasks,records,strict=True),1):
            require((epoch,mode)==(record["epoch"],record["mode"]),"wrong pair")
            counts=groups[mode]
            counts["trials"]+=1
            events=record["stream"]["events"];reads=record["reads"]
            queue_check(record["stream"],reads,record["cutoff"],epoch)
            images={}
            for e in events:
                data=tape.read(BYTES)
                require(len(data)==BYTES and hashlib.sha256(data).hexdigest()==e["digest"],"wrong image")
                images[e["seq"]]=data;counts["images"]+=1
            answer=record["reply"];accepted=False;previous=None;bridge=None
            geometry=(epoch,WIDTH,HEIGHT,96)
            def deliver():
                if record["accepted"]["status"]=="inactive":
                    require(bridge.stage=="closed" or record["end"]<=record["accepted"]["at"],"early inactive")
                    bridge.stop(record["closed"])
                state=bridge.accept(answer["packet"],answer["received"]/MS,geometry)
                require(state==record["accepted"]["status"],"different model receipt")
                return True
            for index,r in enumerate(reads):
                event=r["event"];seq=event["seq"]
                label=f"{epoch}:{seq}"
                image=cv2.cvtColor(np.frombuffer(images[seq],np.uint8).reshape(HEIGHT,WIDTH,4),cv2.COLOR_BGRA2BGR)
                if not index:
                    bridge=Handoff(mode,epoch,geometry,image,seq,event["arrived"]/MS)
                    request=bridge.request("定位靠近上方横条下方的唯一目标图形")
                    if answer:
                        # Only the in-memory decoder gets the request; the clock below is irrelevant.
                        result=planner.answer(request,scripted(scene,seed)[0],0,lambda:0)
                        require(result["jpeg"]==answer["jpeg"] and result["packet"]==answer["packet"],"host replay")
                        counts["packets"]+=1
                    require(r["role"]==1 and not r["box"],"original used to publish")
                else:
                    if r["rx"] and not accepted:accepted=deliver()
                    require(bridge.stage==r["before"] and bridge.stage!="closed","wrong state "+label)
                    if previous:
                        old,pixels,box=previous
                        changed=not unchanged(pixels,image,box)
                        c=next((c for c in record["clears"] if c["seq"]==old),None)
                        if changed:require((c and r["sampled"]<=c["at"]<=r["started"]) or record["seal"]["at"]<=r["started"],"missing withdrawal")
                        else:require(not c,"unexpected withdrawal")
                    proposal=bridge.frame(image,epoch,geometry,seq,event["arrived"]/MS)
                    if proposal:
                        box,limit=proposal
                        require(list(box)==r["box"] and limit==r["ttl"],"proposal mismatch "+label)
                        bridge.committed(r["reason"])
                    else:require(r["role"]==0 and not r["box"] and not r["ttl"],"invalid proposal "+label)
                if r["reason"]=="shown":
                    require(event["arrived"]>=answer["received"] and r["at"]<min(r["until"],record["seal"]["at"])
                            and r["latest"]==seq,"bad publication "+label)
                    previous=seq,image,r["box"];counts["shown"]+=1
                else:previous=None
                require(bridge.stage==r["stage"],"wrong transition "+label)
                counts["consumed"]+=1
            if answer and not accepted:deliver()
            if bridge:
                if bridge.stage!="closed":
                    require(record["closed"] in ("deadline","no-fresh-frame","stopped"),"loss not reproduced")
                    bridge.stop(record["closed"])
                require(bridge.reason==record["closed"] and bridge.replayed==record["replayed"],"wrong ending")
                counts["history"]+=bridge.replayed
        require(not tape.read(1),"unknown pixels")
    return dict(manifest=sha(folder/"manifest.json"),source=sha(Path(__file__)),groups=groups)


if __name__=="__main__":
    folder=Path(sys.argv[1]);body=audit(folder)
    dest=folder/"audit.json"
    if dest.exists():require(load(dest)==body,"replay changed")
    else:
        with dest.open("x") as f:json.dump(body,f,indent=2)
    print(json.dumps(body["groups"]))
