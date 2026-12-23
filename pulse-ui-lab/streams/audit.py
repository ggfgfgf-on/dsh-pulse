"""Offline result check, including a memory-cleared ablation on identical grids."""
import json
import subprocess
import sys
from collections import Counter
from pathlib import Path

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from assess import observations,sha,load,require,grade


def audit(folder):
    live=load(folder/"summary.json")
    require(live["manifest"]==sha(folder/"manifest.json") and live["source"]==sha(base/"assess.py"),"stale evidence")
    scores=Counter()
    with subprocess.Popen(["node",str(base/"replay.mjs")],stdin=subprocess.PIPE,stdout=subprocess.PIPE,
                          text=True,encoding="utf8",cwd=base) as child:
        try:
            for a,t,grids,_ in observations(folder):
                scores["trials"]+=1;scores["delivered"]+=len(grids)
                measured=grade(a,t,grids)
                print(json.dumps(grids,separators=(",",":")),file=child.stdin,flush=True)
                replay=json.loads(child.stdout.readline())
                host=t["host"];kind=a["kind"];out=host.get("result",{})
                if kind=="stop":
                    require(not out and "cancel" in host["error"].lower(),"stop failed")
                    scores["cancelled"]+=1
                elif kind=="gap":
                    require(out.get("value") is None,"expired evidence published")
                    scores["gap"]+=1
                elif out.get("reason") in ("skill","limit"):
                    require(out["processed"]==replay["steps"],"step count mismatch")
                    last=replay["last"]
                    if out["reason"]=="skill":
                        require(last["status"]=="pause" and out["value"] is None,"pause mismatch")
                        scores["skillPaused"]+=1
                    else:
                        require(last["value"]==out["value"],"position or history changed")
                        scores["matches"]+=1
                else:scores["other"]+=1
                if kind in ("still","return","left","right"):
                    scores["tasks"]+=1
                    scores["liveCorrect"]+=measured["passed"]
                    for method in ("last","reset"):
                        value=(replay[method] or {}).get("value") or {}
                        scores[method+"Correct"]+=int(value.get("kind")==kind and len(grids)==11)
        finally:
            child.stdin.close()
            try:code=child.wait(timeout=4)
            except subprocess.TimeoutExpired:child.kill();child.wait();raise
            require(code==0,"replayer failed")
    require(scores["delivered"]==live["all"]["delivered"],"bad group count")
    return dict(source=sha(Path(__file__)),script=sha(base/"replay.mjs"),summary=sha(folder/"summary.json"),counts=scores)


if __name__=="__main__":
    folder=Path(sys.argv[1]);report=audit(folder)
    dest=folder/"audit.json"
    if dest.exists():require(load(dest)==report,"changed replay")
    else:
        with dest.open("x") as f:json.dump(report,f,indent=2)
    print(json.dumps(report["counts"]))
