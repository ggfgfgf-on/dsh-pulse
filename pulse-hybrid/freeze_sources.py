"""Freeze prospectively. Keep upstream weights separate from mutable experimental code."""
import json,sys
from pathlib import Path
from stream import P, LOCK, sha, check_inputs
from build_scenes import build

INPUTS=("scenarios.jsonl","scenes.txt","dispatch.txt")
CORE=("plan.json","source-lock.json","TargetWindow.cs","online_run.py","build_scenes.py","stream.py",
      "filter_model.py","filter_original.py","vision.py","make_data.py","protocol.json","filter_data.py","freeze_sources.py","freeze_source_manifest.py","analyze_online.py","precheck_online.py")


def verify(folder):
    m=json.loads((folder/"lock.json").read_text(encoding="utf-8"))
    check_inputs()
    assert set(m["files"])==set(CORE) | set(LOCK["hashes"])
    assert set(m["inputs"])==set(INPUTS)
    for f,h in m["files"].items(): assert sha(f)==h, f
    for f,h in m["inputs"].items(): assert sha(folder/f)==h, f
    return m


if __name__=="__main__":
    pilot="--pilot" in sys.argv
    folder=Path(sys.argv[1])
    check_inputs()
    if not pilot:
        pilotFolder=Path(P["pilotFolder"]);passed=json.loads((pilotFolder/"precheck.json").read_text())
        assert passed["ok"] and passed["pilotLock"]==sha(pilotFolder/"lock.json");assert all(sha(f)==h for f,h in passed["code"].items())
    build(folder,pilot)
    meta=dict(pilot=pilot,files={f:sha(f) for f in sorted(set(CORE)|set(LOCK["hashes"]))},
              inputs={f:sha(folder/f) for f in INPUTS},primary=P["primary"])
    (folder/"lock.json").write_text(json.dumps(meta,indent=2),encoding="utf-8")
    verify(folder)
    print(folder,sha(folder/"lock.json"),"frozen before capture")