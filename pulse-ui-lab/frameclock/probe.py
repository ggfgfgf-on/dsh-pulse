import json
import sys
import time
from pathlib import Path

import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parent))
from native import Camera,HEIGHT,WIDTH,MS


def main():
    with Camera(sys.argv[1]) as camera:
        begin=camera.arm(1)
        probes=[]
        for j in range(6):
            pixels=np.full((HEIGHT,WIDTH,4),(44,32,16,255),dtype=np.uint8)
            pixels[56:94,34+26*j:74+26*j]=(170,184,12,255)
            at=camera.render(pixels)
            time.sleep(.085)
            for mode in ("wgc","pw"):
                read,raw=camera.take(mode)
                st=read["event"]
                probes.append(dict(step=j,mode=mode,exact=bool(np.array_equal(raw,pixels)),
                                   sourceMs=round((st["source"]-at)/MS,3) if st else None,
                                   arrivalMs=round((st["arrived"]-at)/MS,3) if st else None,
                                   sampleMs=round((read["end"]-begin)/MS,3)))
        info=camera.stop()
        print(json.dumps(dict(probes=probes,frames=len(info.pop("events")),info=info)))
        if not all(any(r["mode"]==mode and r["exact"] for r in probes) for mode in ("pw","wgc")):
            raise RuntimeError("could not recover the opaque client pixels in both sources")


if __name__=="__main__":
    main()
