"""Verify original clocks and score scripts, with the same source revisions used during recording."""
import sys,json,hashlib,shutil,subprocess,tempfile
from pathlib import Path
base=Path(__file__).resolve().parent;workspace=base.parents[1]
def read(n):return json.loads((base/n).read_bytes())
prior=read("capture-version.json")
with tempfile.TemporaryDirectory(prefix="pulse20-locked-") as folder:
    folder=Path(folder);lab=folder/"pulse-ui-lab/feedback-loop";lab.mkdir(parents=True)
    for name in ("panel","transfer","adaptive","move"):
        file=name+"-lock.json";shutil.copyfile(base/file,lab/file)
        for n,h in read(file).items():
            original=(base/n).resolve();dest=folder/original.relative_to(workspace)
            raw=("\n".join(prior[n])+"\n").encode() if n in prior else original.read_bytes()
            assert hashlib.sha256(raw).hexdigest()==h,n
            if not dest.exists():dest.parent.mkdir(exist_ok=True,parents=True);dest.write_bytes(raw)
    shutil.copyfile(workspace/"dsh-pulse/package.json",folder/"dsh-pulse/package.json")
    for part in ("first","second"):
        for kind in ("panel","transfer","adaptive","move"):
            file=part+"-"+kind+".json.gz";shutil.copyfile(base/file,lab/file)
    for script in ("adaptive.mjs","move.mjs"):subprocess.run(["node",script,"first","second"],check=True,cwd=lab,timeout=50)
    for script in ("live-score.py","transfer-score.py","adaptive-score.py","move-score.py"):
        subprocess.run([sys.executable,"-I","-B",script,"first","second"],check=True,cwd=lab,timeout=40)
    for part in ("first","second"):
        for kind in ("panel","handoff","ablation","transfer"):
            file=part+"-"+kind+".json";assert read(file)==json.loads((lab/file).read_bytes()),file
    print("PASS: 4 full simulations, 4 window archives, 8 scores")
