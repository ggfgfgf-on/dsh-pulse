from pathlib import Path
import zipfile,json,hashlib
base=Path(__file__).resolve().parent;dest=base.parent/"pulse-dynamics.zip"
read=lambda p:json.loads((base/p).read_text(encoding="utf-8-sig"))
h=lambda v:hashlib.sha256(v).hexdigest()
locked=read("locked.json")["hashes"]
files=set(locked)|set("paths.npz results.json locked.json verification.json diagnostics.py diagnostics.json appearance.py appearance.json guard.py guard.json data/series.gz REPORT.zh.md ATTRIBUTION.md release.py".split())
assert len([f for f in files if f.startswith("runs/") and f.endswith(".pt")])==24
for k in files:
    assert k.endswith((".pt",".md",".json",".cs",".npz",".gz",".py")) and (base/k).resolve().is_relative_to(base)
    assert (base/k).is_file() and not (base/k).is_symlink(),k
for k,v in locked.items():assert h((base/k).read_bytes())==v,k
with zipfile.ZipFile(dest,"x",zipfile.ZIP_DEFLATED,compresslevel=4) as z:
    for k in sorted(files):z.write(base/k,k)
with zipfile.ZipFile(dest) as z:
    assert z.testzip() is None and set(z.namelist())==files
    for k in files:assert z.read(k)==(base/k).read_bytes()
    assert h(z.read("paths.npz"))==read("results.json")["pathHash"]
    print(len(files),dest.stat().st_size,h(dest.read_bytes()))
