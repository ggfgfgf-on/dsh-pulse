"""Verify offline from the captured edition. No network, application process or credentials required."""
from pathlib import Path
import json,hashlib,zipfile,sys,subprocess
root=Path(__file__).resolve().parent;sys.path.insert(0,str(root))
from audit import load,store,sha
from package import checkfiles,safe
subprocess.run([sys.executable,"-I","-B","compare.py"],cwd=root,check=True,timeout=15)
subprocess.run([sys.executable,"-I","-B","tables.py"],cwd=root,check=True,timeout=30)
current=load("public");kit=load("package-info");tests=load("verified");p=load("plan");sources,links=checkfiles()
assert current["anonymous"] and current["public"] and current["prerelease"] and current["tag"]=="v"+p["build"]
assert current["commit"]=="bea5294ca27451a2218cb5eccf0198e8b3e8c938" and current["files"]==len(sources)==kit["source"]==204 and links==kit["links"]
assert tests["results"]["pass"]==tests["results"]["tests"]==345 and tests["host"]["checks"]==8 and tests["host"]["calls"]==20 and not tests["host"]["profile"]
assert tests["display"]=="Pulse" and len(tests["demo"])==4 and tests["experiments"]==load("synthetic")["checks"]
assert all(json.loads(sources["locale/"+lang+".json"])["meta"]["title"]=="Pulse" for lang in ("en","zh"))
archive=root/current["archive"];assert sha(archive.read_bytes())==current["sha256"]==kit["sha256"]==tests["sha256"]
assert (root/(archive.name+".sha256")).read_text().strip()==current["sha256"]+"  "+archive.name
with zipfile.ZipFile(archive) as z:
    assert len(z.infolist())==len(kit["hashes"])==1094 and z.testzip() is None
    for n,digest in kit["hashes"].items():
        safe(n);assert sha(z.read("dsh-pulse/"+n))==digest
        if not n.startswith("node_modules/"):assert sha(sources[n])==digest,n
previous=root.parent/"fresh-readback"
if (previous/"release.json").is_file():
    old=load("../fresh-readback/release");assert old["version"]==50 and old["commit"]==p["source"]
    with zipfile.ZipFile(previous/load("../fresh-readback/public")["archive"]) as z:
        assert z.read("dsh-pulse/LICENSE")==sources["LICENSE"]
        for n,h in old["personal"].items():assert sha(z.read("dsh-pulse/"+n))==h
inputs=["PROTOCOL.zh.md","README.zh.md","REVISION.zh.md","anonymous.py","audit.json","audit.py","build-view.py","compare.py","confirm.json","dsh-pulse-0.3.0-preview.4-windows-x64.zip","dsh-pulse-0.3.0-preview.4-windows-x64.zip.sha256","exercise.mjs","formal.json","host.mjs","mount.mjs","package-info.json","package.py","paired-sources.json","payload.json","pilot-sources.json","pilot.json","plan.json","preview.mjs","public.json","release-notes.zh.md","service.mjs","strict-audit.json","strict.json","strict.mjs","synthetic.json","tables.json","tables.py","tables.template.html","terms.json","verified.json","verify.py","verify_kit.py"]
assert len(load("tables"))==114
out=dict(version=51,previous=p["source"],commit=current["commit"],program={n:sha(v) for n,v in sources.items()},regression=tests["results"],evidence={n:sha((root/n).read_bytes()) for n in inputs})
assert (root/"release.json").exists()==(sys.argv[1:]!=["record"])
store("release",out);print(len(inputs),"inputs;",len(sources),"program files;",kit["total"],"ZIP entries verified")
