"""Verify the previous releases on copied code, never rewrite frozen manifests."""
from pathlib import Path
import sys,json,hashlib,subprocess,tempfile,shutil
base=Path(__file__).resolve().parent;workspace=base.parents[1]
def read(file):return json.loads(file.read_bytes())
def sha(file):return hashlib.sha256(file.read_bytes()).hexdigest()
previous=read(base/"previous.json");old=read(base.parent/"temporal-events/release.json")
with tempfile.TemporaryDirectory(prefix="",dir=workspace) as tmp:
    tmp=Path(tmp);plugin=tmp/"dsh-pulse";lab=tmp/"pulse-ui-lab";restored=0
    # Keep the top-level path short enough for older nested .NET/Python checks.
    libraries=workspace/"dsh-pulse/node_modules"
    for dep in ("zod",):
        shutil.copytree(libraries/dep,tmp/"node_modules"/dep)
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
    for name,want in old["files"].items():copy(workspace/"dsh-pulse"/name,want)
    for name,digest in read(base.parent/"temporal-events/evaluation-lock.json").items():
        # The sampler snapshot precedes the added dropOne probe; the v42 audit pins both variants.
        if name.startswith("../../dsh-pulse/"):copy(base.parent/"temporal-events"/name,old["files"].get(name.split("dsh-pulse/")[-1],digest) if name.endswith("/rules.js") else digest)
    for name in ["native/Window.cs","native/Vision.cs","visual/bench.js","visual/score.js","test/train-sensor.js"]:copy(workspace/"dsh-pulse"/name)
    for n in ("temporal-events","visual-scene","appearance-bank","visual-tracks","identity-memory","stage-memory","context-policy","policy-learning","adaptive-review","visual-recovery","visual-exemplar","frame-integrity","reaction-window","direct-readback","event-wake","adaptive-preview","fast-preview","visual-discovery","screen-first","live-continuity","continuous-evidence","object-feedback","feedback-loop","auto-observe","live-advisors","skill-chains","candidate-review","review-loop","outcome-memory","experience-check","field-integration"):
        shutil.copytree(base.parent/n,lab/n,ignore=shutil.ignore_patterns("__pycache__"))
    for name in ["world-simple/plan.json","world-simple/model.json","authoring/host.mjs","p0/eval-features.npz","p0/sound04.npz","p0/corpus.py","p0/extract.py"]:copy(base.parent/name)
    for n in ("ledger","combo","sim_form"):copy(workspace/"pulse-motor-memory"/(n+".py"))
    for name in ("window-lock.json","sound-lock.json","duplex-lock.json"):
        for p,want in read(base.parent/"candidate-review"/name)["files"].items():copy(base.parent/"candidate-review"/p,want)
    for name,field in [("prefix-lock.json","stamp"),("prefill.json","source")]:
        for p,h in read(base.parent/"candidate-review"/name)[field].items():copy(base.parent/"candidate-review"/p,h)
    ref=lab/"temporal-events"
    for cmd in (["node","release.mjs"],*[[sys.executable,"-I","-B",n] for n in ("delivery.py","aggregate.py","tables.py")]):
        subprocess.run(cmd,cwd=ref,check=True,timeout=110)
    result=dict(previous=sha(ref/"release.json"),legacy=read(ref/"legacy.json"),moduleCount=len(old["files"]),restored=restored,
                regression=read(ref/"release-tests.json"),previousFiles=len(old["evidence"]))
    target=base/"rollback.json"
    if target.exists():assert read(target)==result
    else:
        with target.open("x") as f:json.dump(result,f,indent=2)
    print("Version 42:",result["moduleCount"],"files;",restored,"restored; verification complete")
