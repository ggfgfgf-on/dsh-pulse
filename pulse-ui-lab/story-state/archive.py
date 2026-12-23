"""08 did not archive readyMs. Use synthetic 16 ms lag only for this diagnostic."""
from pathlib import Path
import json,gzip,hashlib,sys
root=Path(__file__).resolve().parent
sys.path.insert(0,str(root.parents[1]/"dsh-pulse/visual"))
from story_track import trace

data=[]
for n in ("paired01","paired02"):
    src=root.parent/"story-track"/(n+".json.gz")
    recorded=json.loads((src.parent/(n+"-score.json")).read_bytes())
    assert hashlib.sha256(src.read_bytes()).hexdigest()==recorded["data"]
    batch=json.loads(gzip.decompress(src.read_bytes()))
    for j,row in enumerate(batch["log"]):
        frames=row["frames"]
        if n=="paired01" and j==31:
            assert len(frames)==137 and frames[125:]==frames[:12];frames=frames[:125]
        assert len(frames)==125
        out=trace(frames,(480,270),batch["region"])
        assert len(out["boxes"])==row["track"]["matched"] and row["track"]["reason"]==out["reason"]
        stamps=[f["atMs"] for f in frames]
        data.append(dict(run=n,seed=row["seed"],kind=row["scenario"],times=stamps,trace=out))
file=root/"archived-poses.json.gz"
if file.exists():assert json.loads(gzip.decompress(file.read_bytes()))==data
else:
    with file.open("xb") as f:f.write(gzip.compress(json.dumps(data).encode(),mtime=0))
print("Verified poses",len(data))
