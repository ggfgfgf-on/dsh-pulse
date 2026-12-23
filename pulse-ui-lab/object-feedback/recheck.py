"""Retain all original trial inputs, including the pre-review presentation text."""
from pathlib import Path
import json,hashlib,subprocess,sys,tempfile,shutil
base=Path(__file__).resolve().parent;workspace=base.parents[1]
def read(n):return json.loads((base/n).read_bytes())
def h(data):return hashlib.sha256(data).hexdigest()
original=read("capture-version.json")
with tempfile.TemporaryDirectory(prefix="pulse21-replay-") as folder:
    temp=Path(folder);lab=temp/"pulse-ui-lab/object-feedback";lab.mkdir(parents=True)
    for n,expected in read("capture-lock.json").items():
        src=(base/n).resolve();dest=temp/src.relative_to(workspace)
        data=("\n".join(original[n])+"\n").encode() if n in original else src.read_bytes()
        assert h(data)==expected,n
        dest.parent.mkdir(exist_ok=True,parents=True);dest.write_bytes(data)
    shutil.copyfile(base/"capture-lock.json",lab/"capture-lock.json")
    for tag in ("first","second"):
        doc=tag+"-visual.json";shutil.copyfile(base/doc,lab/doc)
        for entry in read(doc):
            name=entry["file"];assert Path(name).name==name and name.startswith(tag+"-") and name.endswith(".frames.gz")
            shutil.copyfile(base/name,lab/name)
    subprocess.run([sys.executable,"-I","-B","visual-score.py","first","second"],cwd=lab,check=True,timeout=60)
    for tag in ("first","second"):
        doc=tag+"-results.json";assert json.loads((lab/doc).read_bytes())==read(doc)
assert read("voice-lock.json")["chosen"]["params"]==read("voice.json")["params"]
assert read("confirmation-lock.json")["win"]["params"]==read("confirmation-results.json")["selected"]
print("Both visual groups reproduced from original frames. Audio selections verified.")
