"""Frozen picture vs. identical stationary target with unrelated background updates."""
import hashlib
import json
import sys
from pathlib import Path

sys.path.insert(0,str(Path(__file__).resolve().parent))
from controls import inputs, reviewer, POLICIES


def trial(seed,policy,animate):
    frame,_,selection=inputs(seed,"still")
    tick=1000
    controller=reviewer(policy,selection,lambda:tick,1000,timers=False)
    gate=controller.gate
    rows=[]
    # Twenty requests, 32 ms apart; captures complete at 6 and 12 ms in simulated time.
    # Advance the ideal marker timer explicitly rather than sleeping or consulting wall time.
    def advance(value):
        nonlocal tick
        if policy=="lease" and gate.until is not None and gate.until<=value:
            tick=gate.until
            gate.check(gate.version)
        tick=value
    for i in range(20):
        advance(1000+i*32)
        scene=frame.copy()
        if animate:
            scene[-2:,0:2]=(i+1,50,134)
        def read():
            advance(tick+6)
            return scene,tick
        result=controller.observe(gate.begin(),read)
        rows.append(result["reason"])
    return {"seed":seed,"policy":policy,"animate":animate,"matches":rows.count("match"),
            "expired":rows.count("old-evidence"),"last":rows[-1]}


if __name__=="__main__":
    source=Path(__file__).resolve()
    data={"source":hashlib.sha256(source.read_bytes()).hexdigest(),"rows":[]}
    for p in POLICIES:
        for animate in [False,True]:
            rows=[trial(seed,p,animate) for seed in range(8601,8631)]
            data["rows"].extend(rows)
            print(p,animate,sum(r["matches"] for r in rows),sum(r["expired"] for r in rows))
    out=source.with_suffix(".json")
    if out.exists():
        if data!=json.loads(out.read_text()):
            raise ValueError("still controls changed")
    else:
        with out.open("x") as f:
            json.dump(data,f,indent=2)
