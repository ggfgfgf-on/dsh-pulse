from pathlib import Path
import zipfile,hashlib,json,os,sys
root=Path(__file__).resolve().parent
lock=json.loads((root/"lock.json").read_text(encoding="utf8"))
target=root.parent/"pulse-sync-0.4.zip"
def sha(b):return hashlib.sha256(b).hexdigest()
def verify(p):
    with zipfile.ZipFile(p) as z:
        assert z.testzip() is None
        assert "routes.npz" in z.namelist()
        assert sha(z.read("routes.npz"))==json.loads(z.read("results.json"))["routeSha"]
        for f,h in lock["hashes"].items():assert sha(z.read(f))==h,f
        assert len([f for f in z.namelist() if f.endswith(".pt")])==111
        for f in z.namelist():
            assert f.endswith((".py",".cs",".md",".json",".gz",".pt",".npz")) and not any(k in f for k in ("secret","srv.log","tmp-server"))
            assert sha(z.read(f))==sha((root/f).read_bytes()),f
        print("Verified",len(z.namelist()),"files, 105 checkpoints, 6 initial states, all raw routes")
if __name__=="__main__":
    if "--check" in sys.argv:verify(target);sys.exit(0)
    tmp=root.parent/"pulse-sync-verified.tmp.zip"
    if target.exists():assert sha(target.read_bytes())=="0362a3d04b673d190738d39672c604771924f1813bf7360235ad639469e7ca17"
    with zipfile.ZipFile(tmp,"x",zipfile.ZIP_DEFLATED,compresslevel=4) as z:
        for f in sorted(root.rglob("*")):
            rel=f.relative_to(root)
            if not f.is_file() or f.is_symlink():continue
            if len(rel.parts)>1 and rel.parts[0] not in ["fit","start","data"]:continue
            if f.suffix in [".py",".json",".cs",".md",".gz",".npz",".pt"]:z.write(f,rel.as_posix())
    verify(tmp);os.replace(tmp,target);print(target.name,target.stat().st_size,sha(target.read_bytes()))
