"""Counterfactual sample selection; worker input excludes the application oracle."""
import json
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(root/"pulse-ui-lab"/"motion"))
from replay import MotionTracker, frames
from pacing import Pacer
from cadence import score


def historical(folder):
    stamp = json.loads((folder/"capture.json").read_text())["meta"]["freq"]
    selectors = json.loads((folder/"selection.json").read_text())
    clock = [json.loads(s) for s in (folder/"clock.jsonl").read_text().splitlines()]
    pixels = frames(folder/"pixels.gz",len(clock))
    rows = []
    for trial, selections in enumerate(selectors):
        clip = [next(pixels) for i in range(15)]
        sample = clock[15*trial:15*trial+15]
        if any(rev != c["revision"] for (rev,_),c in zip(clip,sample)):
            raise ValueError("capture mismatch")
        times = [c["end"]/stamp for c in sample]
        for policy in ("panel","medium","fast","adaptive"):
            outputs = []
            for i, now in enumerate(times):
                if str(i) in selections:
                    worker = MotionTracker(clip[i][1],selections[str(i)],now)
                    pacer = Pacer(policy)
                    due = now
                # Latest completed input at the poll time. Repeats of the same frame
                # are not forwarded to the matcher, as in the prior cadence study.
                if due > now and (i == 14 or due >= times[i+1]):
                    continue
                status,box = worker.observe(clip[i][1],now)
                if box is not None:
                    pacer.accept(now,box)
                outputs.append((i,status,box))
                due += pacer.period/1000
                while i < 14 and due < times[i+1]:
                    due += pacer.period/1000
            rows.append((policy,"motion",trial,outputs))
    return rows


if __name__ == "__main__":
    folder = root/"pulse-ui-lab"/"motion"/"motion01"
    result = {k:v["motion"] for k,v in score(folder,historical(folder)).items()}
    previous = json.loads((folder/"cadence.json").read_text())["by_period_ms"]
    for k in ("panel","medium"):
        if result[k] != previous[str(Pacer.PERIODS[k])]["motion"]:
            raise ValueError("fixed control could not reproduce archived sampling")
    path = Path(__file__).with_name("historical.json")
    if path.exists():
        if result != json.loads(path.read_text()):
            raise ValueError("historical result changed")
    else:
        with path.open("x") as f:
            json.dump(result,f,indent=2)
    for name, metrics in result.items():
        print(name, {field:sum(v[field] for v in metrics.values()) for field in next(iter(metrics.values()))})
