"""Independent rescore: evaluate locked coefficients from stored, non-waveform features."""
import json
import hashlib
from pathlib import Path
import numpy as np

folder=Path(__file__).resolve().parent
load=lambda p: json.loads((folder/p).read_text(encoding="utf-8"))
sha=lambda p: hashlib.sha256((folder/p).read_bytes()).hexdigest()
lock=load("sound-lock.json")
report=load("sound-score.json")
assert report["locked"]==lock["weights"]==sha("sound04.npz")
assert report["split"]==sha("eval-features.npz") and lock["dev"]==sha("dev-features.npz")
for name,expected in lock["sources"].items():assert sha(name)==expected
with np.load(folder/"dev-features.npz",allow_pickle=False) as dev:
    history=json.loads(str(dev["meta"]))
with np.load(folder/"eval-features.npz",allow_pickle=False) as archive:
    rows=json.loads(str(archive["meta"]));features=archive["x"]
assert len(history)==320 and len(rows)==270
labels=report["order"];byKey={row["key"]:row for row in report["cases"]}
assert len(byKey)==report["n"]
used={k:{row[k] for row in history} for k in ("sha","key","source")}
with np.load(folder/"sound04.npz",allow_pickle=False) as fitted:
    assert list(fitted["labels"])==labels
    W=fitted["W"];b=fitted["b"];cut=float(fitted["threshold"])
assert W.shape==(5,2592) and cut==lock["chosen"]["threshold"]
counts={(condition,model):np.zeros((5,5),dtype=int) for condition in ("clean","noisy12dB") for model in ("candidate","lab03")}
excluded=[]
for vec,meta in zip(features,rows,strict=True):
    if any(meta[k] in v for k,v in used.items()):
        excluded.append(meta["key"]);continue
    for k,v in used.items():v.add(meta[k])
    row=byKey[meta["key"]]
    assert row["target"]==meta["label"] and row["sha"]==meta["sha"]
    for i,mode in enumerate(("clean","noisy12dB")):
        logits=np.dot(W,vec[i])+b;winner=int(logits.argmax())
        score=1/np.exp(logits-logits[winner]).sum()
        answer=labels[winner] if score>=cut else "unknown"
        assert answer==row["candidate"][i]
        previous=meta["baselineNoise" if i else "baseline"]
        assert row["lab03"][i]==("notification" if previous=="beep" else previous)
        for model in ("candidate","lab03"):counts[mode,model][labels.index(row["target"]),labels.index(row[model][i])]+=1
assert excluded==report["excluded"]
for (mode,model),m in counts.items():
    assert m.tolist()==report[mode][model]["matrix"]
    print(mode,model,int(np.trace(m)),int(m.sum()),"unknown->known",int(m[-1,:-1].sum()))
print("Verified source isolation, lock and paired confusion matrices")
