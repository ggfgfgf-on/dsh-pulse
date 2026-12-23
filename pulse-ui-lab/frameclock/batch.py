"""Run isolated and concurrent readers with matched scene seeds."""
import hashlib
import json
import subprocess
import sys
from pathlib import Path

base=Path(__file__).resolve().parent
program,mode,destination=sys.argv[1:]
out=Path(destination).resolve()
if out.parent!=base:
    raise SystemExit("new child directory required")
out.mkdir()
profile=("pw","wgc","both")
traces={}
for kind in profile:
    target=out/kind
    subprocess.run([sys.executable,"-I","-B",str(base/"run.py"),program,mode,str(target),kind],check=True)
    traces[kind]=hashlib.sha256((target/"manifest.json").read_bytes()).hexdigest()
with (out/"index.json").open("x") as f:
    json.dump(dict(order=profile,manifests=traces),f,indent=2)
