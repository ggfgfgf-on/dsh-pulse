"""Retain all original trial inputs, including the pre-review presentation text."""
from pathlib import Path
import json,hashlib,subprocess,sys,tempfile,shutil
base=Path(__file__).resolve().parent;workspace=base.parents[1]
def read(n):return json.loads((base/n).read_bytes())
def h(b):return hashlib.sha256(b).hexdigest()
def replay(key,prefixes,snapshot,score):
    original=read(snapshot+".json");manifest=read(key+".json")
    with tempfile.TemporaryDirectory(prefix="pulse22-replay-") as folder:
        temp=Path(folder);lab=temp/"pulse-ui-lab/continuous-evidence";lab.mkdir(parents=True)
        for name,want in manifest.items():
            source=(base/name).resolve();dest=temp/source.relative_to(workspace)
            data=("\n".join(original[name])+"\n").encode() if name in original else source.read_bytes()
            assert h(data)==want,name
            dest.parent.mkdir(exist_ok=True,parents=True);dest.write_bytes(data)
        for name in ("plan.json",key+".json"):
            if not (lab/name).exists():shutil.copyfile(base/name,lab/name)
        for tag in prefixes:
            index=tag+"-capture.json";shutil.copyfile(base/index,lab/index)
            for entry in read(index):
                name=entry["file"];assert Path(name).name==name and name.startswith(tag+"-") and name.endswith(".frames.gz")
                shutil.copyfile(base/name,lab/name)
        subprocess.run([sys.executable,"-I","-B",score,*prefixes],cwd=lab,check=True,timeout=40)
        for tag in prefixes:
            file=tag+"-result.json";assert json.loads((lab/file).read_bytes())==read(file)
replay("motion-lock",["first","second"],"version-initial","score.py")
replay("supplement-lock",["third","fourth"],"version-supplement","score-supplement.py")
print("96 clips verified with their respective frozen inputs.")
