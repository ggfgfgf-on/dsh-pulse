"""Capture four independent trials. The earlier one-off smoke test is not a sample."""
import hashlib, json, os, subprocess, sys
from pathlib import Path

root = Path(__file__).resolve().parents[2]
files = ["authoring/flow.js", "authoring/handoff.js", "authoring/handoff-ledger.js",
         "authoring/sense/structured.js", "authoring/sense/predict-clock.js", "package-lock.json",
         *["experiments/flow/"+p for p in ("FlowOffice.cs", "office.py", "host.mjs", "cut.mjs",
                                        "grid.mjs", "queue.html", "run.mjs", "collect.py")]]

def pins():
    return {p:hashlib.sha256((root/p).read_bytes()).hexdigest() for p in files}

def capture():
    before = pins()
    series = []
    for order in (0, 1, 3, 5):
        run = subprocess.run(["node", "--no-warnings", "experiments/flow/run.mjs", "--isolated-office", str(order)],
                             check=True, cwd=root, encoding="utf-8", stdout=subprocess.PIPE, timeout=150)
        data = json.loads(run.stdout)
        if data["order"] != order or before != pins():
            raise RuntimeError("trial order or code changed")
        series.append(data)
        print(order, len(data["saves"]), data["recovery"]["complete"]["status"], data["runner"]["wallMs"], flush=True)
    return {"files":before,"runs":series}

if __name__ == "__main__":
    if os.name != "nt" or sys.argv[1:] not in (["--isolated-office"],["--isolated-office","--record"]):
        raise SystemExit("Use --isolated-office on Windows with Excel and Word closed. --record only creates a new file.")
    dest = root/"results/flow-dev/runs.json"
    record = "--record" in sys.argv
    if record and dest.exists(): raise FileExistsError(dest.name)
    result = capture()
    if record:
        dest.parent.mkdir(exist_ok=True,parents=True)
        with dest.open("x", encoding="utf-8", newline="\n") as f:
            json.dump(result, f, ensure_ascii=False, indent=1, allow_nan=False);f.write("\n")
