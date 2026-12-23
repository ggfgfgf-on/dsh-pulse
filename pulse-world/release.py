"""Create one frozen release and verify it with the Python standard library alone."""
from pathlib import Path
from zipfile import ZipFile,ZIP_DEFLATED
import hashlib,json,sys
base=Path(__file__).resolve().parent;dest=base.parent/"pulse-world.zip"
def read(p):return json.loads((base/p).read_text(encoding="utf8"))
def sha(b):return hashlib.sha256(b).hexdigest()
expected=read("lock.json")["hashes"].copy();r=read("replication/audit.json")
for f,key in [("replication.gz","capture"),("replication-plan.json","protocol"),("replicate.py","evaluator"),("lock.json","selection")]:expected[f]=r[key]
for f in ["replication/windows","output/test","output/external"]:expected[f+".npz"]=read(f+".json")["archiveSha"]
items=set(expected)|set("README.md REPORT.zh.md schedule.json release.py window-inspection.png replicate_capture.py paired_replica.py output/audit.json output/external.json output/stress.json output/test.json replication/audit.json replication/windows.json replication/paired3000.json".split())
assert sum(f.startswith("runs/") and f.endswith(".pt") for f in items)==72
assert len([f for f in items if f.startswith("weights/")])==3
for f in items:
    p=base/f;assert p.is_file() and not p.is_symlink() and p.resolve().is_relative_to(base),f
    if f in expected:assert sha(p.read_bytes())==expected[f],f
if "--check" not in sys.argv:
    with ZipFile(dest,"x",ZIP_DEFLATED,compresslevel=4) as z:
        for f in sorted(items):z.write(base/f,f)
with ZipFile(dest) as z:
    assert not z.testzip() and set(z.namelist())==items
    for f in items:assert z.read(f)==(base/f).read_bytes(),f
    for f,h in expected.items():assert sha(z.read(f))==h,f
print(len(items),dest.stat().st_size,sha(dest.read_bytes()))
