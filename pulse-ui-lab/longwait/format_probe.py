"""Additional protocol-only Flash probe. Every JPEG is generated locally, never loaded from a path."""
import json
import sys
import time
from pathlib import Path

import cv2

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from assess import sha,require,load,fits
from setup_lab import Script,Flash,Continuity
from stimuli import image,TEXTS


def request(seed,epoch):
    # Same native single-line parser and original coordinate projection.
    text=TEXTS[seed%3]+" Use exactly: box L T R B. Start with lowercase box, then four space-separated ASCII integers, no padding, brackets or commas. If uncertain: pause."
    geom=(epoch,352,208,96)
    origin=cv2.cvtColor(image("steady",seed,0),cv2.COLOR_BGRA2BGR)
    local=Continuity(epoch,text,geom,origin,1,0.)
    source=local.request();local.prepare()
    return local,source,origin,geom,text


def run(send):
    dest=base/"format.json"
    require(dest.exists()!=send,"use verify for saved probe; send requires a fresh destination")
    stored=None if send else load(dest)
    records=[]
    with (Flash() if send else Script()) as service:
        for epoch,seed in enumerate((621000,621001,621002,621003,621004,621005),1):
            local,source,origin,geom,text=request(seed,epoch)
            if send:
                reply=service.answer(source,None,0,time.monotonic_ns)
                meta=reply["remote"]
                if meta["http"] in (401,402,403,404,429):raise RuntimeError("provider unavailable")
            else:
                reply=stored["cases"][epoch-1]["reply"]
                wire=service.answer(source,reply["remote"].get("line","pause"),0,lambda:0)
                require(wire["jpeg"]==reply["jpeg"] and wire["packet"]==reply["packet"],"image or packet changed")
            # This is only a static-image alignment check; not a measured handoff.
            state=local.accept(reply["packet"],1.,geom,text)
            prop=local.frame(origin.copy(),epoch,geom,2,50.)
            hit=bool(prop and fits(prop[0],dict(scene="steady",seed=seed),0))
            records.append(dict(seed=seed,reply=reply,status=state,hit=hit))
    files=[Path(__file__),base/"flash.mjs",base/"stimuli.py",base/"setup_lab.py",base/"assess.py",
           base.parents[1]/"dsh-pulse"/"visual"/"continuity.py"]
    data=dict(sources={f.name:sha(f) for f in files},cases=records)
    if send:
        with dest.open("x") as f:json.dump(data,f,indent=2)
    else:require(data==stored,"format controls changed")
    for r in records:
        net=r["reply"]["remote"]
        print(r["seed"],net["http"],net.get("model"),net["valid"],r["status"],r["hit"])


if __name__=="__main__":
    if sys.argv[1:] not in (["send"],["verify"]):raise SystemExit("use verify (offline) or send (six model calls)")
    run(sys.argv[1]=="send")
