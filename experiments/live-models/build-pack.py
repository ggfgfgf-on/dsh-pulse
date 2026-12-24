"""Build the optional, deterministic local sampler pack from the existing lock only."""
import hashlib,json,sys,zipfile
from pathlib import Path
from io import BytesIO

if not __debug__:raise SystemExit("Keep assertions enabled")
root=Path(__file__).resolve().parents[2]
lock=json.loads((root/"experiments/research/models.lock.json").read_bytes())
def build(source):
    buffer=BytesIO()
    with zipfile.ZipFile(buffer,"w") as out:
        for family,g in sorted(lock.items()):
            for name,expected in sorted(g["files"].items()):
                path=(source/g["source"]/name).resolve()
                if not path.is_relative_to(source) or path.suffix not in (".json",".py",".pt"):raise RuntimeError("invalid path")
                raw=path.read_bytes()
                if hashlib.sha256(raw).hexdigest()!=expected:raise RuntimeError("mismatch: "+family+"/"+name)
                item=zipfile.ZipInfo(family+"/"+name,(2026,12,24,0,0,0));item.create_system=0;item.external_attr=32
                out.writestr(item,raw,compress_type=zipfile.ZIP_STORED)
    return buffer.getvalue()

if __name__=="__main__":
    if len(sys.argv)!=3:raise SystemExit("build-pack.py <research root> <new zip file>")
    blob=build(Path(sys.argv[1]).resolve());target=Path(sys.argv[2])
    if target.suffix.lower()!=".zip":raise ValueError("expect a zip file")
    with target.open("xb") as f:f.write(blob)
    print(json.dumps(dict(sha256=hashlib.sha256(blob).hexdigest(),bytes=len(blob),files=sum(len(r["files"]) for r in lock.values()))))
