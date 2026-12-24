"""Offline integrity and experiment checks for a fully extracted Pulse-55 folder."""
from pathlib import Path
import hashlib,json,sys,zipfile,runpy
if not __debug__: raise SystemExit("Do not disable Python assertions")
here=Path(__file__).resolve().parent
root=here.parents[1]
def sha(path):
    h=hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda:f.read(1024*1024),b""):h.update(block)
    return h.hexdigest()
def load(name):return json.loads((here/name).read_bytes())
def main():
    manifest=json.loads((root/"manifest.json").read_bytes()); files=manifest["files"]
    assert manifest["version"]=="0.59" and manifest["programCommit"]=="1219dc40eb3fdaaa232b84c3a107a11b8c87e5a4"
    for name,value in files.items():
        prefix,rel=name.split("/",1);path=(root/rel).resolve()
        assert prefix=="Pulse-55" and not Path(rel).is_absolute() and path.is_relative_to(root) and sha(path)==value, name
    pkg=load("package-info.json");asset=here/pkg["zip"]
    assert sha(asset)==pkg["sha256"]=="c366cc5bd253032961468598c87881cdc1c20cc990639f2326fab52434d709dd"
    assert (here/(asset.name+".sha256")).read_text(encoding="ascii").split()==[pkg["sha256"],asset.name]
    assert load("public.json")["commit"]==manifest["programCommit"]
    with zipfile.ZipFile(asset) as z:
        assert len(z.namelist())==len(set(z.namelist()))==len(pkg["hashes"])==1100
        src=0
        for k,v in pkg["hashes"].items():
            assert hashlib.sha256(z.read("dsh-pulse/"+k)).hexdigest()==v,k
            if not k.startswith("node_modules/"):
                src+=1;assert sha(root/"dsh-pulse-github"/k)==v,k
        assert src==pkg["source"]==210
    audit=runpy.run_path(str(here/"audit.py"))["audit"]()
    assert audit==load("b08-audit.json")
    with zipfile.ZipFile(root/"pulse-hybrid"/"Pulse_实施进度总表_55.xlsx") as book:
        names=[n for n in book.namelist() if n.startswith("xl/worksheets/sheet") and n.endswith(".xml")]
        assert len(names)==130 and book.testzip() is None
    print("verified",len(files),"files;",src,"source files; trials",audit["runs"],"; mutations rejected",audit["mutationsRejected"])
if __name__=="__main__":main()
