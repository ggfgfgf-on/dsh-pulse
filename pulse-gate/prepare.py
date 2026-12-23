from pathlib import Path
from hashlib import sha256
import json,shutil
read=lambda p:json.loads(Path(p).read_text(encoding="utf-8-sig"))
base=Path("../pulse-sync");lock=read(base/"lock.json")
for key,rec in read("lineage.json").items():
    src=base/rec["source"];assert sha256(src.read_bytes()).hexdigest()==rec["sha"]
    dst=Path("weights")/(key+".pt");dst.parent.mkdir(exist_ok=True);assert not dst.exists();shutil.copyfile(src,dst)
for rel in ("data/train.json.gz","data/validation.json.gz","data/splits.json"):
    assert sha256((base/rel).read_bytes()).hexdigest()==lock["hashes"][rel]
    dst=Path(rel);dst.parent.mkdir(exist_ok=True);assert not dst.exists();shutil.copyfile(base/rel,dst)
print("six frozen models, train + validation copied; no prior test rows")
