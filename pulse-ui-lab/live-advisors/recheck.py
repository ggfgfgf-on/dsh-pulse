"""Run the exact sealed scorer in a private tree. No changes to the fresh-clock capture archive."""
import sys,tempfile,hashlib,json,subprocess,shutil
from pathlib import Path
base=Path(__file__).resolve().parent;workspace=base.parents[1]
def read(file):return json.loads((base/file).read_bytes())
def sha(blob):return hashlib.sha256(blob).hexdigest()

def panel():
    pinned=read("panel-lock.json");original=read("panel-wording.json")
    with tempfile.TemporaryDirectory(prefix="pulse18-score-") as tmp:
        tmp=Path(tmp);lab=tmp/"pulse-ui-lab"/"live-advisors"
        for file,want in pinned.items():
            source=(base/file).resolve();dest=tmp/source.relative_to(workspace)
            raw=("\n".join(original[file])+"\n").encode() if file in original else source.read_bytes()
            assert sha(raw)==want,file
            dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(raw)
        for file in ("panel-lock.json","first-panel.json.gz","second-panel.json.gz"):
            shutil.copyfile(base/file,lab/file)
        subprocess.run([sys.executable,"-I","-B","live-score.py","first","second"],cwd=lab,timeout=20,check=True)
        for name in ("first-panel.json","second-panel.json"):assert read(name)==json.loads((lab/name).read_bytes())
    print("PASS: 2 archived panel reports;",len(pinned),"file hashes")

def sources():
    for name in ("voice-lock.json","event-lock.json"):
        doc=read(name)
        for file,want in (doc.get("hashes") or doc["files"]).items():assert sha((base/file).read_bytes())==want,file
    data=read("cross-check.json");assert data["audio"]==650
    for part in ("first","second"):
        assert len(data[part])==96
        for kind in ("native","equalPrefix"):
            info=read(part+"-panel.json")[kind]
            for tag,delta in info["comparisons"].items():
                a,b=tag.split("-");assert delta["gain"]-delta["loss"]==info["arms"][a]["timely"]-info["arms"][b]["timely"]
    print("PASS: event / voice locks; all cross-checks")

if __name__=="__main__":panel();sources()
