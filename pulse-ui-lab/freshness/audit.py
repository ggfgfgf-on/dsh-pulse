"""Independent replay of capture integrity, global matches, local vetoes and retries."""
import gzip
import hashlib
import json
import sys
from pathlib import Path

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scheduling"))
from live import image, revision, MotionTracker
from freshness import unchanged


def check(condition, message):
    if not condition:
        raise ValueError(message)


def replay(folder):
    info = json.loads((folder/"manifest.json").read_text())
    for entries,base in [(info["sources"],Path(__file__).resolve().parent),(info["files"],folder)]:
        for name,digest in entries.items():
            with (base/name).open("rb") as f:
                check(hashlib.file_digest(f,"sha256").hexdigest()==digest,"digest mismatch: "+name)
    freq = info["meta"]["freq"]
    trials = reads = matches = checks = retries = 0
    with gzip.open(folder/"raw.gz","rb") as raw, (folder/"trace.jsonl").open(encoding="utf8") as logs:
        for line in logs:
            row = json.loads(line)
            check(trials==row["trial"],"incomplete trial order")
            trials += 1
            policy = row["policy"]
            estimator = MotionTracker
            if policy == "distinct":
                check("../../dsh-pulse/visual/distinct.py" in info["sources"], "missing estimator digest")
                from distinct import DistinctMotion
                estimator, policy = DistinctMotion, "refresh"
            last = worker = None
            terminated = False
            for j,s in enumerate(row["samples"]):
                label = f"{trials-1}:{j}"
                check(not terminated,"resume after loss "+label)
                pics = []
                for camera in s["captures"]:
                    data = raw.read(352*208*4)
                    check(len(data)==352*208*4 and revision(data)==camera["revision"],"frame "+label)
                    reads += 1
                    pics.append(image(data))
                ending = s["reason"] in ("expired","cancelled")
                check(ending or (pics and s["attempts"]),"missing work "+label)
                if not ending and worker is None:
                    worker = estimator(pics[0],row["selection"],s["captures"][0]["end"]/freq)
                early = (last is not None and policy=="refresh" and pics and
                         not unchanged(last[0],pics[0],last[1]))
                clear = bool(early)
                marker = None
                for i,a in enumerate(s["attempts"]):
                    check(i==0 or (i==1 and policy=="refresh" and s["attempts"][0].get("stable") is False),
                          "unbounded retry "+label)
                    if i:
                        retries += 1
                    stamp = s["captures"][i]["end"]/freq
                    if worker is None:
                        worker = estimator(pics[i],row["selection"],stamp)
                    status,box = worker.observe(pics[i],stamp)
                    matches += 1
                    check(status==a["status"] and (list(box) if box else None)==a["box"],"raw output "+label)
                    if box is None:
                        check(len(pics)==i+1 and len(s["attempts"])==i+1,"continued on loss "+label)
                        if not ending:
                            check(s["reason"]==status,"loss reason "+label)
                        break
                    if policy=="direct":
                        check(len(pics)==1 and "stable" not in a,"extra check "+label)
                        marker = box
                        break
                    if ending and len(pics)==i+1:
                        break
                    check(i+1<len(pics),"missing recheck "+label)
                    stable = unchanged(pics[i],pics[i+1],box)
                    check(stable==a["stable"],"veto "+label)
                    checks += 1
                    if stable:
                        check(len(pics)==i+2 and len(s["attempts"])==i+1,"retry on confirmed result "+label)
                        marker = box
                        break
                    clear |= last is not None
                    if policy=="refresh" and i==0 and not ending:
                        check(len(s["attempts"])==2,"lost retry "+label)
                    elif not ending:
                        check(s["reason"]=="changed","missing veto "+label)
                if ending:
                    marker = None
                else:
                    check(len(s["clears"])==int(clear),"invalid logical withdrawal "+label)
                    if clear:
                        lower = s["captures"][0 if early else 1]["ready"]
                        upper = s["attempts"][int(not early and len(s["attempts"])==2)]["done"]
                        if not early and len(s["attempts"])==1:
                            upper = s["published"]
                        check(lower<=s["clears"][0]<=upper,"out-of-order clear "+label)
                check((list(marker) if marker else None)==s["marker"],"published output "+label)
                last = (pics[-1],marker) if marker else None
                terminated = s["reason"] not in ("changed","match")
        check(not raw.read(1),"extra image data")
    check(trials==info["meta"]["trials"],"incomplete trials")
    return dict(trials=trials,grabs=reads,matches=matches,checks=checks,retries=retries)


if __name__=="__main__":
    print(json.dumps(replay(Path(sys.argv[1]))))
