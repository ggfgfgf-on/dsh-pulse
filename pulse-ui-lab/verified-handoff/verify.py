"""Verify archived results and all packaged personal-edition sources without a network call."""
from pathlib import Path
import sys,json,zipfile,hashlib
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from audit import load,store,sha,run
from package import safe,checkfiles
run()
kit=load("package-info");bundle=base/kit["zip"];verified=load("verified");publication=load("public")
assert sha(bundle.read_bytes())==kit["sha256"]==verified["sha256"]==publication["sha256"]
assert (base/(bundle.name+".sha256")).read_text().strip()==kit["sha256"]+"  "+bundle.name
assert verified["results"]["pass"]==verified["results"]["tests"]==326 and verified["host"]["checks"]==6
assert publication["anonymous"] and publication["public"] and publication["prerelease"] and publication["tag"]=="v"+load("plan")["build"]
files,links=checkfiles();assert len(files)==kit["source"]==200 and links==kit["links"]
with zipfile.ZipFile(bundle) as archive:
    assert len(archive.infolist())==len(kit["hashes"])==kit["total"]
    for n,h in kit["hashes"].items():
        safe(n);assert sha(archive.read("dsh-pulse/"+n))==h
        if not n.startswith("node_modules/"):assert sha(files[n])==h
assert len(load("tables"))==108 and load("tables")[:105]==load("../release-readiness/tables")
inputs=["README.zh.md","audit.json","audit.py","build-view.py","dsh-pulse-0.3.0-personal.2-windows-x64.zip","dsh-pulse-0.3.0-personal.2-windows-x64.zip.sha256","exercise.mjs","formal.json","host.mjs","mount.mjs","office-host.mjs","office-plan.json","office-records.json","office.py","package-info.json","package.py","payload.json","pilot.json","plan.json","preview.mjs","public.json","release-notes.zh.md","tables.json","tables.py","tables.template.html","terms.json","verified.json","verify.py","verify_kit.py"]
old=load("../release-readiness/release");assert old["version"]==48
manifest=dict(version=49,files=old["files"],personal={n:sha(b) for n,b in files.items()},regression=verified["results"],commit=publication["commit"],evidence={n:sha((base/n).read_bytes()) for n in inputs})
target=base/"release.json"
if sys.argv[1:]==["record"]:assert not target.exists()
else:assert target.exists()
store("release",manifest);print("Verified",len(inputs),"local inputs,",len(files),"personal source files and",kit["total"],"ZIP entries")
