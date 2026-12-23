from pathlib import Path
from hashlib import sha256
import json,shutil
read=lambda p:json.loads(Path(p).read_text(encoding="utf8"))
src=Path("../pulse-gate");seal=read(src/"sealed.json")["sha"]
files=["data/train.json.gz","data/validation.json.gz","data/splits.json"]+["weights/"+k+".pt" for k in read("lineage.json")]
for f in files:
    assert sha256((src/f).read_bytes()).hexdigest()==seal[f];out=Path(f);out.parent.mkdir(exist_ok=True);assert not out.exists();shutil.copyfile(src/f,out)
for r in read("plan.json")["oldGate"]:
    f=r["path"];assert sha256((src/f).read_bytes()).hexdigest()==r["sha"];dest=Path("weights")/f"old-{r['seed']}.pt";assert not dest.exists();shutil.copyfile(src/f,dest)
print("ready",len(files),"base data/expert files + 3 gate states")
