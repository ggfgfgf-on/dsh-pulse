"""Unpack into fresh temporary roots, then install only locked, cached npm packages."""
from pathlib import Path
import os,sys,subprocess,shutil,json,zipfile,tempfile,re,hashlib
sys.path.insert(0,str(Path(__file__).resolve().parent))
from package_review import sha,root,load,check,prepare,sources,filename,store
def run(cwd,cmd,timeout=100):
    exe=shutil.which(cmd[0]);assert exe and cwd.parent==Path(tempfile.gettempdir()) and cwd.name.startswith("pulse48-")
    env={k:v for k,v in os.environ.items() if k.upper() not in ("NODE_PATH","NODE_OPTIONS","NPM_TOKEN","GITHUB_TOKEN","GH_TOKEN","PYTHONPATH") and not k.upper().startswith("DSH_")}
    p=subprocess.run([exe,*cmd[1:]],cwd=cwd,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,env=env,timeout=timeout,creationflags=subprocess.CREATE_NO_WINDOW)
    text=p.stdout.decode("utf8",errors="replace")
    if p.returncode:
        print("failed",cmd[0:2],p.returncode);print("\n".join([s[:250] for s in text.splitlines() if re.search(r"(?i)error|fail|expected|mismatch|cannot|does not|not found|actual:|code:|✖|ERR!",s)][-28:]).encode("ascii","replace").decode());raise RuntimeError(cmd[0])
    return text
def exercise(mode,draft=False):
    with tempfile.TemporaryDirectory(prefix="pulse48-"+mode+"-") as tmp:
        d=Path(tmp);files=prepare(mode,sources());checked=check(mode,files)
        if draft:
            for n,b in files.items():
                path=d/n;path.parent.mkdir(parents=True,exist_ok=True)
                with path.open("xb") as f:f.write(b)
        else:
            meta=load("archives")[mode];z=root/filename(mode);assert sha(z.read_bytes())==meta["sha256"]
            with zipfile.ZipFile(z) as arc:
                assert len(arc.infolist())==len(files)
                for n in files:
                    raw=arc.read(z.stem+"/"+n);assert files[n]==raw and sha(raw)==meta["hashes"][n]
                    path=d/n;path.parent.mkdir(parents=True,exist_ok=True)
                    with path.open("xb") as f:f.write(raw)
        assert not (d/"node_modules").exists() and not any((a/"node_modules/zod").exists() for a in d.parents)
        run(d,["npm.cmd","ci","--ignore-scripts","--offline","--no-audit","--no-fund"])
        lock=json.loads(files["package-lock.json"]);resolved={}
        for dep,v in lock["packages"].items():
            if not dep:continue
            file=(d/dep/"package.json").resolve();assert file.is_relative_to(d) and json.loads(file.read_bytes())["version"]==v["version"]
            resolved[dep[13:]]=v["version"]
        expected={n for n in files if n not in [".gitignore","package-lock.json"]}
        packed=json.loads(run(d,["npm.cmd","pack","--dry-run","--json","--offline","--ignore-scripts"]))[0];got={r["path"] for r in packed["files"]};assert got==expected,(got-expected,expected-got)
        if mode=="core":
            out=run(d,["npm.cmd","run","demo","--silent"]);assert "review / ambiguous" in out and "canResend: false" in out
        else:
            out=run(d,["node","--input-type=module","-e","import {name} from './index.js';console.log(name)"]);assert "pulse-local-loop" in out
        text=run(d,["npm.cmd","test"],timeout=155)
        numbers={k:int(n) for k,n in re.findall(r"(?:#|ℹ) (tests|pass|fail|cancelled|skipped|todo) (\d+)",text)}
        print(mode,numbers,flush=True);assert numbers["pass"]==numbers["tests"]==(27 if mode=="core" else 318) and not any(numbers[k] for k in ("fail","cancelled","skipped","todo"))
        assert all((d/n).read_bytes()==b for n,b in files.items())
        return dict(archive=sha((root/filename(mode)).read_bytes()) if not draft else None,sourceFiles=checked["files"],packed=len(got),suite=numbers,locked=resolved,smoke="review / ambiguous" if mode=="core" else "pulse-local-loop",offline=True,host=False)
if __name__=="__main__":
    assert sys.argv[1] in ("core","plugin");mode=sys.argv[1];draft="draft" in sys.argv
    val=exercise(mode,draft)
    if not draft:store("clean-"+mode,val)
