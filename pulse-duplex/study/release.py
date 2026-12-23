from pathlib import Path
from zipfile import ZipFile,ZIP_DEFLATED
import json,hashlib
root=Path(__file__).resolve().parent
target=root.parent.parent/"pulse-duplex.zip"
def sha(data):return hashlib.sha256(data).hexdigest()
files="plan.json supplement.json voices.ps1 tapes.py model.py policy.py causal_test.py train.py refine.py validation.py seal.py grade.py audit.py locked.json causality.json REPORT.zh.md release.py".split()
for prefix in ["data","voice","runs","refine","output"]:
    files.extend(p.relative_to(root).as_posix() for p in sorted((root/prefix).rglob("*")) if p.is_file() and p.name!="progress.json" and not p.is_symlink())
assert sum(f.endswith(".pt") for f in files)==234 and len(set(files))==len(files)
cfg=json.loads((root/"locked.json").read_text())
assert set(cfg["files"]).issubset(files)
with ZipFile(target,"x",ZIP_DEFLATED,compresslevel=4) as z:
    for f in files:z.write(root/f,f)
with ZipFile(target) as z:
    assert z.testzip() is None
    for f,h in cfg["files"].items():assert sha(z.read(f))==h,f
    for f in files:assert sha(z.read(f))==sha((root/f).read_bytes())
print(len(files),target.stat().st_size,sha(target.read_bytes()))
