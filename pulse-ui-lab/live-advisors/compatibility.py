"""Verify the previous two releases on copied code, never rewrite frozen manifests."""
from pathlib import Path
import sys,json,hashlib,subprocess,tempfile,shutil
base=Path(__file__).resolve().parent;workspace=base.parents[1]
def read(file):return json.loads(file.read_bytes())
def sha(file):return hashlib.sha256(file.read_bytes()).hexdigest()
previous=read(base/"previous.json");old=read(base.parent/"skill-chains/release.json")
with tempfile.TemporaryDirectory(prefix=".pulse18-archive-",dir=workspace/"dsh-pulse") as tmp:
    tmp=Path(tmp);plugin=tmp/"dsh-pulse";lab=tmp/"pulse-ui-lab";restored=0
    def copy(path,digest=None):
        global restored
        path=path.resolve();entry=path.relative_to(workspace);target=tmp/entry
        if not target.exists():
            target.parent.mkdir(exist_ok=True,parents=True)
            if entry.parts[0]=="dsh-pulse" and entry.relative_to("dsh-pulse").as_posix() in previous:
                data=previous[entry.relative_to("dsh-pulse").as_posix()]
                target.write_bytes(("\n".join(data)+"\n").encode());restored+=1
            else:shutil.copyfile(path,target)
        if digest:assert sha(target)==digest,entry
    for n,h in old["files"].items():copy(workspace/"dsh-pulse"/n,h)
    for n in ["native/Window.cs","visual/bench.js","visual/score.js"]:copy(workspace/"dsh-pulse"/n)
    for n in ("skill-chains","candidate-review","review-loop","outcome-memory","experience-check","field-integration"):
        shutil.copytree(base.parent/n,lab/n,ignore=shutil.ignore_patterns("__pycache__"))
    for name in ["world-simple/plan.json","world-simple/model.json","authoring/host.mjs"]:copy(base.parent/name)
    for n in ["ledger","combo","sim_form"]:copy(workspace/"pulse-motor-memory"/(n+".py"))
    for n in ("window-lock.json","sound-lock.json","duplex-lock.json"):
        for p,h in read(base.parent/"candidate-review"/n)["files"].items():copy(base.parent/"candidate-review"/p,h)
    for k,field in [("prefix-lock.json","stamp"),("prefill.json","source")]:
        for p,h in read(base.parent/"candidate-review"/k)[field].items():copy(base.parent/"candidate-review"/p,h)
    for name,args in [("skill-chains",["node","release.mjs"]),("skill-chains",[sys.executable,"-I","-B","compatibility.py"]),
                      ("candidate-review",[sys.executable,"-I","-B","verify.py"])]:
        subprocess.run(args,cwd=lab/name,check=True,timeout=80)
    result=dict(snapshot=sha(base/"previous.json"),restored=restored,moduleCount=len(old["files"]),
                earlier=read(lab/"skill-chains/compatibility.json"),version17=len(read(lab/"candidate-review/manifest.json")))
    target=base/"legacy.json"
    if target.exists():assert read(target)==result
    else:
        with target.open("x") as f:json.dump(result,f,indent=2)
