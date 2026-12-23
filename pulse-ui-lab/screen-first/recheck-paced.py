"""Replay the live trial using the frozen capture sources and the saved image records."""
from pathlib import Path
import hashlib,json,sys,tempfile,subprocess,shutil
base=Path(__file__).resolve().parent;root=base.parents[1]
def read(name):return json.loads((base/name).read_bytes())
original=read("pace-version.json");manifest=read("pace-lock.json")
with tempfile.TemporaryDirectory(prefix="pulse24-check-") as temp:
    folder=Path(temp);lab=folder/base.relative_to(root);lab.mkdir(parents=True)
    for name,h in manifest.items():
        source=(base/name).resolve();dst=folder/source.relative_to(root);dst.parent.mkdir(exist_ok=True,parents=True)
        data=("\n".join(original[name])+"\n").encode() if name in original else source.read_bytes()
        assert hashlib.sha256(data).hexdigest()==h,name;dst.write_bytes(data)
    shutil.copy2(base/"pace-lock.json",lab)
    for group in ("paced","short"):
        for suffix in ("-capture.json","-results.json"):shutil.copy2(base/(group+suffix),lab)
        for r in read(group+"-capture.json"):
            src=base/r["file"];assert src.parent==base and src.name.startswith(group+"-") and src.suffix==".gz"
            shutil.copy2(src,lab)
    subprocess.run([sys.executable,"-I","-B","paced-score.py","paced","short"],cwd=lab,check=True,timeout=100)
