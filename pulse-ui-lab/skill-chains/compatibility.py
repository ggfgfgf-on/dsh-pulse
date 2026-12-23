"""Evaluate releases 12–15 from temporary copies, never alter the historical anchors."""
import hashlib,json,shutil,sys,tempfile,subprocess
from pathlib import Path
base=Path(__file__).resolve().parent;project=base.parents[1]
def read(p):return json.loads(p.read_bytes())
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
snap=read(base/"before16.json");prev=base.parent/"field-integration"
old=read(prev/"release.json");plugin=project/"dsh-pulse"
with tempfile.TemporaryDirectory(prefix=".archive-check-",dir=plugin) as folder:
    tmp=Path(folder);tree=tmp/"dsh-pulse";logs=tmp/"pulse-ui-lab"
    for name,want in old["files"].items():
        current=(plugin/name).resolve();assert current.is_relative_to(plugin)
        dest=tree/name;dest.parent.mkdir(parents=True,exist_ok=True)
        if name in snap:dest.write_bytes(("\n".join(snap[name])+"\n").encode())
        else:shutil.copyfile(current,dest)
        assert sha(dest)==want,name
    for name in ("native/Window.cs","servo.js","sensor.js","planner.js","sensor-model.json","servo-model.json",
                 "visual/host.js","visual/compile.js","visual/bench.js","visual/score.js"):
        if not (tree/name).exists():shutil.copyfile(plugin/name,tree/name)
    for lab in ("review-loop","outcome-memory","experience-check"):
        shutil.copytree(base.parent/lab,logs/lab,ignore=shutil.ignore_patterns("__pycache__"))
    for name in ("world-simple/plan.json","world-simple/model.json","authoring/host.mjs",
                 "field-integration/archive.py","field-integration/release.mjs","field-integration/release.json",
                 "field-integration/before15.json","field-integration/audit-earlier.json"):
        dest=logs/name;dest.parent.mkdir(exist_ok=True,parents=True);shutil.copyfile(base.parent/name,dest)
    (tmp/"pulse-motor-memory").mkdir()
    for file in ("ledger.py","sim_form.py","combo.py"):
        shutil.copyfile(project/"pulse-motor-memory"/file,tmp/"pulse-motor-memory"/file)
    work=logs/"field-integration"
    for command in ([sys.executable,"-I","-B","archive.py","earlier"],["node","release.mjs"]):
        subprocess.run(command,cwd=work,check=True,timeout=40)
    result={"oldModuleFiles":len(old["files"]),"restored":sum(k in old["files"] for k in snap),
        "previous":read(work/"audit-earlier.json"),"manifest":sha(work/"release.json")}
    if len(sys.argv)>1 and sys.argv[1]=="record":
        with (base/"compatibility.json").open("x") as f:json.dump(result,f,indent=2)
    else:assert read(base/"compatibility.json")==result
    print("Release 15:",result["oldModuleFiles"],"previous score batches:",sum(s["batches"] for s in result["previous"].values()))
