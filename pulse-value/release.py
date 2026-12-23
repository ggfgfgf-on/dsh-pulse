from pathlib import Path
import json,hashlib,zipfile
base=Path(__file__).resolve().parent;dest=base.parent/"pulse-value.zip"
def sha(b):return hashlib.sha256(b).hexdigest()
frozen=json.loads((base/"sealed.json").read_text(encoding="utf8"))["hashes"]
items=set(frozen)|set("sealed.json results.json audit.json diagnostics.json diagnose.py routes.npz second.py replication.json replicated.json repeat_eval.py data/second.jsonl.gz second-routes.npz audit_both.py second-audit.json latency.json bench_cpu.py ATTRIBUTION.md REPORT.zh.md release.py".split())
with zipfile.ZipFile(dest,"x",zipfile.ZIP_DEFLATED,compresslevel=4) as z:
    for f in sorted(items):
        p=base/f;assert p.is_file() and p.resolve().is_relative_to(base) and not p.is_symlink()
        assert p.suffix in [".json",".cs",".pt",".md",".py",".gz",".npz"];z.write(p,f)
with zipfile.ZipFile(dest) as z:
    assert not z.testzip() and set(z.namelist())==items
    for f in items:assert z.read(f)==(base/f).read_bytes()
    for f,h in frozen.items():assert sha(z.read(f))==h
    for f,h in json.loads(z.read("second-audit.json"))["hashes"].items():assert sha(z.read(f))==h
    print(len(items),dest.stat().st_size,sha(dest.read_bytes()))
