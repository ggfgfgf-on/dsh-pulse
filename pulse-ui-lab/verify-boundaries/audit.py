"""Recompute the 55th report using Python 3.10+ and the retained public records."""
from pathlib import Path
from copy import deepcopy
from collections import Counter
from hashlib import sha256
import argparse, json, math, zipfile
if not __debug__: raise SystemExit("Do not disable Python assertions")
root = Path(__file__).resolve().parent
def read(name): return json.loads((root/name).read_bytes())
def digest(name): return sha256((root/name).read_bytes()).hexdigest()
assert digest("cases.json") == "8b55068084efe16c794c2658a852667c4c93c5212114a7d24693e9e15e58c482"
cfg = read("cases.json")
pkg, kit = read("package-info.json"), read("verified.json")
pins = ["8715369de12d57bb92b34678bbe19a0dae6e16973401768a866cf1f4d1cd73aa", "c366cc5bd253032961468598c87881cdc1c20cc990639f2326fab52434d709dd"]
cases = {k:(label, result, code, stage) for k,label,result,code,stage in cfg["cases"]}
counts = dict(zip(cases, [3,3,3,3,9,3,9,4,7,2,1,2,2,3,2,0,3,3,3,3,1,2,2,1,2,2,2], strict=True))
jumps = dict(zip(cfg["seeds"], cfg["jumps"], strict=True))
assert len(cases)==27 and len(jumps)==4

def scan(data, now):
    assert data["edition"]==cfg["versions"][now] and data["sha256"]==pins[now]
    rows = data["rows"]
    assert [(x["seed"],x["id"]) for x in rows]==[(s,k) for s in jumps for k in cases]
    assert data["processes"]==1+len(jumps)
    seq=0
    for r in rows:
        k, seed = r["id"], r["seed"]
        label, result, code, stage = cases[k]
        total=counts[k]
        if not now:
            code=stage=None
            if k=="jumpAdopt": result,total="adopted",6
            if k=="jumpBase": result,total="baseline",9
        assert (r["result"],r["code"])==(result,code), (k,seed,"verdict")
        assert r["diag"]==({"code":code,"stage":stage} if stage else None), (k,seed,"diagnosis")
        assert r["orders"]==(["offer","adopted"][:(total-1)//3] if total else [])+[result]
        assert r["cleared"] is r["ledgerStable"] is r["redacted"] is True
        assert r["bootChanges"]==int(k=="reboot")
        assert math.isfinite(r["elapsed"]) and r["elapsed"]>=0
        if k=="deadline": assert r["elapsed"]>=2490
        assert r["requests"]==len(r["events"])==total
        # Offset bounds are stored to 0.001 ms; allow rounding on both endpoints.
        low,high=-math.inf,math.inf
        for index,e in enumerate(r["events"]):
            turn,step=index//3+1,index%3+1
            assert (e["turn"],e["step"],e["type"])==(turn,step,"receipt" if step==2 else "snapshot")
            boot=k=="reboot" and step==2
            if boot: seq=0
            seq+=7 if k=="skips" else 1
            assert e["boot"]==int(boot) and e["seq"]==seq-int(k=="replay" and step==2)
            assert e["attached"] is not (k=="dropped" and step==2)
            assert e["linked"] is not (k=="oldRead" and step==3)
            assert e["owner"]==(8 if k=="owner" and step==3 else 7)
            assert e["revision"]==seed+int(k!="refused")+2*int(k=="bounce" and step==3)
            jumped=(k=="jumpAdopt" and turn>=2 or k=="jumpBase" and turn>=3 or k=="clock" and step>=2)
            delta=jumps[seed] if jumped else int(k=="small" and turn>=2)
            assert e["delta"]==delta and 0<=e["rtt"]<=80
            assert all(math.isfinite(e[f]) for f in ("low","high","rtt"))
            a,b=e["low"]-delta,e["high"]-delta
            if k=="early":
                assert a-b>140
                continue
            assert -0.002<=b-a<=e["rtt"]+0.002
            if jumped: assert a+delta-high>2.002+r["elapsed"]*0.0001
            if k=="small" and turn>1: assert a+delta-high<2.002
            low,high=max(low,a),min(high,b)
            assert low<=high+0.002,(k,seed,"corrected intervals")
    return rows

def negative(data):
    changes=[(0,"result","refused"),(1,"seed",55012),(2,"ledgerStable",False),
             (3,"redacted",False),(4,"cleared",False),(5,"seq",0),(7,"delta",0),
             (8,"low",0),(11,"boot",0),(13,"linked",True),(14,"attached",True),
             (15,"requests",1),(16,"code","deadline"),(18,"owner",7),(19,"revision",55012),
             (21,"diag",None),(25,"diag",{"code":"cancelled"}),(26,"elapsed",2)]
    for n,key,value in changes:
        bad=deepcopy(data);r=bad["rows"][n]
        (r if key in r else r["events"][-1])[key]=value
        try: scan(bad,True)
        except AssertionError: continue
        raise ValueError(f"mutation escaped: {n} {key}")
    return len(changes)

def compare(old,cur):
    previous, current=scan(old,False),scan(cur,True)
    changed=[x["id"] for x,y in zip(previous,current) if x["result"]!=y["result"]]
    assert changed==["jumpAdopt","jumpBase"]*4
    codes=Counter(x["code"] for x in current if x["code"])
    assert set(codes)=={x[0] for x in cfg["reasons"]} and sum(codes.values())==80
    groups=[]
    for k,(title,_,_,_) in cases.items():
        a,b=([x for x in rows if x["id"]==k] for rows in (previous,current))
        groups.append(dict(id=k,title=title,n=len(b),before=a[0]["orders"],after=b[0]["orders"],
          requests=[a[0]["requests"],b[0]["requests"]],code=b[0]["code"],stage=(b[0]["diag"] or {}).get("stage"),
          elapsedMs=[round(min(x["elapsed"] for x in b),3),round(max(x["elapsed"] for x in b),3)]))
    return dict(versions=cfg["versions"],runs=[len(previous),len(current)],seeds=list(jumps),
      jumps=list(jumps.values()),processes=[old["processes"],cur["processes"]],
      interrupted=sum(codes.values()),normal=len(current)-sum(codes.values()),codes=dict(codes),
      diagnostics=sum(bool(x["diag"]) for x in current),verdictChanges=dict(Counter(changed)),
      requests=[sum(x["requests"] for x in rows) for rows in (previous,current)],
      mutationsRejected=negative(cur),groups=groups)

def audit():
    assert pkg["sha256"]==pins[1]==kit["sha256"] and pkg["source"]==210
    assert pkg["total"]==len(pkg["hashes"])==1100 and pkg["links"]==59
    assert kit["results"]==dict(tests=370, **{"pass":370}, fail=0, cancelled=0, skipped=0, todo=0)
    h=kit["host"]
    assert (h["mounted"],h["profile"],h["checks"],h["calls"],h["version"],kit["install"])==(True,False,16,20,cfg["versions"][1],False)
    result=compare(read("previous.json"),read("current.json"))
    result.update(package=dict(sha256=pins[1],bytes=pkg["bytes"],results=kit["results"],host=h),
        inputs={n:digest(n) for n in ("cases.json","previous.json","current.json","verified.json","package-info.json")})
    return result

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--record",action="store_true",help="write a new report (never replace an existing one)")
    parser.add_argument("--pair",nargs=2,metavar=("OLD","NEW"),help="also check two fresh runs, without comparing their timing to archived timings")
    args=parser.parse_args(); report=audit()
    if args.record:
        with (root/"b08-audit.json").open("x",encoding="utf-8",newline="\n") as f:
            json.dump(report,f,ensure_ascii=False,indent=1,allow_nan=False); f.write("\n")
    assert report==read("b08-audit.json")
    if args.pair: compare(*[json.loads(Path(p).read_bytes()) for p in args.pair])
    print({k:v for k,v in report.items() if k not in ("groups","inputs","package")})
