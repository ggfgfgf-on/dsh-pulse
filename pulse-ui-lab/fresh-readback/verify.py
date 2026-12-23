"""Verify the release pair using archived results, without opening documents or contacting GitHub."""
from pathlib import Path
import sys,json,zipfile,hashlib
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from audit import load,store,sha,run
from package import checkfiles,safe
run()
q=load("public");a=load("archive");kit=load("package-info");check=load("verified")
assert q["public"] and q["anonymous"] and a["release"]["anonymous"] and a["research"]["public"]
assert q["commit"]=="a7def492be1f3a21d7f0c37c108f902a91967571" and a["release"]["sha"]==a["research"]["sha"]=="35362c5369fb034c5029ae6c7e7d39559bb6520c"
assert a["research"]["blobs"]==4581 and a["treeFiles"]+a["release"]["files"]==a["archived"]==7014 and a["external"]+a["archived"]==a["source"]==7025
assert sum(r["compressed"] for r in a["volumes"].values())==a["release"]["bytes"] and sum(r["parts"] for r in a["volumes"].values())==27
assert a["weights"]==sum(a["groups"].values())==685 and len(a["research"]["downloads"])==4 and sum(x[0] for x in a["conditions"].values())==2163
assert check["results"]["tests"]==check["results"]["pass"]==333 and check["host"]["checks"]==6 and check["host"]["calls"]==20 and not check["host"]["profile"]
assert check["experiments"]==load("synthetic")["checks"]
inputs=["BULK.zh.md","OfficeWorker.cs","PROTOCOL.zh.md","README.zh.md","TableWorker.cs","anonymous.py","archive.json","audit.json","audit.py","build-view.py","bulk-formal.json","bulk-host.mjs","bulk-pilot.json","bulk-plan.json","bulk.py","dsh-pulse-0.3.0-personal.3-windows-x64.zip","dsh-pulse-0.3.0-personal.3-windows-x64.zip.sha256","formal.json","host.mjs","mount.mjs","office-host.mjs","office.py","office_io.py","package-info.json","package.py","payload.json","pilot.json","plan.json","pre-feedback.json","preview.mjs","public.json","release-notes.zh.md","synthetic.json","table_io.py","tables.json","tables.py","tables.template.html","terms.json","verified.json","verify.py","verify_kit.py"]
path=base/q["archive"];assert sha(path.read_bytes())==kit["sha256"]==q["sha256"]==check["sha256"]
assert (base/(path.name+".sha256")).read_text().strip()==q["sha256"]+"  "+path.name
files,links=checkfiles();assert len(files)==203 and links==kit["links"]
with zipfile.ZipFile(path) as z:
    assert len(z.infolist())==len(kit["hashes"])==1093 and z.testzip() is None
    for n,h in kit["hashes"].items():
        safe(n);assert sha(z.read("dsh-pulse/"+n))==h
        if n in files:assert sha(files[n])==h
assert len(load("tables"))==111 and load("tables")[:108]==load("../verified-handoff/tables")
old=load("../verified-handoff/release");assert old["version"]==49 and len(old["personal"])==200
with zipfile.ZipFile(base.parent/"verified-handoff"/load("../verified-handoff/public")["archive"]) as z:
    for n,h in old["personal"].items():assert sha(z.read("dsh-pulse/"+n))==h
manifest=dict(version=50,files=old["files"],personal={n:sha(data) for n,data in files.items()},commit=q["commit"],research=a["release"],regression=check["results"],evidence={n:sha((base/n).read_bytes()) for n in inputs})
assert (base/"release.json").exists()==(sys.argv[1:]!=["record"])
store("release",manifest);print("verified",len(inputs),"inputs, 203 public source files, 1093 archive members, 7014 research entries")
