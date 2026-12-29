"""Verify that the standalone audit rejects inconsistent copies. Fixtures only, no Office."""
from copy import deepcopy
from pathlib import Path
import json, runpy

if not __debug__:
    raise SystemExit("Keep assertions enabled")
base = Path(__file__).resolve().parent
audit = runpy.run_path(str(base / "audit.py"))["audit"]
data = json.loads((base.parents[1] / "results/field-64/excel.json").read_bytes())
audit(data)
cases = {
    "front geometry": lambda r: r["narrow-cover"]["layouts"][0]["shapes"][-1].update(rect=[64, 36, 3, 48]),
    "hidden caption": lambda r: r["hidden"]["captions"][0].append(dict(id=1, label="hidden")),
    "masked becomes visible": lambda r: r["center-cover"]["layouts"][0]["shapes"][-1].update(visible=False),
    "truncation": lambda r: r["too-many"]["projections"][0].update(truncated=False),
    "different epoch": lambda r: r["reopened"]["layouts"][1].update(epoch=r["reopened"]["layouts"][0]["epoch"]),
    "bad box": lambda r: r["full-width"]["projections"][0]["items"][0].update(box=[0, 0, 1, 1]),
    "duplicate resolved by key": lambda r: r["duplicate-pinned"].update(actual="candidate"),
    "stale approval": lambda r: r["new-object"]["proposal"].update(authorized=True),
    "missing layer check": lambda r: r["behind"]["reads"].pop(),
    "changed mid-read": lambda r: r["changed-during-caption"].update(returned=1),
}
for key, mutate in cases.items():
    copy = deepcopy(data)
    mutate({r["key"]: r for r in copy["rows"]})
    try:
        audit(copy)
    except AssertionError:
        continue
    raise AssertionError(key)
print(json.dumps({"rejected": list(cases)}))
