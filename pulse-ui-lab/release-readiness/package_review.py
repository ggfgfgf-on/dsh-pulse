"""Assemble two allow-listed review archives. Nothing is installed into a DSH profile."""
from pathlib import Path, PurePosixPath
from io import BytesIO
import hashlib, json, re, zipfile, sys
root=Path(__file__).resolve().parent; project=root.parents[1]; src=project/"dsh-pulse"
def load(n):return json.loads((root/(n+".json")).read_bytes())
def sha(b):return hashlib.sha256(b).hexdigest()
def store(n,d):
    f=root/(n+".json")
    if f.exists():assert load(n)==d,n
    else:
        with f.open("x",encoding="utf8",newline="\n") as out:json.dump(d,out,indent=2,ensure_ascii=False,allow_nan=False);out.write("\n")
plan=load("plan");modes=("core","plugin")
def filename(mode):
    p=load(mode+"/package");return p["name"]+"-"+p["version"]+("-REVIEW" if mode=="core" else "-INTERNAL")+".zip"
def read_file(path):
    assert path.is_file() and not path.is_symlink() and path.resolve().is_relative_to(project);return path.read_bytes()
def safe(n):
    p=PurePosixPath(n);assert not p.is_absolute() and p.as_posix()==n and all(t not in (".","..",".git","node_modules",".pulse-audio","__pycache__") and ":" not in t and "\\" not in t for t in p.parts),n
    assert n==".gitignore" or p.suffix in (".md",".cs",".py",".js",".svg",".yml",".json",".npz",".f32"),n
def sources():
    assert sha((root.parent/"unreceipted/release.json").read_bytes())==plan["previous"]
    previous=load("../unreceipted/release")["files"];files={}
    for n,want in plan["locked"].items():
        safe(n);b=read_file(src/n);assert sha(b)==want,n;files[n]=b
    assert all(sha(files[k])==h for k,h in previous.items()) and len(previous)==174
    return files
def prepare(mode,allfiles):
    base=root/mode;assert mode in modes
    out={"SECURITY.md":read_file(root/"common/SECURITY.md"),".gitignore":read_file(root/"common/gitignore.txt")}
    if mode=="plugin":
        out.update(allfiles);s=out["README.md"].decode("utf8")
        s=re.sub(r"\[([^\]]+)\]\((?:\.\./|results/)[^)]+\)",r"\1（内部实验资料）",s)
        out["GUIDE.zh.md"]=s.replace("此机已经安装。","可选资源不随包提供。").replace("0.3.0（Windows 原型）","0.3.0（Windows 原型 · 开发参考）").encode()
        overrides=["MODEL_SOURCES.md"]
    else:
        out.update({n:allfiles[n] for n in plan["selected"]})
        # The integration test in each upstream file requires Cordis. Keep it in the plugin suite only.
        for n,(imp,start,end) in plan["tests"].items():
            lines=allfiles[n].decode("utf8").splitlines();assert "rules.js" in lines[imp-1] and lines[start-1].startswith("test(") and lines[end-1]=="})"
            out[n]=("\n".join(s for i,s in enumerate(lines,1) if i!=imp and not start<=i<=end)+"\n").encode()
        overrides=["index.js","examples/lost-reply.js","test/api.test.js"]
    for n in ["README.md","package.json","package-lock.json","THIRD_PARTY_NOTICES.md",*overrides]:out[n]=read_file(base/n)
    return out
def check(mode,files):
    pkg=json.loads(files["package.json"]);lock=json.loads(files["package-lock.json"]);assert pkg["private"] is True and pkg["license"]=="UNLICENSED"
    for key in ("name","version","dependencies","engines","license"):assert pkg[key]==lock["packages"][""][key]
    assert len(files)==len(set(k.lower() for k in files));links=0;binary=[];tests=0;warnings=[]
    for n,b in sorted(files.items()):
        safe(n);assert not n.startswith("results/") or n=="results/canvas-v3/events.json"
        if n in plan["weights"]:binary.append(n);continue
        s=b.decode("utf8");assert "\x00" not in s
        # Report categories and paths only, never a matching value.
        for label,pattern in [("machine",r"(?i)(?:[a-z]:[\\/]+(?:users|dshwork|deepseek-harness)|/home/[^/ ]+/|/users/[^/ ]+/)"),("key-block",r"-----BEGIN [A-Z ]*PRIVATE KEY-----"),("literal",r"(?:gh[pousr]_[a-zA-Z0-9_]{28,}|sk-[A-Za-z0-9_-]{28,}|AKIA[A-Z0-9]{16})")]:
            if re.search(pattern,s):warnings.append([label,n])
        if n.endswith(".md"):
            for url in re.findall(r"\]\(([^)]+)\)",s):
                if url.startswith(("https://","http://","#")):continue
                assert url.split("#")[0] in files,(n,url);links+=1
        if n.endswith(".test.js"):tests+=1
        if n.endswith(".json"):json.loads(b)
    if mode=="core":assert not binary and not any(n.startswith(("native/","visual/","results/")) for n in files)
    else:
        assert sorted(plan["weights"])==binary and tests==42
        for n in ["locale/en.json","locale/zh.json","icon.svg","cordis.patch.yml","index.js"]:assert n in files
        events=json.loads(files["results/canvas-v3/events.json"])
        for x in events:
            assert all(isinstance(v,(int,float,bool)) or v is None or (k in ("kind","scene","point","stage") and re.fullmatch(r"[A-Za-z0-9_-]{1,28}",v)) for k,v in x.items())
    assert not warnings,warnings
    return dict(files=len(files),docs=links,weights=binary,tests=tests,dependencies=len(lock["packages"])-1,scan=warnings,sourceBytes=sum(map(len,files.values())))
def packed(mode,files):
    z=BytesIO();folder=filename(mode)[:-4]+"/"
    with zipfile.ZipFile(z,"w") as f:
        for n,body in sorted(files.items()):
            part=zipfile.ZipInfo(folder+n,(2026,12,23,0,0,0));part.create_system=3;part.external_attr=0o100644<<16;f.writestr(part,body,compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)
    return z.getvalue()
def export(record=False):
    allfiles=sources();report={};payloads={}
    for mode in modes:
        files=prepare(mode,allfiles);row=check(mode,files);blob=packed(mode,files);p=root/filename(mode);payloads[p]=blob
        report[mode]={**row,"archive":p.name,"sha256":sha(blob),"bytes":len(blob),"hashes":{k:sha(v) for k,v in sorted(files.items())}}
    if record:
        assert not any(p.exists() for p in payloads) and not (root/"archives.json").exists()
        for p,b in payloads.items():
            with p.open("xb") as f:f.write(b)
        store("archives",report)
    else:
        assert load("archives")==report
        for p,b in payloads.items():assert p.read_bytes()==b
    print({k:(v["files"],v["bytes"],v["tests"],v["docs"]) for k,v in report.items()})
if __name__=="__main__":export(sys.argv[1:]==["record"])
