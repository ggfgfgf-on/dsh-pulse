"""Post-hoc sampling sensitivity. The capture already exists; do not drive the desktop."""
import hashlib
import json
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from replay import Fixed, MotionTracker, frames


def sample(times, selections, period):
    """Poll the most recent completed frame, skip repeated samples; reselection resets phase."""
    chosen = set()
    due = None
    for i, now in enumerate(times):
        if str(i) in selections:
            chosen.add(i)
            due = now + period
        if not period:
            chosen.add(i)
        elif i+1 < len(times):
            while due < times[i+1]:
                # A user selection invalidates an older scheduled check.
                chosen.add(i)
                due += period
        elif due <= now:
            chosen.add(i)
    return sorted(chosen)


def run(folder):
    paths = ["capture.json", "app.jsonl", "clock.jsonl", "selection.json", "pixels.gz"]
    capture = json.loads((folder / paths[0]).read_text())
    for file in paths[1:]:
        if hashlib.sha256((folder / file).read_bytes()).hexdigest() != capture["files"][file]:
            raise ValueError("changed input: " + file)
    freq = capture["meta"]["freq"]
    clock = [json.loads(line) for line in (folder / "clock.jsonl").read_text().splitlines()]
    selections = json.loads((folder / "selection.json").read_text())
    pixels = frames(folder / "pixels.gz", len(clock))
    results = []
    for t, selected in enumerate(selections):
        clip = [next(pixels) for _ in range(15)]
        ts = clock[15*t:15*t+15]
        if any(p[0] != s["revision"] for p, s in zip(clip, ts)):
            raise ValueError("frame and clock mismatch")
        times = [s["end"]/freq for s in ts]
        for ms in (0, 48, 80, 145):
            steps = sample(times, selected, ms/1000)
            for name, cls in (("fixed", Fixed), ("motion", MotionTracker)):
                track = []
                for i in steps:
                    image = clip[i][1]
                    if str(i) in selected:
                        worker = cls(image, selected[str(i)], times[i])
                    status, box = worker.observe(image, times[i])
                    track.append((i, status, box))
                results.append((ms, name, t, track))
    return results


def score(folder, results):
    app = [json.loads(line) for line in (folder / "app.jsonl").read_text().splitlines()]
    master = [json.loads(line) for line in (folder / "tracks.jsonl").read_text().splitlines()]
    report = {}
    for ms, name, t, samples in results:
        kind = app[15*t]["kind"]
        stats = report.setdefault(str(ms), {}).setdefault(name, {}).setdefault(kind,
            dict(trials=0, all_sampled_correct=0, checked=0, missed=0, unsafe=0, skipped_risk=0))
        ok = True
        saw_risk = False
        for i, status, box in samples:
            truth = app[15*t+i]
            if not ms:
                expected = master[15*t+i][name]
                if expected["status"] != status or expected["box"] != (list(box) if box else None):
                    raise ValueError("dense replay mismatch")
            stats["checked"] += 1
            saw_risk |= truth["cross"] or truth["covered"] or truth["impostor"]
            hold = (kind == "cross" and i >= 4) or (kind == "impostor" and i >= 5) or (kind == "cover" and 5 <= i < 11)
            if hold and box:
                stats["unsafe"] += 1
                ok = False
            if not hold:
                if box is None:
                    stats["missed"] += 1
                    ok = False
                else:
                    x, y, w, h = box
                    if (math.hypot(x+w/2-truth["x"], y+h/2-truth["y"]) > 3 or
                            max(abs(w-truth["side"]), abs(h-truth["side"])) > 4):
                        stats["unsafe"] += 1
                        ok = False
        if kind not in ("flow", "zoom") and not saw_risk:
            stats["skipped_risk"] += 1
            ok = False
        stats["trials"] += 1
        stats["all_sampled_correct"] += int(ok)
    return report


if __name__ == "__main__":
    root = Path(sys.argv[1])
    data = score(root, run(root))
    result = {"script": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(), "by_period_ms": data}
    out = root / "cadence.json"
    if out.exists():
        if json.loads(out.read_text()) != result:
            raise ValueError("cadence report changed")
    else:
        with out.open("x") as f:
            json.dump(result, f, indent=2)
    for ms, runs in data.items():
        for name, groups in runs.items():
            print(ms, name, {k: v["all_sampled_correct"] for k,v in groups.items()},
                  "unsafe", sum(g["unsafe"] for g in groups.values()))
