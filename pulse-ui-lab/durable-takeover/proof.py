"""Independent verdicts for the process groups, refusal cases, lookup mismatches and side studies."""
import sys,json,copy,collections,gzip,math,statistics,numpy as np
from pathlib import Path
root=Path(__file__).resolve().parent;sys.path.insert(0,str(root))
from audit import raw,read,save,sha,validate,audit,plan,pct
from timing import aggregate
def harmful_changes(data):
    rejected=[]
    def attack(case,description,alter):
        r=copy.deepcopy(next(x for x in data if x["kind"]==case));alter(r)
        try:validate(r)
        except (AssertionError,ValueError,KeyError,StopIteration,IndexError,TypeError):rejected.append(description);return
        raise AssertionError(description)
    def alter_proof(r,field):
        record=r["files"]["receipts"][0];t=json.loads(record["payload"]);t[field]="mismatch";record["payload"]=json.dumps(t)
    for field in ("job","key","instance","revision","step","attempt","state","before","after"):attack("after","receipt_"+field,lambda r:alter_proof(r,field))
    attack("after","false_ledger",lambda v:v["files"]["intents"][0].update(verified=0))
    attack("retry","retry_budget",lambda v:v["files"]["intents"][0].update(attempt=3))
    attack("second","not_all_down",lambda v:v["processes"][0]["exits"].pop())
    attack("third","graceful_exit",lambda v:v["processes"][0]["exits"][0].update(code=0,signal=None))
    attack("again","old_session",lambda v:v["processes"][1].update(session=v["processes"][0]["session"]))
    attack("again","missing_cycle",lambda v:v["processes"].pop())
    attack("inflight","credit_uncommitted",lambda v:v["files"]["journal"].append(v["files"]["journal"][0]))
    attack("branch","skip_effect",lambda v:v["files"]["operations"][1].update(state="applied"))
    attack("collision","both_won",lambda v:next(t for t in v["trace"] if t["event"]=="race").update(winners=2))
    attack("late","old_owner",lambda v:v["files"]["source"][0].update(fence=1))
    attack("late","lost_fence",lambda v:v.update(trace=[x for x in v["trace"] if x["event"]!="stale_blocked"]))
    attack("intent","false_done",lambda v:v.update(result="done"))
    attack("stop","ignore_stop",lambda v:v["files"]["task"][0].update(signal="run"))
    attack("after","other_inventory",lambda v:v["files"]["catalog"][1].update(qty=0))
    attack("after","wrong_final",lambda v:v["files"]["catalog"][2].update(finished=0))
    return rejected

def compare(windows,rng):
    pairs=collections.defaultdict(dict)
    for r in windows:pairs[r["index"],r["seed"]][r["arm"]]=r
    assert len(pairs)*2==len(windows);groups=[[p[k] for p in pairs.values()] for k in ("even","earlier")]
    out={a:aggregate(rows) for a,rows in zip(("even","earlier"),groups)}
    for metric in ("first","due","boot"):
        diffs=[]
        for a,b in zip(*groups,strict=True):
            assert a["arm"]=="even" and b["arm"]=="earlier" and a["events"]==b["events"]
            if metric=="due" and (not a["events"] or len(a["due"])!=a["events"] or len(b["due"])!=b["events"]):continue
            def get(x):return x["first"][2] if metric=="first" else x["boot"] if metric=="boot" else statistics.mean(x["due"])
            diffs.append(get(b)-get(a))
        d=np.asarray(diffs);means=d[rng.integers(0,len(d),(5000,len(d)))].mean(1)
        out[metric]=dict(n=len(d),faster=int((d<0).sum()),mean=round(float(d.mean()),5),ci=np.percentile(means,[2.5,97.5]).round(5).tolist())
    return out

def sound():
    cfg=read("sound-plan");each=[];errors=[];seen=set()
    for i in range(2):
        batch=read("audio-"+str(i));assert batch["index"]==i and len(batch["results"])==224
        assert all(sha((root/k).read_bytes())==h for k,h in batch["sources"].items())
        assert {(r["variant"],r["rate"],r["word"],r["volume"]) for r in batch["results"]}=={(k,a,b,c) for k in cfg["conditions"] for a in cfg["waves"][i]["rates"] for b in [*cfg["words"],None] for c in cfg["volumes"]}
        for r in batch["results"]:
            assert r["expected"]==(r["word"] in ("停止","暂停"));seen.add(r["hash"])
            if r["expected"]!=r["outputs"]["block"]["stop"]:errors.append([i,r["variant"],r["rate"],r["word"],r["volume"],r["outputs"]["block"]["heard"]])
        each.append(batch["summary"])
    totals={k:{route:{f:sum(q[k][route][f] for q in each) for f in each[0][k][route]} for route in cfg["paths"]} for k in [*cfg["conditions"],"all"]}
    return dict(batches=each,totals=totals,miss=errors,uniqueMixes=len(seen))

def run():
    for tag in ("pilot","formal"):audit(tag)
    data=raw("formal");summary=read("formal-audit");rows=summary["details"];tests=read("races")
    assert all(sha(("\n".join(v)+"\n").encode())==read("pilot-lock")[k] for k,v in read("pilot-version").items())
    sessions=[p["session"] for r in data for p in r["processes"]];assert len(sessions)==len(set(sessions))
    count=collections.Counter(v["event"] for r in data for v in r["trace"]);assert count["all_down"]==count["expired_permission"]==116
    assert all(p["signal"]=="SIGKILL" for r in data for h in r["processes"][:-1] for p in h["exits"])
    assert len(tests["rows"])==12 and tests["test"]["opened"]==tests["test"]["called"]==0
    assert all(t["stillAlive"] and t["won"]==1 and t["refusals"]==["fenced"]*3 and t["posted"]==(1 if t["mode"]=="stopped" else 2) for t in tests["rows"])
    layouts=read("layout");assert layouts["seen"]==len(data) and layouts["ambiguousFour"] and layouts["intermediate"][3:] == [1,0]
    for w,r in zip(layouts["rows"],rows,strict=True):assert (w["seed"],w["kind"],w["value"])==(r["seed"],r["kind"],None if r["kind"]=="changed" else r["final"])
    assert all(t[2]==(t[1] in ("onePage","manyPages")) for t in layouts["extra"])
    assert all(sha((root/k).read_bytes())==h for k,h in read("pair-lock").items())
    rng=np.random.default_rng(45404);clock={};trials=[]
    for name in ("main","repeat"):
        batch=read(name+"-results");meta=read(name+"-capture");assert len(batch)==len(meta)==24
        for w,m in zip(batch,meta,strict=True):
            assert sha((root/m["file"]).read_bytes())==m["hash"] and w["group"]==name
            assert (w["seed"],w["index"],w["arm"])==(m["seed"],m["index"],m["arm"])
        trials+=batch;clock[name]=compare(batch,rng)
    clock["both"]=compare(trials,rng)
    result=dict(summary=summary["summary"],eventCounts=dict(count),totalSessions=len(sessions),terminated=count["all_down"]*3,
        starts=dict(collections.Counter(t["handoff"] for t in rows)),negative=harmful_changes(data),unrelated=5*len(data),
        ages=pct([v["boot"] for row in data for v in row["processes"][1:]]),clock=clock,speech=sound())
    save("evidence",result);print(result["summary"],len(result["negative"]),result["speech"]["totals"]["all"])
    print({k:{metric:r[metric] for metric in ("first","due","boot")} for k,r in clock.items()})
if __name__=="__main__":run()
