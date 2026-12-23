"""Re-evaluate the pinned candidates, without switching the working plugin back."""
import hashlib,sys,json,shutil,subprocess,tempfile
from pathlib import Path
base=Path(__file__).resolve().parent;work=base.parents[1]
def read(path):return json.loads((base/path).read_bytes())
def hashfile(p):return hashlib.sha256(p.read_bytes()).hexdigest()
original=read("capture-version.json")
with tempfile.TemporaryDirectory(prefix="pulse19-locked-") as root:
    root=Path(root);out=root/"pulse-ui-lab"/"auto-observe";out.mkdir(parents=True)
    def copy(n,expected=None):
        src=(base/n).resolve();dst=root/src.relative_to(work)
        if not dst.exists():
            dst.parent.mkdir(parents=True,exist_ok=True)
            if n in original:dst.write_bytes(("\n".join(original[n])+"\n").encode())
            else:shutil.copyfile(src,dst)
        if expected:assert hashfile(dst)==expected,n
    for ref in ["panel","hints","align","guard"]:
        lock=ref+"-lock.json";copy(lock);files=read(lock)
        if ref=="align":files=files["files"]
        for n,h in files.items():copy(n,h)
    for n in ("../../dsh-pulse/package.json","align-review.py"):copy(n)
    first=(base/"align-score.py").read_bytes();repaired=(base/"align-review.py").read_bytes()
    assert first.replace(b'read("align-lock.json").items()',b'read("align-lock.json")["files"].items()')==repaired
    for part in ["first","second"]:
        for ending in ["panel.json.gz","guard.json.gz","align.json","hints.json"]:copy(part+"-"+ending)
    for script in ["hints.mjs","align.mjs"]:
        subprocess.run(["node",script,"first","second"],cwd=out,check=True,timeout=70)
    for name in ["live-score.py","guard-score.py","hints-score.py","align-review.py"]:
        subprocess.run([sys.executable,"-I","-B",name,"first","second"],cwd=out,check=True,timeout=35)
    for split in ("first","second"):
        for part in ("panel","guard","hints-score","align-score"):
            n=f"{split}-{part}.json";assert read(n)==json.loads((out/n).read_bytes()),n
    print("PASS: 8 score reports and 4 full scheduling archives; only the manifest selector was repaired")
