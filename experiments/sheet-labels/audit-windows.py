"""Independently check the window trace and the side-by-side Excel observations."""
from pathlib import Path
from hashlib import sha256
import json, sys

if not __debug__:
    raise SystemExit("Run with checks enabled")
ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "results/field-64"


def check_windows(data):
    assert data["durationMs"] == 390 and data["version"] == "0.3.0-preview.14"
    office = data["office"]
    assert data["excel"]["readOnly"] and data["excel"]["controls"] == 2 and data["excel"]["ready"]
    assert office["processExited"] and office["unchanged"] and office["closed"]
    expected = {"stable-" + str(k): "candidate" for k in range(8)}
    expected.update({"duplicate-" + str(k): "ambiguous" for k in range(8)})
    expected.update({"edge":"candidate", "covered":"missing", "event-still":"candidate",
                     "event-change":"state", "event-replaced":"replaced", "stop":"stopped"})
    rows = data["series"]
    assert len(rows) == len(expected) and {r["name"]: r["verdict"] for r in rows} == expected
    titles = 0
    for row in rows:
        name, reads = row["name"], row["reads"]
        assert row["mode"] == ("event" if name.startswith("event-") else "window")
        assert row["reuseDenied"] and len(reads) == row["returned"]
        titles += len(reads)*(1 if name == "covered" else 2)
        last = 0
        for probe in reads:
            assert set(probe) == {"start", "end"}
            assert last <= probe["start"] <= probe["end"] <= row["elapsed"]
            last = probe["end"]
        if name == "stop":
            assert len(reads) == 1 and all(row[k] is None for k in ("status","reason","sequence","windowMs","authorized"))
            continue
        assert row["sequence"] == len(reads) >= 2 and row["authorized"] is False
        assert 0 < row["windowMs"] <= data["durationMs"] and row["windowMs"] <= row["elapsed"]+1
        assert row["status"] == ("no-event" if name == "event-still" else "observed")
        if name in ("event-change", "event-replaced"):
            assert len(reads) == 2 and row["reason"] == "event"
        else:
            assert row["reason"] == "limit"
    assert titles == office["captionReads"]
    return dict(cases=len(rows), candidates=sum(r["verdict"]=="candidate" for r in rows),
                samples=sum(r["returned"] for r in rows), duplicates=sum(r["verdict"]=="ambiguous" for r in rows),
                latestWindowMs=max(r["windowMs"] or 0 for r in rows), stopped=1, reused=0)


def check_pair(pair):
    assert pair["durationMs"] == 390
    assert pair["originalArchive"] == "ca947d6d9211e9e4e79066c170368a309f7711be20a85e7514f346eb9d99fe08"
    before, after = pair["before"], pair["after"]
    assert before["version"] == "0.3.0-preview.13" and after["version"] == "0.3.0-preview.14"
    assert before["pins"]["authoring/sense/structured.js"] == "c7e4906636743da56a4e7c15856057d8996db0dc4b82fdb22db59bfcf9c75d24"
    names = {"test/structured.test.js","authoring/sense/structured.js","experiments/sheet-labels/exercise.mjs",
             "experiments/sheet-labels/reader.mjs","experiments/sheet-labels/SheetDesk.cs"}
    assert set(before["pins"]) == set(after["pins"]) == names
    assert {k for k in names if before["pins"][k] != after["pins"][k]} == {"authoring/sense/structured.js"}
    assert all(sha256((ROOT / name).read_bytes()).hexdigest() == h for name, h in after["pins"].items())
    totals = []
    for trial in (before, after):
        counts = trial["tests"]
        assert counts["pass"] + counts["fail"] == counts["tests"] == 15
        assert counts["skipped"] == counts["todo"] == counts["cancelled"] == 0
        assert len(set(trial["failures"])) == counts["fail"] == (5 if trial is before else 0)
        observations = trial["controlledTimings"]
        assert observations["office"]["processExited"] and observations["office"]["unchanged"]
        report = observations["report"]
        assert len(report) == 16 and [p["action"] for p in report] == ["sample", "planLive"]*8
        for p in report[1::2]:
            assert p["reason"] == "ambiguous" and len(p["reads"]) == 1 and "end" in p["reads"][0]
        dropped = []
        for p in report[::2]:
            assert len(p["reads"]) >= 2
            assert all(r["end"] <= s["start"] for r,s in zip(p["reads"],p["reads"][1:]))
            last = p["reads"][-1]
            if p["reason"] == "tool-refused":
                assert last["aborted"] and last["failed"] and "end" not in last
                dropped.append(last["start"])
            else:
                assert p["reason"] == "ambiguous" and last["end"] <= p["elapsed"]
        totals.append(dict(tests=counts["pass"],windows=8,abortedStarts=dropped,normal=8-len(dropped)))
    return totals


if __name__ == "__main__":
    measured = check_windows(json.loads((DATA/"windows.json").read_bytes()))
    before, after = check_pair(json.loads((DATA/"comparison.json").read_bytes()))
    print(json.dumps(dict(measured=measured, before=before, after=after)))
