from pathlib import Path
from hashlib import sha256
import json,shutil,gzip
up=Path("../pulse-value");paths=[up/"data"/f for f in ["external.jsonl.gz","second.jsonl.gz"]]
assert [sha256(p.read_bytes()).hexdigest() for p in paths]==["37b3a4c9eb6709a3a418a96cedfb6dfb4816429c989f7d61ac5eb71a0dbb695d","83e76890354a9151da61dd0054a40fa0da09978b8fc14107af04662de291d726"]
used=set()
for p in paths:
    with gzip.open(p,"rt",encoding="utf-8") as src:
        for group in src:used.update(r["speaker"] for r in json.loads(group)["rows"])
assert len(used)==1056;Path("previous_ids.json").write_text(json.dumps(sorted(used),indent=1))
Path("data").mkdir(exist_ok=True);Path("weights").mkdir(exist_ok=True)
manifest=json.loads((up/"sealed.json").read_text())["hashes"]
for f,h in manifest.items():
    if not f.startswith("weights/dual"):continue
    assert sha256((up/f).read_bytes()).hexdigest()==h;assert not Path(f).exists();shutil.copyfile(up/f,f)
print("prior IDs checked",len(used))
