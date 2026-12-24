"""Offline checks for the first Pulse live sampler. No accelerators or third party packages required."""
import hashlib, json, math, sys, statistics
from pathlib import Path

if not __debug__:raise SystemExit("Assertions are required")
ROOT=Path(__file__).resolve().parents[2]
DATA=ROOT/"results/live-models-dev"
CAT=json.loads((ROOT/"authoring/runtime/catalog.json").read_bytes())
ROUTES=list(CAT["routes"])
assert len(ROUTES)==13 and len({v["area"] for v in CAT["routes"].values()})==10
def read(name):return json.loads((DATA/(name+".json")).read_bytes())
def pin(file):return hashlib.sha256(file.read_bytes()).hexdigest()
def q(values,p):return round(sorted(values)[math.ceil(p*len(values))-1],3)

def schedule(path):
    assert len(path)==13 and path[0]==0 and path[-1]==63
    assert all(type(n) is int for n in path) and all(2<=b-a<=8 for a,b in zip(path,path[1:]))

def paired(data):
    assert data["budget"]==13 and data["tickMs"]==16 and data["synthetic"] is True
    groups=data["rows"];assert list(groups)==["fixed",*ROUTES]
    scores=[]
    for name,rows in groups.items():
        assert [r["seed"] for r in rows]==list(range(59031,59079))
        lat=[];part=[0,0];seen=[0,0]
        for r,ref in zip(rows,groups["fixed"]):
            assert r["events"]==ref["events"] and r["hint"] is (r["seed"]<59055)
            assert 0<=r["weak"]<=12;schedule(r["path"])
            if name=="fixed":assert r["path"]==[round(t*63/12) for t in range(13)]
            assert all(0<=a<b<=63 and b-a in range(2,5) for a,b in r["events"])
            assert all(b<=c for (_,b),(c,_) in zip(r["events"],r["events"][1:]))
            observed=[next(((n-a)*16 for n in r["path"] if a<=n<b),None) for a,b in r["events"]]
            assert observed==r["latencies"];lat.extend(observed)
            k=int(not r["hint"]);part[k]+=sum(x is not None for x in observed);seen[k]+=len(observed)
        hits=[x for x in lat if x is not None]
        assert len(lat)==168
        scores.append(dict(route=name,hits=len(hits),events=len(lat),miss=len(lat)-len(hits),reads=len(rows)*13,
            hint=part[0],control=part[1],denominators=seen,delay=q(hits,.5),
            cost=round(statistics.mean(300 if x is None else x for x in lat),3),weak=sum(r["weak"] for r in rows)))
    return scores

def monitor(panel,dev):
    assert panel["device"]==dev and panel["fixture"]=="AdvisorCheck" and panel["seed"]==5903
    assert panel["spanMs"]==(5000 if dev=="cpu" else 7200)
    assert [v["route"] for v in panel["rows"]]==ROUTES
    entries=[]
    for row in panel["rows"]:
        name=row["route"];assert row["device"]==dev
        assert row["unloaded"] is True and row["foreign"]==0
        assert (row["pixels"]>0)==(CAT["routes"][name]["input"]=="rgb")
        assert row["frames"]>=row["applied"]>=2 and row["advice"]>=row["applied"]
        assert row["used"]+row["weak"]==len(row["costs"]) and all(math.isfinite(x) and x>=0 for x in row["costs"])
        assert 0<row["peakRss"]<=1536 and 0<=row["peakGpu"]<=256
        assert (row["peakGpu"]>0)==(dev=="cuda") and 0<row["startupMs"]<25000
        packets=row["decisions"];assert len(packets)==row["applied"]
        seq=[x["seq"] for x in packets];assert len(seq)==len(set(seq)) and seq==sorted(seq)
        assert all(type(x["model"]) is bool and 32<=x["interval"]<=160 for x in packets)
        assert row["intervals"]==[x["interval"] for x in packets]
        accepted=sum(x["model"] for x in packets);assert 2<=accepted==row["adopted"]<=row["used"]
        entries.append(dict(route=name,adopted=accepted,applied=row["applied"],frames=row["frames"],
            fallback=row["applied"]-accepted,changed=sum(x["model"] and x["interval"]!=80 for x in packets),
            startup=row["startupMs"],rss=row["peakRss"],vram=row["peakGpu"],p50=q(row["costs"],.5),p95=q(row["costs"],.95)))
    return entries

def parity(raw,device):
    assert raw["device"]==device and [r["route"] for r in raw["routes"]]==ROUTES
    paths=[]
    for r in raw["routes"]:
        spec=CAT["routes"][r["route"]];assert r["label"]==spec["area"]+"-"+spec["head"]
        schedule(r["full"]);schedule(r["blank"])
        assert r["prefix"]==next(i for i,tick in enumerate(r["blank"]) if tick>=32)
        assert len(r["ms"])==12 and all(math.isfinite(x) and x>0 for x in r["ms"])
        paths.append((r["full"],r["blank"]))
    return paths

def negative():
    probes=[("paired", "rows.fixed.0.path.1",12),("paired","rows.gru.1.seed",2),
      ("paired","rows.sync.5.latencies.0",-1),("paired","rows.gate.2.events.0.0",0),
      ("paired","rows.hybrid.0.hint",False),("paired","budget",14),
      ("parity-cpu","routes.2.prefix",99),("parity-cuda","routes.5.full.0",1),
      ("accepted-cpu","rows.0.decisions.0.interval",10),("accepted-cuda","rows.2.adopted",0),
      ("accepted-cpu","rows.3.unloaded",False),("accepted-cuda","rows.6.peakGpu",500),
      ("accepted-cpu","rows.7.peakRss",8000),("accepted-cuda","rows.0.device","cpu"),
      ("accepted-cpu","rows.0.pixels",10),("accepted-cpu","rows.12.pixels",0),
      ("accepted-cuda","rows.4.foreign",1),("accepted-cpu","rows.2.costs.0",-1)]
    for name,path,value in probes:
        data=read(name);p=data;keys=[int(k) if k.isdigit() else k for k in path.split(".")]
        for k in keys[:-1]:p=p[k]
        assert p[keys[-1]]!=value;p[keys[-1]]=value
        try:
            if name=="paired":paired(data)
            else:(parity if name.startswith("parity") else monitor)(data,name.split("-")[1])
        except AssertionError:continue
        raise RuntimeError("mutation survived: "+path)
    return len(probes)

def audit():
    assert pin(ROOT/"experiments/research/models.lock.json")==CAT["lock"]
    assert parity(read("parity-cpu"),"cpu")==parity(read("parity-cuda"),"cuda")
    result={"scores":paired(read("paired")),"devices":{},"mutations":negative()}
    for dev in ("cpu","cuda"):
        data=read("accepted-"+dev);records=monitor(data,dev)
        all_ms=[x for r in data["rows"] for x in r["costs"]]
        result["devices"][dev]=dict(rows=records,frames=sum(x["frames"] for x in records),
          adopted=sum(x["adopted"] for x in records),applied=sum(x["applied"] for x in records),
          changed=sum(x["changed"] for x in records),p50=q(all_ms,.5),p95=q(all_ms,.95),
          rss=max(x["rss"] for x in records),vram=max(x["vram"] for x in records),
          startupMedian=statistics.median(x["startup"] for x in records))
    result["inputs"]={s:pin(DATA/(s+".json")) for s in ("accepted-cpu","accepted-cuda","parity-cpu","parity-cuda","paired")}
    return result

if __name__=="__main__":
    report=audit();file=DATA/"audit.json"
    if sys.argv[1:]==["--record"]:
        with file.open("x",encoding="utf8",newline="\n") as f:json.dump(report,f,indent=1);f.write("\n")
    assert report==read("audit")
    print(json.dumps(report))
