"""Judge a signal at publication, not at planned acquisition. Never use the requested tick as a label."""
import sys,json,gzip,hashlib,collections
from pathlib import Path
import numpy as np
base=Path(__file__).resolve().parent;cfg=json.loads((base/"plan.json").read_bytes());plan=dict(cfg["live"],periodMs=80,credit=3,lengthMs=cfg["live"]["ms"])
plan.update(groups=10,arms=["discover","recovery"],styles=["move"])
def sha(p):return hashlib.sha256((base/p).read_bytes()).hexdigest()
def rnd(v):return round(float(v),6)
def pct(x,p):return rnd(np.percentile(x,p)) if len(x) else None

def single(trial):
    truth=trial["truth"];assert truth["seed"]==trial["seed"]
    cues=truth["cues"];marks=truth["marks"];starts={};ends={}
    for code,t,i in marks:
        assert 1<=i<=len(cues) and code in (0,1)
        table=starts if code==1 else ends;assert int(i) not in table;table[int(i)]=t
    log=trial["ledger"];assert all(row["seq"]==i+1 for i,row in enumerate(log))
    assert all(a["t"]<b["t"] for a,b in zip(log,log[1:]))
    assert all(32<=t<=160 for t in trial["accepted"])
    selected=[r for r in log if 0<=r["t"]<plan["lengthMs"]]
    assert all(r["t"]<=r["ready"]<=r["received"]+2 and r["received"]<=r["end"] for r in selected)
    # Native credit uses integer milliseconds and the actual acquisition starts just after debit.
    over=max(0,len(selected)-(plan["credit"]+int(plan["lengthMs"]//plan["periodMs"])))
    span=[(starts.get(i),ends.get(i),truth["targets"][i-1]) for i in range(1,len(cues)+1)]
    for a,b,c in span:assert a is None or b is None or a<b
    return dict(span=span,targets=truth["targets"],selected=selected,over=over,reads=len(selected),frames=len(log),accepted=len(trial["accepted"]),
                missing=sum(a is None or b is None for a,b,c in span))

def evaluate(info,cap):
    items=info["selected"][:cap];span=info["span"];delays=np.full(len(span),300.);invalid=0;late=0;bounds=0
    for f in items:
        at,ready,end=f["t"],f["ready"],f["end"]
        assert len(f["grid"])==16 and np.all(np.isfinite(f["grid"]))
        # Decode all illuminated cells independently, then match to a reference cue.
        lit=[j for j,v in enumerate(f["grid"]) if v>.426]
        green=any(c in lit for a,b,c in span)
        if not green:continue
        # Exclude a capture spanning onset. Never move its timestamp forward to count a hit.
        related=[(i,a,b) for i,(a,b,c) in enumerate(span) if c in lit and a is not None and b is not None and at>=a and at<b]
        if not related:
            if any(a is not None and at<a<=ready and c in lit for a,b,c in span):bounds+=1
            else:invalid+=1
            continue
        assert len(related)==1;i,a,b=related[0]
        if end>=b or end>=plan["lengthMs"]:late+=1;continue
        delays[i]=min(delays[i],end-a)
    return dict(events=len(span),ok=int((delays<300).sum()),timely=int((delays<=50).sum()),cost=float(delays.sum()),
      invalid=invalid,late=late,boundary=bounds,reads=len(items),delays=delays.tolist())

def aggregate(runs):
    out={k:sum(r[k] for r in runs) for k in ("events","ok","timely","invalid","late","boundary","reads")}
    d=np.concatenate([r["delays"] for r in runs]);seen=d[d<300]
    return dict(**out,by50=rnd(out["timely"]/len(d)),miss=len(d)-len(seen),cost=rnd(d.mean()),
                p50=pct(seen,50),p95=pct(seen,95),readsPerSecond=rnd(out["reads"]/len(runs)*1000/plan["lengthMs"]))

def compare(a,b):
    n=len(a);rng=np.random.default_rng(cfg["seed"])
    take=rng.integers(n,size=(cfg["draws"],n))
    count=np.array([x["events"] for x in a]);d=count[take].sum(1);assert all(x["events"]==y["events"] for x,y in zip(a,b))
    def diff(k,scale):
        z=np.array([x[k]-y[k] for x,y in zip(a,b)])*scale
        return dict(delta=rnd(z.sum()/count.sum()),ci95=np.percentile(z[take].sum(1)/d,[2.5,97.5]).round(6).tolist())
    p=np.concatenate([x["delays"] for x in a]);q=np.concatenate([x["delays"] for x in b])
    return dict(timelyPP=diff("timely",100),cost=diff("cost",1),okPP=diff("ok",100),
                gain=int(((p<=50)&(q>50)).sum()),loss=int(((p>50)&(q<=50)).sum()))

def run(split):
    name=split+"-transfer.json.gz";data=json.loads(gzip.decompress((base/name).read_bytes()))
    assert split==data["split"]
    if split!="pilot":
        assert data["seal"]==sha("transfer-lock.json")
        for key,v in json.loads((base/"transfer-lock.json").read_bytes()).items():assert sha(key)==v,key
    groups=collections.defaultdict(dict);stimuli={}
    for trial in data["trials"]:
        assert trial["truth"]["style"]==trial["seed"]%4
        g=trial["seed"];arm=trial["arm"];assert arm not in groups[g]
        assert stimuli.setdefault(g,trial["truth"]["cues"])==trial["truth"]["cues"]
        groups[g][arm]=single(trial)
    assert len(groups)==(4 if split=="pilot" else plan["groups"])
    assert all(sorted(row)==sorted(plan["arms"]) for row in groups.values())
    byArm={arm:[g[arm] for g in groups.values()] for arm in plan["arms"]}
    out=dict(split=split,source=sha(name),seal=data["seal"],n=len(groups),evidence={})
    out["conditions"]={};out["returns"]=[]
    for styleNo,kind in enumerate(plan["styles"]):
        use=list(groups.values())
        sub={k:aggregate([evaluate(g[k],None) for g in use]) for k in plan["arms"]}
        frames=[r for g in use for r in g["discover"]["selected"]]
        out["conditions"][kind]=dict(arms=sub,tracked=sum(s.get("route")=="periodic" for s in frames),
            decisions=len(frames),drops=sum(s.get("reason")=="lost" for s in frames))
    for seed,entries in sorted(groups.items()):
        for route,one in entries.items():
            seq=one["selected"];target=one["targets"][0]
            moved=next(((a,c) for a,b,c in one["span"] if c!=target and a is not None),None)
            correct=wrong=post=0;first=None;after=None;latched=False;three=0
            for row in seq:
                t=row["t"];three+=int(row.get("confirm")==3)
                if row.get("route")!="periodic":continue
                new=moved and t>=moved[0];expected=(moved[1] if new else target)+1
                if row["cell"]!=expected:wrong+=1;continue
                correct+=1
                if new:
                    post+=1
                    if after is None:after=rnd(t-moved[0])
                else:
                    latched=True
                    if first is None:first=rnd(t)
            out["returns"].append(dict(seed=seed,kind="move",arm=route,first=first,afterMove=after,
                correct=correct,wrong=wrong,post=post,hadInitial=latched,strict=three,reads=len(seq)))
    for arm,rows in byArm.items():
        frames=[r for entry in rows for r in entry["selected"]]
        gaps=[abs(r["t"]-prev["t"]-r["requested"]) for entry in rows for prev,r in zip(entry["selected"],entry["selected"][1:])]
        costs=[r["end"]-r["t"] for r in frames];states=collections.Counter(r.get("reason","standard") for r in frames)
        out["evidence"][arm]={**{k:sum(g[k] for g in rows) for k in ("frames","accepted","over","missing")},
             "states":states,"endMs":[pct(costs,50),pct(costs,95)],"pacingErrorMs":[pct(gaps,50),pct(gaps,95)]}
    for style in ("native","equalPrefix"):
        values={arm:[evaluate(g[arm],min(x["reads"] for x in g.values()) if style=="equalPrefix" else None) for g in groups.values()] for arm in plan["arms"]}
        stats={arm:aggregate(rows) for arm,rows in values.items()}
        pairs={"recovery":compare(values["recovery"],values["discover"])}
        out[style]=dict(arms=stats,comparisons=pairs)
        if style=="equalPrefix":assert len({r["reads"] for r in stats.values()})==1
    if split!="pilot":
        report={}
        for route in plan["arms"]:
            records=[r for r in out["returns"] if r["arm"]==route];entered=[r for r in records if r["hadInitial"]]
            times=[v["afterMove"] for v in entered if v["afterMove"] is not None]
            report[route]=dict(initial=len(entered),rebound=len(times),median=pct(times,50),wrong=sum(r["wrong"] for r in records))
        out["transfer"]=report;diff=out["native"]["comparisons"]["recovery"]
        arms=out["native"]["arms"]
        out["gate"]=report["recovery"]["wrong"]<report["discover"]["wrong"] and diff["timelyPP"]["ci95"][0]>-3 and arms["recovery"]["invalid"]<=arms["discover"]["invalid"] and out["evidence"]["recovery"]["over"]==0
        path=base/(split+"-handoff.json")
        if path.exists():assert json.loads(path.read_bytes())==out
        else:
            with path.open("x") as f:json.dump(out,f,allow_nan=False,indent=2)
    print(split,{k:[v["reads"],v["events"],v["timely"],v["invalid"],v["cost"]] for k,v in out["native"]["arms"].items()},out["transfer"],out["gate"],flush=True)
    assert sum(v["over"] for v in out["evidence"].values())==0
for split in sys.argv[1:]:run(split)
