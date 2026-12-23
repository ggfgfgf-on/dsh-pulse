"""Fail on any frozen source mismatch not explicitly described in postlock.json."""
import json,hashlib
from pathlib import Path
root=Path(__file__).resolve().parent;lock=json.loads((root/"lock.json").read_text());post=json.loads((root/"postlock.json").read_text())
allowed={row["file"] for row in post["changes"]};actual=[]
for f,h in lock["hashes"].items():
    p=root/f
    if p.is_file() and hashlib.sha256(p.read_bytes()).hexdigest()!=h:actual.append(f)
unexpected=sorted(set(actual)-allowed);assert not unexpected,unexpected
assert len([r for r in lock["choices"][lock["best"]]])==3
print({"best":lock["best"],"lockedFiles":len(lock["hashes"]),"documentedPostLockChanges":actual,"undocumentedChanges":unexpected})
