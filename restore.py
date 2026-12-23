"""Restore the experiment files next to this script; never overwrite an unverified file."""
import argparse,hashlib,json,os,re,shutil,sys,tarfile,tempfile,time,urllib.request,urllib.error
from pathlib import Path,PurePosixPath
root=Path(__file__).resolve().parent
index=json.loads((root/"INDEX.json").read_bytes())
if index.get("schema")!=1 or index.get("repo")!="ggfgfgf-on/dsh-pulse" or index.get("tag")!="research-v0.54":raise ValueError("Unexpected research index")
url="https://github.com/ggfgfgf-on/dsh-pulse/releases/download/research-v0.54/"
def target(name):
    p=PurePosixPath(name)
    if not p.parts or p.is_absolute() or p.as_posix()!=name or ":" in name or "\\" in name or any(s in ("..",".",".git") for s in p.parts):raise ValueError("Invalid archive path")
    if not (p.parts[0]=="dsh-pulse" or p.parts[0].startswith("pulse-")):raise ValueError("Unexpected root")
    f=root/name
    if not f.resolve().is_relative_to(root) or f.resolve()!=f:raise ValueError("Archive target is not a normal local path")
    return f
def verify(file,entry):
    if file.is_symlink() or not file.is_file() or file.stat().st_size!=entry["bytes"]:raise ValueError("missing or wrong size: "+str(file))
    with file.open("rb") as f:checksum=hashlib.file_digest(f,"sha256").hexdigest()
    if checksum!=entry["sha256"]:raise ValueError("checksum mismatch: "+str(file))
def obtain(cache,entry,offline):
    name=entry["name"]
    if not re.fullmatch(r"pulse-50-[a-z-]+[.]tar[.]zst(?:[.][0-9]{3})?",name):raise ValueError("unexpected asset name")
    f=cache/name
    if not f.exists() and not offline:
        for attempt in range(3):
            try:
                with tempfile.NamedTemporaryFile(dir=cache,delete=False) as tmp:
                    temp=Path(tmp.name)
                    with urllib.request.urlopen(url+name,timeout=55) as r:
                        if not r.geturl().startswith("https://"):raise ValueError("unexpected transport")
                        left=entry["bytes"]
                        while left:
                            chunk=r.read(min(1048576,left))
                            if not chunk:raise IOError("incomplete response")
                            tmp.write(chunk);left-=len(chunk)
                        if r.read(1):raise ValueError("unexpected asset length")
                verify(temp,entry);os.link(temp,f);break
            except (OSError,urllib.error.URLError):
                if attempt==2:raise
                time.sleep(1+attempt)
            finally:
                if "temp" in locals() and temp.is_file():temp.unlink()
    verify(f,entry);return f
def restore(key,cache,offline,check_only):
    import zstandard as zstd
    group=index["volumes"][key];pending=dict(group["files"])
    with tempfile.TemporaryFile(dir=cache) as volume:
        for entry in group["parts"]:
            with obtain(cache,entry,offline).open("rb") as part:shutil.copyfileobj(part,volume)
        volume.seek(0)
        with zstd.ZstdDecompressor(max_window_size=1<<28).stream_reader(volume) as data,tarfile.open(fileobj=data,mode="r|") as arc:
            for item in arc:
                if not item.isfile() or item.name not in pending:raise ValueError("unlisted or duplicate entry")
                meta=pending.pop(item.name);dest=target(item.name)
                if item.size!=meta["bytes"]:raise ValueError("unexpected entry length")
                if dest.exists():verify(dest,meta)
                with arc.extractfile(item) as inp:
                    if check_only or dest.exists():
                        if hashlib.file_digest(inp,"sha256").hexdigest()!=meta["sha256"]:raise ValueError("entry digest mismatch")
                        continue
                    dest.parent.mkdir(parents=True,exist_ok=True)
                    with tempfile.NamedTemporaryFile(dir=dest.parent,delete=False) as f:
                        tmp=Path(f.name);shutil.copyfileobj(inp,f)
                    try:verify(tmp,meta);os.link(tmp,dest)
                    finally:tmp.unlink(missing_ok=True)
            if pending:raise ValueError("archive missing files")
    print(key,len(group["files"]),"verified",flush=True)
def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("groups",nargs="*",help="Named groups or all; no group means verify Git files only")
    parser.add_argument("--cache",type=Path,default=root/".research-downloads")
    parser.add_argument("--offline",action="store_true",help="never contact GitHub")
    parser.add_argument("--check-only",action="store_true",help="verify volumes without extracting files")
    parser.add_argument("--local",action="store_true",help="verify the previously restored files, no downloads")
    args=parser.parse_args();groups=list(index["volumes"]) if args.groups==["all"] else args.groups
    if set(groups)-index["volumes"].keys():parser.error("use all or: "+", ".join(index["volumes"]))
    for n,t in index["tree"].items():verify(target(n),t)
    print(len(index["tree"]),"Git inputs verified",flush=True)
    if args.local:
        for key in groups:
            for n,t in index["volumes"][key]["files"].items():verify(target(n),t)
            print(key,"restored files OK")
        return
    if not groups:return
    cache=args.cache.resolve();cache.mkdir(exist_ok=True,parents=True)
    for key in groups:restore(key,cache,args.offline,args.check_only)
if __name__=="__main__":main()
