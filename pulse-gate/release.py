from pathlib import Path
from zipfile import ZipFile,ZIP_DEFLATED
import json,hashlib
root=Path(__file__).resolve().parent
target=root.parent/"pulse-gate.zip"
lock=json.loads((root/"sealed.json").read_text())
items=set(lock["sha"])|set("REPORT.zh.md ATTRIBUTION.md sealed.json results.json routes.npz audit.json diagnostic.json diagnose.py release.py".split())
with ZipFile(target,"x",ZIP_DEFLATED,compresslevel=4) as z:
    for name in sorted(items):
        p=root/name;assert p.resolve().is_relative_to(root) and not p.is_symlink()
        assert p.suffix in (".py",".cs",".json",".gz",".pt",".md",".npz");z.write(p,name)
with ZipFile(target) as z:
    assert z.testzip() is None and set(z.namelist())==items
    for f in items:assert (root/f).read_bytes()==z.read(f)
    for f,h in lock["sha"].items():assert hashlib.sha256(z.read(f)).hexdigest()==h
    print(len(items),target.stat().st_size,hashlib.sha256(target.read_bytes()).hexdigest())
