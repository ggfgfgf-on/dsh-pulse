from pathlib import Path
import json,gzip,hashlib
from collections import Counter
P=json.loads(Path("plan.json").read_text(encoding="utf-8-sig"));S=json.loads(Path("sources.json").read_text(encoding="utf-8-sig"))
data={s:[] for s in P["splits"]};speakers=set();stats={}

with gzip.open("sync.jsonl.gz","rt",encoding="utf-8") as src:
    for j,line in enumerate(src):
        b=json.loads(line);assert b["group"]==j and len(b["rows"])==4
        split=b["rows"][0]["split"]
        for r in b["rows"]:
            assert r["split"]==split
            d,sp,rep=r["clip"][:-4].split("_");assert sp in S["split"][split] and (int(rep)<5)==(split=="test")
        data[split].append(b)
assert j==119
Path("data").mkdir(exist_ok=True)
for split,groups in data.items():
    assert len(groups)*4==P["splits"][split]
    clips=Counter(x["clip"] for g in groups for x in g["rows"])
    assert all(v==(2 if split=="test" else 1) for v in clips.values())
    if split=="test":assert all(len(set(x["clip"] for x in b["rows"]))==2 for b in groups)
    dest=Path("data")/(split+".json.gz")
    raw=json.dumps(groups,separators=(",",":")).encode();dest.write_bytes(gzip.compress(raw,mtime=0))
    stats[split]=dict(clips=len(clips),groups=len(groups),frames=sum(len(g["frames"]) for g in groups),sha=hashlib.sha256(dest.read_bytes()).hexdigest())
Path("data/splits.json").write_text(json.dumps(stats,indent=2));print(stats)
