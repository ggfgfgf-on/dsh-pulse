"""Export the first recorded false release and the alternate decision, not a benchmark input."""
import json
import sys
from pathlib import Path

import cv2

root=Path(__file__).resolve().parent
sys.path.insert(0,str(root))
from challenge import pattern
from phase_guard import PhaseGuard
from split_search import SplitSearch
from score import require,load


if __name__=="__main__":
    trial=next(t for t in load(root/"challenge.json")["rows"] if t["split"]=="unsafe")
    a,b,box,duplicate=pattern(trial["case"],trial["index"])
    records={}
    for key,model in [("before",SplitSearch),("after",PhaseGuard)]:
        t=model(a,box,1.)
        first=t.observe(a,1.)
        second=t.observe(b,1.03)
        records[key]=dict(first=first[0],confirmation=second[0],marker=second[1])
    require(records["before"]["marker"] and records["after"]["confirmation"]=="ambiguous","changed example")
    for name,pixels in [("seed",a),("twin",b)]:
        require(cv2.imwrite(str(root/f"grid-{name}.png"),pixels),"cannot export")
    print(json.dumps(dict(trial=trial,box=box,duplicate=duplicate,records=records)))
