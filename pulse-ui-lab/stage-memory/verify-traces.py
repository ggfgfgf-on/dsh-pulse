"""Independent cross-check of replays with the previously frozen original measurements."""
import json,gzip,hashlib,sys,collections
from pathlib import Path
base=Path(__file__).resolve().parent
def load(n):return json.loads((base/(n+".json")).read_bytes())
def replay_stages(events,spec,age_limit):
    # Independent parser: discard the incomplete prefix on every forbidden transition.
    n=len(spec["samples"]);history=[];hidden_at=None;used=False;active=False;prev=0;fired=[];routes=[];last=None
    for e in events:
        t=e["stamp"];s=e["stage"];state=e["state"];gap=e["skip"]!=prev;prev=e["skip"]
        assert last is None or t>last;last=t
        bad=gap or e["quality"]!="ok" or e["received"]-min(t,e["acquired"])>=age_limit or e.get("rejectedBy") or not s and state!="absent"
        timed=bool(history and t-history[0][1]>spec["withinMs"])
        if bad or timed:
            history=[];active=not bad and state=="absent";used=False;hidden_at=None;continue
        first_ok=spec.get("firstFrames",1)==1 or (history and history[-1][1]-history[0][1]>=4)
        if not s:
            if first_ok and history and history[-1][0]<=n and (not used or hidden_at is not None) and t-history[-1][1]<=spec["hideMs"]:
                hidden_at=history[-1][1];used=True;continue
            history=[];active=True;used=False;hidden_at=None;continue
        if not active:continue
        expected=history[-1][0] if history else 0
        if hidden_at is not None and (t-hidden_at>spec["hideMs"] or s!=expected):
            history=[];hidden_at=None;active=False;continue
        hidden_at=None
        if expected==1 and s!=1 and not first_ok:history=[];active=False;continue
        if s<=n:
            if s not in (expected,expected+1):history=[];active=False;continue
            history.append((s,t));continue
        if expected==n:history.append((s,t));continue
        if expected==s:
            if t-history[-1][1]<4:continue
            fired.append(e["ordinal"]);routes.append("primary" if s==n+1 else "alternative")
        history=[];active=False
    return fired,routes

data=load("full-timing");scores=load("results");scores["check"]=load("check-results");scores["final"]=load("final-results");scores["strong"]=load("strong-results");n=0;clips=0;marks=0;counts=collections.Counter()
assert len(data["windows"])==66
for trace in data["windows"]:
    group=trace["group"];raw=next(t for t in load(group+"-capture") if all(t[x]==trace[x] for x in ("size","method","variant","seed")))
    entry=next(t for t in scores[group] if all(t[x]==trace[x] for x in ("size","method","variant","seed")))
    b=(base/raw["file"]).read_bytes();assert hashlib.sha256(b).hexdigest()==raw["hash"];r=json.loads(gzip.decompress(b))["run"]
    events=r["events"][:r["final"]["frames"]];times={t["token"]:t for t in r["truth"]["truth"]};samples={t["acquired"]:t for t in r["samples"]};paint={t["serial"]:t for t in r["truth"]["paints"]}
    spec=r["rule"]["pattern"].get("stages");assert len(trace["cases"])==(5 if r["method"]=="memory" else 4 if spec else 1)
    assert len(trace["clips"])==24 and sum(c["actual"] for c in trace["cases"])==1
    for case in trace["cases"]:
        if spec:
            ids,paths=replay_stages(events,{**spec,**case["settings"]},120);assert ids==case["ordinals"],(raw["file"],case["settings"],ids,case["ordinals"])
        if case["actual"]:assert case["ordinals"]==[q["ordinal"] for q in r["notices"]]
        hits=[];noise=[];unknown=[]
        for i in case["ordinals"]:
            px=samples[events[i-1]["acquired"]];d=paint.get(px["serial"]) if px["valid"] else None
            if not d or not d["mark"] or not d["display"]:unknown.append(i);continue
            t=times[d["mark"]];(hits if t["mode"]==1 and t["terminal"]==d["display"] else noise).append(d["mark"])
        assert [hits,noise,unknown]==[case[k] for k in ("hits","noise","unknown")];n+=1
    for c in trace["clips"]:
        t=times[c["token"]];truth=next(x for x in entry["details"]+entry["negative"] if x["token"]==c["token"])
        expected=[e["ordinal"] for e in events if t["start"]-t["partialMs"]-18<=e["stamp"]-r["origin"]<t["end"]+8]
        assert [row["n"] for row in c["rows"]]==expected and t["mode"]==c["mode"]
        if not expected:assert not truth.get("fired") and not truth.get("notified")
        for row in c["rows"]:
            e=events[row["n"]-1];assert e["state"]==row["state"] and e.get("stage")==row["stage"]
            assert abs(e["stamp"]-r["origin"]-t["start"]-row["ms"])<.00051
        if truth.get("confirmed"):assert any(x["n"]==truth["ordinal"] and x["fire"] for x in c["rows"]);marks+=1
        counts[group]+=len(c["rows"]);clips+=1
assert clips==1584;print(n,"replays",clips,"clips",marks,"confirmed",counts)
