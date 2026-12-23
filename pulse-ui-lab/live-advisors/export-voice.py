"""Pack just the two frozen linear readouts for the opt-in offline inspector."""
from pathlib import Path
import json,hashlib
import numpy as np
base=Path(__file__).resolve().parent;dest=base.parents[1]/"dsh-pulse/authoring/sense"
lock=json.loads((base/"voice-lock.json").read_bytes())
for name,h in lock["hashes"].items():assert hashlib.sha256((base/name).read_bytes()).hexdigest()==h
previous=base.parent/"candidate-review"
with np.load(base/"voice-weights.npz",allow_pickle=False) as m,np.load(previous/"head.npz",allow_pickle=False) as p:
    packet=dict(voice=m["temporal"],bias=m["temporal_b"],cut=lock["chosen"]["temporal"]["threshold"],
                labels=p["W"],offset=p["b"],thresholds=json.loads((previous/"sound-dev.json").read_bytes())["best"]["thresholds"]+[1.01])
    path=dest/"voice-head.npz"
    if path.exists():
        with np.load(path,allow_pickle=False) as saved:
            for k,v in packet.items():assert np.array_equal(saved[k],v)
    else:
        with path.open("xb") as f:np.savez_compressed(f,**packet)
    print(hashlib.sha256(path.read_bytes()).hexdigest(),path.stat().st_size)
