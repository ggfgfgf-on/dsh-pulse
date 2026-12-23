"""Package and verify all frozen evidence. No executable models are loaded during verification."""
from pathlib import Path
from zipfile import ZipFile,ZIP_DEFLATED
import hashlib,json,sys
root=Path(__file__).resolve().parent
dest=root.parent/"pulse-vision.zip"
read=lambda f:json.loads((root/f).read_text(encoding="utf-8"))
sha=lambda b:hashlib.sha256(b).hexdigest()
locks={**read("locked.json")["hashes"],**read("retention-lock.json")}
locks["second.gz"]=read("output/retention.json")["dataSha"]
locks["output/second.npz"]=read("output/retention.json")["pathsSha"]
locks["output/test.npz"]=read("output/synthetic.json")["sha"]
locks["output/external.npz"]=read("output/windows.json")["sha"]
items=set(locks)|set("README.md REPORT.zh.md locked.json retention-lock.json freeze_retention.py retention_run.py check_layout.py ablate.py release.py output/layout-audit.json output/synthetic.json output/windows.json output/retention.json output/audit.json output/ablate.json".split())
assert sum(f.endswith(".pt") for f in items)==84
for f in items:
    p=root/f;assert p.is_file() and not p.is_symlink() and p.resolve().is_relative_to(root),f
    if f in locks:assert sha(p.read_bytes())==locks[f],f
if "--check" not in sys.argv:
    with ZipFile(dest,"x",ZIP_DEFLATED,compresslevel=5) as z:
        for f in sorted(items):z.write(root/f,f)
with ZipFile(dest) as z:
    assert z.testzip() is None and set(z.namelist())==items
    for f in items:assert z.read(f)==(root/f).read_bytes(),f
    for f,v in locks.items():assert sha(z.read(f))==v,f
print(len(items),"files, 84 snapshots, bytes",dest.stat().st_size,sha(dest.read_bytes()))
