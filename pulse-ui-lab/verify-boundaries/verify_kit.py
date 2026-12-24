"""Test the files offered to end users, offline, with no npm install."""
from pathlib import Path
import json,tempfile,zipfile,os,sys,shutil,subprocess,re
sys.path.insert(0,str(Path(__file__).resolve().parent))
from package import root,safe,checkfiles,hash_bytes
def verify():
    info=json.loads((root/"package-info.json").read_bytes());file=root/info["zip"];assert hash_bytes(file.read_bytes())==info["sha256"]
    source,_=checkfiles();assert all(info["hashes"][k]==hash_bytes(b) for k,b in source.items())
    with tempfile.TemporaryDirectory(prefix="pulse55-host-") as tmp:
        d=Path(tmp);assert not any((p/"node_modules/zod").exists() for p in d.parents)
        with zipfile.ZipFile(file) as z:
            assert len(z.namelist())==len(set(z.namelist()))==len(info["hashes"]) and z.testzip() is None
            for n,h in info["hashes"].items():
                safe(n);p=d/n;assert p.resolve().is_relative_to(d);raw=z.read("dsh-pulse/"+n);assert hash_bytes(raw)==h,n
                p.parent.mkdir(parents=True,exist_ok=True)
                with p.open("xb") as f:f.write(raw)
        env={k:v for k,v in os.environ.items() if k.upper() not in ("GH_TOKEN","GITHUB_TOKEN","PYTHONPATH","NODE_PATH","NODE_OPTIONS","NPM_TOKEN")};env["npm_config_offline"]="true"
        def invoke(args):
            result=subprocess.run([shutil.which("node"),*args],env=env,cwd=d,capture_output=True,text=True,encoding="utf8",errors="replace",timeout=130,creationflags=subprocess.CREATE_NO_WINDOW)
            if result.returncode:
                lines=[l[:165] for l in (result.stdout+result.stderr).splitlines() if re.search(r"(?i)error|fail|cannot|expected|not ok|✖|code:",l)]
                print("\n".join(lines[-15:]).encode("ascii","replace").decode());raise RuntimeError("validation failed")
            return result.stdout
        mounted=json.loads(invoke([str(root/"mount.mjs")]));assert mounted["checks"]==16 and mounted["calls"]==20 and not mounted["profile"];print("isolated host",mounted,flush=True)
        exp=json.loads(invoke(["experiments/reproduce.mjs","--json"]));assert exp==json.loads((root/"synthetic.json").read_bytes())
        for lang in ("zh","en"):assert json.loads((d/("locale/"+lang+".json")).read_bytes())["meta"]["title"]=="Pulse"
        demo=invoke(["experiments/ordered.mjs"]).splitlines();assert demo==["current OK 3 responses","old OK 3 responses","restart OK 2 responses","unsupported OK 0 responses"]
        scenes=invoke(["experiments/sources.mjs"]).splitlines();assert scenes==["scene: matched / changed / unavailable","audio: front / off-axis / duplicated"]
        out=invoke(["--test","--test-concurrency=1","--test-reporter=spec","test/*.test.js"])
        stats={k:int(n) for k,n in re.findall(r"(?:#|ℹ) (tests|pass|fail|skipped|cancelled|todo) (\d+)",out)}
        assert stats["pass"]==stats["tests"]==370 and all(stats[k]==0 for k in ("skipped","cancelled","fail","todo")),stats
        for n,h in info["hashes"].items():assert hash_bytes((d/n).read_bytes())==h,n
    report=dict(sha256=info["sha256"],results=stats,host=mounted,install=False,experiments=exp["checks"],demo=demo,sources=scenes,display="Pulse");target=root/"verified.json"
    if target.is_file():assert json.loads(target.read_bytes())==report
    else:
        with target.open("x",encoding="utf8") as f:json.dump(report,f,indent=2);f.write("\n")
    print(stats)
if __name__=="__main__":verify()
