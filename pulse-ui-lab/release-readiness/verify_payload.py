"""Check an actual npm tar payload and exercise the unzipped plugin in an independent Host."""
from pathlib import Path
import sys,tarfile,subprocess,shutil,tempfile,zipfile,json
sys.path.insert(0,str(Path(__file__).resolve().parent))
from package_review import sha,root,load,store
from clean_room import run
def verify(mode):
    meta=load("archives")[mode];source=root/meta["archive"];assert sha(source.read_bytes())==meta["sha256"]
    with tempfile.TemporaryDirectory(prefix="pulse48-host-") as td:
        d=Path(td)
        with zipfile.ZipFile(source) as z:
            for name,digest in meta["hashes"].items():
                p=d/name;assert p.resolve().is_relative_to(d);data=z.read(source.stem+"/"+name);assert sha(data)==digest
                p.parent.mkdir(parents=True,exist_ok=True)
                with p.open("xb") as f:f.write(data)
        run(d,["npm.cmd","ci","--offline","--ignore-scripts","--no-audit","--no-fund"])
        packed=json.loads(run(d,["npm.cmd","pack","--json","--ignore-scripts","--offline"]))[0]
        target=d/packed["filename"];assert target.parent==d and target.suffix==".tgz"
        with tarfile.open(target,"r:gz") as archive:
            items={a.name[8:]:a for a in archive if a.name.startswith("package/") and a.isfile()};assert len(items)==len(archive.getmembers())
            assert set(items)==set(meta["hashes"])-{".gitignore","package-lock.json"}
            for n,item in items.items():assert sha(archive.extractfile(item).read())==meta["hashes"][n],n
        payload=dict(entries=len(items),bytes=target.stat().st_size,sha256=sha(target.read_bytes()))
        if mode=="plugin":
            out=subprocess.run([shutil.which("node"),str(root/"mount.mjs")],cwd=d,check=True,capture_output=True,text=True,encoding="utf8",timeout=40,creationflags=subprocess.CREATE_NO_WINDOW)
            result=json.loads(out.stdout);assert result["calls"]==20 and result["mounted"]
        else:
            text=run(d,["node","--input-type=module","-e","import * as api from 'pulse-diagnostics';console.log(Object.keys(api).sort().join(','))"]);names=sorted(text.strip().split(","))
            assert names==["inspectNetwork","inspectOutcome","inspectReceipt","inspectTakeover"];result=dict(exports=names)
        return dict(**payload,**result)
if __name__=="__main__":
    try:results={m:verify(m) for m in ("core","plugin")}
    except subprocess.CalledProcessError as e:print(e.stderr[-900:].encode("ascii","replace").decode());raise
    store("mounted",results);print(results)
