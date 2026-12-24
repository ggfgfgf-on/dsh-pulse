"""Run the isolated DSH fixture with the exact old/new release ZIP, from this folder."""
from pathlib import Path
import os,sys,shutil,zipfile,tempfile,subprocess,json,hashlib
root=Path(__file__).resolve().parent
def collect(archive):
    archive=Path(archive).resolve()
    with tempfile.TemporaryDirectory(prefix="pulse55-") as tmp:
        folder=Path(tmp)/"program";folder.mkdir()
        with zipfile.ZipFile(archive) as z:
            assert z.testzip() is None and len(z.infolist())==len(set(z.namelist()))
            for f in z.infolist():
                assert f.filename.startswith("dsh-pulse/") and not f.is_dir()
                p=folder/f.filename[10:];assert p.resolve().is_relative_to(folder)
                p.parent.mkdir(exist_ok=True,parents=True)
                with p.open("xb") as out:out.write(z.read(f))
        result=subprocess.run(["node","--no-warnings",str(root/"run.mjs")],cwd=folder,capture_output=True,timeout=85,encoding="utf8")
        if result.returncode:
            print(result.stderr[-1700:].encode("ascii","replace").decode());raise RuntimeError("host check failed")
        data=json.loads(result.stdout);data["sha256"]=hashlib.sha256(archive.read_bytes()).hexdigest()
        print(data["edition"],len(data["rows"]),data["processes"])
        return data
if __name__=="__main__":
    assert len(sys.argv)==3
    target=root/sys.argv[2];assert target.parent==root and not target.exists()
    runs=collect(sys.argv[1])
    with target.open("x",encoding="utf8",newline="\n") as f:json.dump(runs,f,indent=1,ensure_ascii=False,allow_nan=False);f.write("\n")
