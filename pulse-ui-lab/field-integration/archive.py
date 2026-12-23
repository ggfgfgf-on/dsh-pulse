"""Read-only-in-source reproduction of the older release checks and original evaluators."""
import hashlib,json,sys,subprocess,tempfile,shutil
from pathlib import Path

base=Path(__file__).resolve().parent;root=base.parents[1]
def read(path):return json.loads(path.read_bytes())
def sha(file):return hashlib.sha256(file.read_bytes()).hexdigest()
def run(folder,name,*args):
    code=["node",name] if name.endswith("mjs") else [sys.executable,"-I","-B","-c",
        "import sys,runpy;sys.path.insert(0,'.');sys.argv=sys.argv[1:];runpy.run_path(sys.argv[0],run_name='__main__')",name]
    subprocess.run([*code,*args],cwd=folder,timeout=135,check=True,stdout=subprocess.DEVNULL)

def earlier():
    prior=read(base/"before15.json");proof={}
    with tempfile.TemporaryDirectory(prefix="pulse-history-") as tmp:
        work=Path(tmp)
        for part in ("review-loop","outcome-memory","experience-check"):
            src=base.parent/part;dest=work/src.relative_to(root)
            shutil.copytree(src,dest,ignore=shutil.ignore_patterns("__pycache__"),dirs_exist_ok=True)
            items=read(src/"seal.json")["files"]
            for key,h in items.items():
                source=(src/key).resolve();local=work/source.relative_to(root)
                local.parent.mkdir(exist_ok=True,parents=True)
                if source.is_relative_to(root/"dsh-pulse") and source.relative_to(root/"dsh-pulse").as_posix() in prior:
                    data=prior[source.relative_to(root/"dsh-pulse").as_posix()]
                    local.write_bytes(("\n".join(data)+"\n").encode())
                elif not local.exists():shutil.copyfile(source,local)
                assert sha(local)==h,key
            if part=="review-loop":
                shutil.copyfile(src.parent/"world-simple"/"plan.json",dest.parent/"world-simple"/"plan.json")
                run(dest,"seal.mjs")
            else:run(dest,"fit.py" if part=="outcome-memory" else "prepare.py","verify")
            run(dest,"score.py","first","second")
            proof[part]={"files":len(items),"hash":sha(src/"seal.json"),"batches":2}
    return proof

checks={
    "N12":("pulse-sync","test_audit.py","audit.json",["recomputedRoutes","testBatches"]),
    "N13":("pulse-gate","audit.py","audit.json",["recomputed","groups","allBetter"]),
    "N14":("pulse-value","audit_both.py","second-audit.json",["paths","speakers"]),
    "N15":("pulse-dynamics","verify.py","verification.json",["verifiedPaths","scoredEvents"]),
    "N16":("pulse-vision","audit.py","output/audit.json",["synthetic","windows"]),
    "N17":("pulse-world","audit.py","output/audit.json",["rawFrames","windowsPaths","prefixes","maximumRiskError"]),
    "N20":("pulse-filter","audit_raw.py","output/audit_raw.json",["testPaths","syntheticEvents"]),
    "N21":("pulse-hybrid","audit_online_raw.py","runs/main/online-raw-audit.json",["events","trials","samples","rawPixelsChecked"]),
    "N24":("pulse-reflex/v0.5","jitter.mjs","jitter.json",["stats","groups"])}

def recheck(n):
    folder,program,out,keys=checks[n];source=root/folder
    with tempfile.TemporaryDirectory(prefix="pulse-checked-") as tmp:
        dest=Path(tmp)/"trial"
        def omit(p,files):
            return [f for f in files if f in (".git","__pycache__","node_modules") or (Path(p)/f).is_symlink() or
                    (n!="N24" and Path(p)/f==source/out)]
        shutil.copytree(source,dest,ignore=omit)
        if n=="N24":run(dest,program,"verify")
        else:run(dest,program)
        metrics=read(dest/out);previous=read(source/out)
        result={key:metrics[key] for key in keys}
        if n=="N20":result["externalPaths"]=metrics["external"]["paths"]
        assert all(metrics[k]==previous[k] for k in keys),n
        return dict(source=sha(source/program),metrics=result)

if __name__=="__main__":
    for key in sys.argv[1:] or ["earlier",*checks]:
        path=base/("audit-"+key+".json")
        result=earlier() if key=="earlier" else recheck(key)
        if path.exists():assert read(path)==result
        else:
            with path.open("x") as f:json.dump(result,f,indent=2,allow_nan=False)
        print(key,"PASS",str(result.get("metrics",result))[:180],flush=True)
