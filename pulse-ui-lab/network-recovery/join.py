"""Join incomplete client replies to the independent gateway and service records by request ID."""
import sys,collections
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from audit import raw,read,save,validate
rows=raw("formal");failures=[];counts=collections.Counter()
for row in rows:
    scored=validate(row);wire=row["wire"];trace=row["trace"];service=row["serviceTrace"]
    byid=collections.defaultdict(list)
    for reply in service:byid[reply["request"]].append(reply)
    for e in trace:
        if e["type"]!="send":continue
        counts[e["status"]]+=1
        if e["status"] not in ("closed","truncated","timeout"):continue
        key=e["request"];k=e["step"];proxy=[v for v in wire if v["request"]==key];attempts=[v for v in service if v["step"]==k and v["op"]=="deliver"]
        assert len(byid[key])<=1 and len(attempts)<=1 and len([q for q in trace if q["type"]=="send" and q["step"]==k])==1
        initial=proxy[0].get("reply","held" if proxy[0]["mode"]=="hold" else "absent")
        status=byid[key][0]["status"] if byid[key] else "absent"
        if status=="accepted":assert any(v["type"]=="settle" and v["step"]==k for v in trace)
        applied=status in ("accepted","applied");assert applied==(row["files"]["control"][0]["water"]>=k)
        assert len(proxy)==1+int(initial=="held");assert proxy[-1].get("reply","absent")==status
        failures.append(dict(seed=row["seed"],kind=row["kind"],step=k,client=e["status"],initial=initial,outcome=status,applied=applied))
for q in read("probe")["calls"]:assert q["simulation"] and not q["write"] and not q["canResend"]
assert len(failures)==48;view=dict(attempts=dict(counts),first=dict(collections.Counter(r["initial"] for r in failures)),final=dict(collections.Counter(r["outcome"] for r in failures)),committed=sum(r["applied"] for r in failures),details=failures)
save("lost",view);print({k:v for k,v in view.items() if k!="details"})
