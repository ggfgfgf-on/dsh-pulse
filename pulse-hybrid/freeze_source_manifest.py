"""Record the upstream-only manifest, then let per-run locks freeze execution sources."""
from pathlib import Path
import json,hashlib
p=Path("source-lock.json");d=json.loads(p.read_text(encoding="utf-8"))
approved={k:v for k,v in d["hashes"].items() if k.startswith(("weights/","runs/")) or k in ("filter_original.py","vision.py","protocol.json","filter_data.py","make_data.py")}
for name,digest in approved.items():
    assert hashlib.sha256(Path(name).read_bytes()).hexdigest()==digest,(name,digest)
assert len(approved)==14
if d["hashes"]!=approved:
    d["hashes"]=approved;p.write_text(json.dumps(d,indent=2),encoding="utf-8")
print("pretrained assets verified",len(approved))
