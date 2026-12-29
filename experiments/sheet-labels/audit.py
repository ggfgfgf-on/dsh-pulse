"""Rebuild the visible set from Excel rectangles; never start or connect to Office."""
from collections import Counter
from hashlib import sha256
from pathlib import Path
import itertools, json, math, sys, unicodedata

if not __debug__:
    raise SystemExit("Run with assertions enabled")
ROOT = Path(__file__).resolve().parents[2]
EXPECTED = {
    "candidate": "full-width moved behind hidden-cover edge-contact",
    "missing": "center-cover narrow-cover hidden outside covered-on-reread renamed-on-reread",
    "state": "disabled", "ambiguous": "duplicate duplicate-pinned", "incomplete": "too-many",
    "replaced": "new-object", "changing-snapshot": "moving-layout other-change",
    "binding-refused": "reopened changed-during-caption",
}


def rect(item):
    x, y, w, h = item["rect"]
    assert w > 0 and h > 0 and all(math.isfinite(n) for n in (x, y, w, h))
    return (x, y, x+w, y+h)


def overlap(a, b):
    x, y, right, bottom = rect(a)
    u, v, r, s = rect(b)
    return max(0, min(right, r)-max(x, u)) * max(0, min(bottom, s)-max(y, v))


def eligible(layout):
    shapes = layout["shapes"]
    assert 0 < len(shapes) == len({s["id"] for s in shapes}) <= 64
    assert sorted(s["layer"] for s in shapes) == list(range(1, len(shapes)+1))
    assert all(s["rotation"] == 0 for s in shapes)
    visible = sorted((s for s in shapes if s["visible"]), key=lambda s: -s["layer"])
    kept = {}
    for i, obj in enumerate(visible):
        left, top, right, bottom = rect(obj)
        if obj["button"] and 0 <= left < right <= 900 and 0 <= top < bottom <= 600:
            if not any(overlap(o, obj) for o in visible[:i]):
                kept[obj["id"]] = obj
    return kept


def matching(items):
    def norm(v):
        return " ".join(unicodedata.normalize("NFKC", v).lower().split())
    return [x for x in items if norm(x["label"]) == "核对 a1"]


def button(layout, name="Pulse_review"):
    entry, = (x for x in layout["shapes"] if x["key"] == name)
    return entry


def check_projection(layout, captions, projection):
    keep = eligible(layout)
    assert len(captions) == len(keep) == len(projection["items"])
    assert {c["id"] for c in captions} == set(keep) and not projection["truncated"]
    by_name = {item["key"]: item for item in projection["items"]}
    assert len(by_name) == len(keep)
    for value in captions:
        obj = keep[value["id"]]
        box = [math.floor(v*1000/size + .5) for v, size in zip(rect(obj), (900, 600, 900, 600))]
        assert by_name[obj["key"]] == dict(key=obj["key"], role="button", state="visible" if obj["active"] else "disabled",
            instance="sheet:%d:%d" % (layout["epoch"], obj["id"]), label=value["label"], box=box)
    return matching(projection["items"])


def check_case(row):
    key, layouts = row["key"], row["layouts"]
    first, last = layouts[0], layouts[-1]
    a, b = button(first), button(last)
    assert row["reuseDenied"] and len(layouts) in (1, 2)
    assert 0 < first["epoch"] <= last["epoch"] and first["revision"] >= 1
    if key in ("reopened", "changed-during-caption"):
        assert row["actual"] == "binding-refused" and row["refusedByReader"] and row["authorized"] is None
        assert "proposal" not in row and len(row["captions"]) == 1
        assert {c["id"] for c in row["captions"][0]} == set(eligible(first))
        if key == "reopened":
            assert row["reads"] == [0, 0, 1] and row["returned"] == 1 and last["epoch"] > first["epoch"]
            assert len(row["projections"]) == 1 and len(check_projection(first, row["captions"][0], row["projections"][0])) == 1
        else:
            assert row["reads"] == [0, 1] and row["returned"] == 0 and "projections" not in row
            assert last["epoch"] == first["epoch"] and last["revision"] > first["revision"] and rect(a) != rect(b)
        return
    assert row["authorized"] is False and "refusedByReader" not in row
    assert row["proposal"] == dict(steps=int(row["actual"] == "candidate"), authorized=False, verified=False, review=True)
    assert row["returned"] == len(row["projections"])
    if key == "too-many":
        assert len(eligible(first)) == 33 and row["reads"] == [0] and not row["captions"]
        assert row["projections"] == [dict(items=[], truncated=True)]
        return
    assert row["returned"] in (1, 2) and len(row["reads"]) == 2*row["returned"]
    assert sorted(set(row["reads"])) == list(range(len(layouts))) and row["reads"] == sorted(row["reads"])
    hits = []
    for i, (captions, projection) in enumerate(zip(row["captions"], row["projections"], strict=True)):
        left, right = row["reads"][i*2:i*2+2]
        assert left == right
        hits.append(check_projection(layouts[left], captions, projection))
    if row["actual"] == "candidate":
        assert len(layouts) == 1 and len(hits) == 2 and hits[0] == hits[1] and len(hits[0]) == 1
        assert hits[0][0]["key"] == "Pulse_review" and hits[0][0]["state"] == "visible"
    elif row["actual"] == "missing":
        assert not hits[-1]
    elif row["actual"] == "ambiguous":
        assert len(hits[-1]) == 2 and {r["key"] for r in hits[-1]} == {"Pulse_next", "Pulse_review"}
    elif row["actual"] == "state":
        assert len(hits[-1]) == 1 and hits[-1][0]["state"] == "disabled"
    else:
        assert len(hits) == 2 and all(len(h) == 1 for h in hits)
    if len(layouts) == 2:
        assert len(hits[0]) == 1 and first["epoch"] == last["epoch"] and first["revision"] < last["revision"]
        assert (a["id"] != b["id"]) == (key == "new-object")
    if key in ("behind", "hidden-cover", "center-cover", "edge-contact", "narrow-cover", "covered-on-reread"):
        cover = button(last, None)
        assert (cover["layer"] > b["layer"]) == (key != "behind") and cover["visible"] == (key != "hidden-cover")
        if key == "edge-contact":
            assert rect(b)[2] == rect(cover)[0] and overlap(b, cover) == 0
        else:
            assert overlap(b, cover) > 0
        if key in ("narrow-cover", "covered-on-reread"):
            x, y, w, h = b["rect"]
            l, t, r, bottom = rect(cover)
            assert r-l == 3 and overlap(b, cover) == 3*h
            assert not any(l <= x+w*i <= r and t <= y+h*j <= bottom for i, j in itertools.product((.15, .5, .85), repeat=2))
    if key == "hidden": assert not a["visible"]
    if key == "outside": assert rect(a)[2] > 900
    if key == "moved": assert a["rect"][:2] == [220, 165]
    if key == "full-width": assert hits[0][0]["label"] == "核对 Ａ１"
    if key == "moving-layout": assert rect(a) != rect(b)
    if key == "other-change": assert a == b and rect(button(first, "Pulse_next")) != rect(button(last, "Pulse_next"))
    if key == "renamed-on-reread": assert a == b and len(row["projections"][1]["items"]) == 2


def audit(data):
    assert data["area"] == [0, 0, 900, 600] and data["version"] == "0.3.0-preview.14"
    assert data["excel"]["controls"] == 2 and data["excel"]["ready"] and data["excel"]["readOnly"]
    assert data["protections"] == dict(structureOnly=dict(items=2, captionReads=0, reuseDenied=True, extraTextDenied=True),
                                      stopDenied=True, disposalDenied=True)
    assert data["office"]["closed"] and data["office"]["unchanged"] and data["office"]["processExited"]
    names = ("index.js", "authoring/field.js", "authoring/sense/structured.js", "authoring/sense/plan-live.js",
             "experiments/live-models/dsh-host.mjs", "experiments/sheet-labels/SheetDesk.cs",
             "experiments/sheet-labels/reader.mjs", "experiments/sheet-labels/exercise.mjs")
    assert set(data["pins"]) == set(names)
    for name in names:
        assert data["pins"][name] == sha256((ROOT / name).read_bytes()).hexdigest(), name
    window = data["window"]
    assert not window["authorized"] and window["role"] == "button" and window["reads"] >= 2
    assert window["box"] == [44, 60, 222, 140] and data["windowReads"] == 2*window["reads"]
    rows = data["rows"]
    assert len(rows) == len({row["key"] for row in rows}) == 20
    assert {r["key"]: r["actual"] for r in rows} == {k: v for v, cases in EXPECTED.items() for k in cases.split()}
    for row in rows: check_case(row)
    assert data["office"]["captionReads"] == data["windowReads"] + sum(len(v) for r in rows for v in r["captions"])
    counts = Counter(r["actual"] for r in rows)
    assert data["summary"] == dict(trials=len(rows), candidates=counts["candidate"],
        abstentions=20-counts["candidate"]-counts["binding-refused"], sourceRefusals=counts["binding-refused"],
        reads=sum(r["returned"] for r in rows), authorizations=0, generated=True, screenVerified=False)
    return data["summary"]


if __name__ == "__main__":
    file = ROOT / "results/field-64/excel.json"
    print(json.dumps(audit(json.loads(file.read_bytes())), sort_keys=True))
