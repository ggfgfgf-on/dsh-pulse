"""Build a shared Windows kit from the explicit source list and pinned npm tarballs."""
from pathlib import Path,PurePosixPath
import json,hashlib,os,shutil,zipfile,tempfile,subprocess,re,sys,stat
from io import BytesIO
root=Path(__file__).resolve().parent;repo=root.parents[1]/"dsh-pulse-github"
spec=json.loads((root/"payload.json").read_bytes())
def hash_bytes(b):return hashlib.sha256(b).hexdigest()
def safe(rel):
    t=PurePosixPath(rel);assert t.as_posix()==rel and not t.is_absolute() and not set(t.parts)&{"..",".",".git","__pycache__",".pulse-audio"} and ":" not in rel and "\\" not in rel,rel
    assert t.suffix.lower() not in (".exe",".dll",".f32",".npz",".pt",".tflite",".pkl",".key",".pem",".env",".mp3",".wav",".mp4",".png",".jpg",".zip",".log"),rel
    assert t.name not in (".env",".npmrc",".gitconfig"),rel
def checkfiles():
    seen={};links=0;alerts=[]
    for n in spec["files"]:
        safe(n);p=repo/n;assert p.is_file() and not p.is_symlink() and p.resolve().is_relative_to(repo) and not n.startswith("node_modules/")
        raw=p.read_bytes();text=raw.decode("utf8");assert "\x00" not in text and len(raw)<900000,n
        for rule,pattern in [("local",r"(?i)(?:[a-z]:[\\/]+(?:users|dshwork|deepseek-harness)|/home/[^/ ]+/|/users/[^/ ]+/)"),("headers",r"-----BEGIN [A-Z ]*PRIVATE KEY-----"),("secrets",r"(?:gh[pousr]_[a-zA-Z0-9_]{28,}|sk-[A-Za-z0-9_-]{28,}|AKIA[A-Z0-9]{16})")]:
            if re.search(pattern,text):alerts.append((rule,n))
        if n.endswith(".md"):
            for link in re.findall(r"\]\(([^)]+)\)",text):
                if link.startswith(("https://","#")):continue
                target=(p.parent/link.split("#")[0]).resolve();assert target.is_relative_to(repo) and target.relative_to(repo).as_posix() in spec["files"],(n,link);links+=1
        if n.endswith(".json"):json.loads(raw)
        if n in spec["unchanged"]:assert hash_bytes(raw)==spec["unchanged"][n],n
        assert not re.search(r"个人版|(?i:personal (?:edition|preview)|0[.]3[.]0-personal)",text),n
        seen[n]=raw
    assert not alerts,alerts
    for n in ("LICENSE","COMMERCIAL.md","THIRD_PARTY_NOTICES.md","README.md","package-lock.json","index.js","locale/en.json","locale/zh.json","cordis.patch.yml"):assert n in seen
    pkg=json.loads(seen["package.json"]);lock=json.loads(seen["package-lock.json"])
    for k in ("name","version","license","engines","dependencies"):assert pkg[k]==lock["packages"][""][k]
    assert pkg["private"] and pkg["license"]=="SEE LICENSE IN LICENSE" and pkg["version"]==spec["version"]
    return seen,links
def pack():
    files,links=checkfiles();lock=json.loads(files["package-lock.json"]);count=len(files);extras={}
    with tempfile.TemporaryDirectory(prefix="p52-build-") as tmp:
        d=Path(tmp)
        for n in ("package.json","package-lock.json"):shutil.copyfile(repo/n,d/n)
        subprocess.run([shutil.which("npm.cmd"),"ci","--offline","--omit=dev","--ignore-scripts","--no-audit","--no-fund"],cwd=d,timeout=35,check=True)
        for name,meta in lock["packages"].items():
            if name=="":continue
            assert re.fullmatch(r"node_modules/(?:@jitl/quickjs-(?:ffi-types|wasmfile-release-sync)|quickjs-emscripten-core|zod)",name) and meta["license"]=="MIT"
            top=d/name;assert (top/"LICENSE").is_file() and json.loads((top/"package.json").read_bytes())["version"]==meta["version"]
            for path in top.rglob("*"):
                assert path.resolve().is_relative_to(top) and not path.is_symlink()
                if path.is_dir():continue
                key=path.relative_to(d).as_posix();safe(key);assert key not in files;files[key]=path.read_bytes()
            extras[name[13:]]=meta["version"]
    blob=BytesIO();prefix="dsh-pulse/"
    with zipfile.ZipFile(blob,"w",compression=zipfile.ZIP_DEFLATED,compresslevel=9) as z:
        for k,b in sorted(files.items()):
            item=zipfile.ZipInfo(prefix+k,(2026,12,23,0,0,0));item.create_system=3;item.external_attr=(stat.S_IFREG|0o644)<<16;z.writestr(item,b,compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)
    data=blob.getvalue();file=root/spec["zip"];info=dict(bytes=len(data),zip=spec["zip"],sha256=hash_bytes(data),source=count,dependencies=extras,total=len(files),links=links,hashes={k:hash_bytes(v) for k,v in sorted(files.items())})
    if file.exists():assert file.read_bytes()==data and json.loads((root/"package-info.json").read_bytes())==info
    else:
        with file.open("xb") as f:f.write(data)
        with (root/"package-info.json").open("x",encoding="utf8") as f:json.dump(info,f,indent=2);f.write("\n")
        with (root/(file.name+".sha256")).open("x",encoding="ascii",newline="\n") as f:f.write(info["sha256"]+"  "+file.name+"\n")
    print({k:v for k,v in info.items() if k!="hashes"})
if __name__=="__main__":pack()
