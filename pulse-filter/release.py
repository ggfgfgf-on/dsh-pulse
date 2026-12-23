"""Package frozen filter evidence and verify lock hashes plus post-lock evaluator changes."""
from pathlib import Path
from zipfile import ZipFile,ZIP_DEFLATED
import hashlib,json,sys
root=Path(__file__).resolve().parent;dest=root.parent/"pulse-filter-1.0.2.zip"
read=lambda p:json.loads((root/p).read_text(encoding="utf8"))
sha=lambda p:hashlib.sha256((root/p).read_bytes()).hexdigest()
sha_bytes=lambda b:hashlib.sha256(b).hexdigest()
lock=read("lock.json");post=read("postlock.json")
drift={x["file"] for x in post["changes"]}
items=set()
for f in lock["hashes"]:
    p=root/f
    if p.is_file() and "__pycache__" not in f:items.add(f)
for pattern in ["runs/**/*.pt","runs/**/curve.json","cache/*.npz","weights/*.pt","output/*"]:items.update(x.relative_to(root).as_posix() for x in root.glob(pattern) if x.is_file())
items.update("README.md ATTRIBUTION.md REPORT.zh.md postlock.json release.py plan.json protocol.json precheck.json lock.json heldout.json external.gz external_events.json FilterForm.cs capture.py external_data.py write_external_events.py make_data.py cache_features.py filter_data.py filter_model.py controller.py train.py seal.py heldout.py score.py audit.py stress.py precheck.py vision.py raw/test.pt phase_diagnostics.py validation_audit.py verify_lock.py audit_raw.py subgroups.py validate_raw.py compare_raw_visibility.py compare_external_visibility.py".split())
items={f for f in items if (root/f).is_file() and "__pycache__" not in f and not f.startswith("runs-incomplete") and f not in ["debug-smoke.gz","debug-smoke.png"]}
assert len([f for f in items if f.startswith("runs/") and f.endswith(".pt")])==75 and len([f for f in items if f.startswith("weights/") and f.endswith(".pt")])==3
for f in items:assert (root/f).resolve().is_relative_to(root) and not (root/f).is_symlink(),f
for f,h in lock["hashes"].items():
    if f in drift:continue
    if (root/f).is_file():assert sha(f)==h,f
if "--check" not in sys.argv:
    if dest.exists():dest.unlink()
    with ZipFile(dest,"x",ZIP_DEFLATED,compresslevel=5) as z:
        for f in sorted(items):z.write(root/f,f)
with ZipFile(dest) as z:
    assert z.testzip() is None and set(z.namelist())==items
    for f in items:assert z.read(f)==(root/f).read_bytes(),f
    for f,h in lock["hashes"].items():
        if f in drift:continue
        if f in items:assert sha_bytes(z.read(f))==h,f
print(len(items),"files",len([f for f in items if f.endswith(".pt")]),dest.stat().st_size,sha_bytes(dest.read_bytes()))