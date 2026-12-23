"""Score paired online traces only after the live window has terminated."""
import argparse, gzip, json
from collections import Counter
from pathlib import Path
import numpy as np

P = json.loads(Path("plan.json").read_text(encoding="utf-8"))
ARMS = P["arms"]
NETS = ARMS[:4]
LOSS = ("blackout", "dropout")


def read_trials(folder):
    with (folder/"scenarios.jsonl").open(encoding="utf-8") as labels, gzip.open(folder/"camera.jsonl.gz", "rt", encoding="ascii") as images:
        for i, (label, record) in enumerate(zip(labels, images, strict=True)):
            meta, trial = json.loads(label), json.loads(record)
            assert i == meta["trial"] == trial["trial"]
            assert meta["arm"] == trial["arm"] and meta["modelSeed"] == trial["modelSeed"]
            yield meta, trial


def percent(n, d):
    return 100. * int(n) / int(d) if d else None


def quant(values):
    x = [v for v in values if v is not None]
    if not x: return dict(n=0, p50=None, p95=None, mean=None)
    p50, p95 = np.percentile(x, [50, 95])
    return dict(n=len(x), p50=float(p50), p95=float(p95), mean=float(np.mean(x)))


def hidden(meta, tick):
    return meta["maskOnset"] <= tick < meta["maskOnset"] + meta["maskDuration"]


def score_trial(meta, trial):
    frames, samples = trial["paints"], trial["samples"]
    mask_end = meta["maskOnset"] + meta["maskDuration"]
    lost = meta["condition"] in LOSS
    def usable(t): return t < 64 and not (lost and hidden(meta, t))
    first_new = next((a for a, b in meta["events"] if a >= mask_end), None) if lost else None
    rows = []
    for a, b in meta["events"]:
        onset, end = frames[a], frames[b]
        free = [k for k in range(a,b) if usable(k)]
        first = frames[free[0]] if free else None
        seen = [o for o in samples if o["tick"] in free and o["raw"] != "-"]
        matched = [o for o in seen if o["lamp"] and o["ack"] is not None and
                   onset <= o["cap"] <= o["ack"]["handler"] < end]
        hit = matched[0] if matched else None
        lag = hit["ack"]["handler"] - onset if hit else None
        row = dict(trial=meta["trial"], arm=trial["arm"], group=meta["group"], condition=meta["condition"],
                   maskMs=meta["maskDuration"]*16, style=meta["style"], mode=meta["mode"],
                   start=a, stop=b, onset=onset, finish=end, firstVisible=first, possible=bool(free),
                   sampled=bool(seen), postRelease=(a==first_new), hit=bool(hit), latency=lag,
                   cost=lag if hit else P["missCostMs"], shot=hit["shot"] if hit else None)
        if hit:
            ack = hit["ack"]
            row.update(wait=hit["cap"]-onset, capture=hit["done"]-hit["cap"],
                       transfer=hit["arrival"]-hit["done"], decode=hit["decoded"]-hit["arrival"],
                       compute=hit["computed"]-hit["decoded"], scheduling=hit["decision"]-hit["computed"],
                       dispatch=ack["handler"]-hit["decision"], afterCamera=ack["handler"]-hit["cap"],
                       visibleLag=ack["handler"]-first, repaint=ack["paint"]-onset, returned=ack["returned"]-onset)
            assert abs(sum(row[k] for k in STAGES)-lag) < 1e-5 and 0 <= lag < end-onset
        rows.append(row)
    linked = {e["shot"] for e in rows if e["hit"]}
    bad = Counter()
    for o in samples:
        if o["ack"] is None or o["shot"] in linked: continue
        evt = next((e for e in rows if e["start"] <= o["tick"] < e["stop"]),None)
        key = "false" if not evt else "late" if o["ack"]["handler"] >= evt["finish"] else "duplicate"
        bad[key] += 1
    return rows, bad


STAGES = ("wait", "capture", "transfer", "decode", "compute", "scheduling", "dispatch")


def metrics(rows):
    hit = [e for e in rows if e["hit"]]
    n, h = len(rows), len(hit)
    p, s = sum(e["possible"] for e in rows), sum(e["sampled"] for e in rows)
    assert 0 <= h <= s <= p <= n
    deadlines = {str(t):sum(e["latency"]<=t for e in hit) for t in (16,32,50,65,100)}
    return dict(events=n, hits=h, misses=n-h, missPct=percent(n-h,n), possible=p, hidden=n-p,
                possibleMisses=p-h, possibleMissPct=percent(p-h,p), observed=s, observedMisses=s-h,
                costMs=sum(e["cost"] for e in rows)/n if n else None, by=deadlines,
                by50Pct=percent(deadlines["50"],n), latency=quant(e["latency"] for e in hit),
                visibleLatency=quant(e["visibleLag"] for e in hit))


def recovery(meta, trial):
    if meta["condition"] not in LOSS or trial["arm"] not in NETS: return None
    release = meta["maskOnset"] + meta["maskDuration"]
    zero = trial["paints"][release]
    during, after = [], []
    for o in trial["samples"]:
        t = o["tick"]
        if t >= 64: continue
        err = abs((o["prediction"]["phase"] - meta["phase"][t] + .5) % 1 - .5)
        if hidden(meta,t): during.append(err)
        if t >= release:
            after.append((o["computed"]-zero, o["raw"]!="-" and err<=.125, t))
    good = [x for x in after if x[1]]
    triples = [(x[0],z[0]) for x,y,z in zip(after,after[1:],after[2:])
               if x[1] and y[1] and z[1] and x[2]<y[2]<z[2]]
    return dict(trial=meta["trial"],group=meta["group"],arm=trial["arm"],condition=meta["condition"],
                maskMs=meta["maskDuration"]*16, during=during, postSamples=len(after),
                first=good[0][0] if good else None, stableStart=triples[0][0] if triples else None,
                stableConfirm=triples[0][1] if triples else None, horizon=trial["paints"][64]-zero)


def recover_stats(rs):
    first=[x["first"] for x in rs]; stable=[x["stableConfirm"] for x in rs]
    errors=[e for x in rs for e in x["during"]]
    eligible=[x for x in rs if x["horizon"]>=192]
    return dict(n=len(rs), sampledDuring=sum(bool(x["during"]) for x in rs), duringError=quant(errors),
                first=quant(first),stableStart=quant(x["stableStart"] for x in rs),stableConfirm=quant(stable),
                complete192=len(eligible),first192=sum(x["first"] is not None and x["first"]<=192 for x in eligible),
                confirm192=sum(x["stableConfirm"] is not None and x["stableConfirm"]<=192 for x in eligible),
                threePossible=sum(x["postSamples"]>=3 for x in rs))


def paired(samples, groups):
    draw=np.random.default_rng(P["bootstrapSeed"]).integers(0,groups,size=(P["bootstrap"],groups))
    ref=samples["hybrid"]; result={}
    for name,other in samples.items():
        if name=="hybrid": continue
        ident=lambda x:(x["group"],x["condition"],x["start"],x["stop"])
        assert list(map(ident,ref))==list(map(ident,other))
        ids=np.array([x["group"] for x in ref]); counts=np.bincount(ids, minlength=groups)
        def interval(field):
            delta=np.array([field(a)-field(b) for a,b in zip(ref,other)])
            sums=np.bincount(ids, weights=delta, minlength=groups)
            boot=sums[draw].sum(1)/counts[draw].sum(1)
            return dict(diff=float(delta.mean()),ci=np.percentile(boot,[2.5,97.5]).tolist())
        result[name]=dict(cost=interval(lambda e:e["cost"]),missPP=interval(lambda e:100*int(not e["hit"])),
                          by50PP=interval(lambda e:100*int(e["hit"] and e["latency"]<=50)))
    return result


def analyze(folder):
    events = {a:[] for a in ARMS}; restores=[]
    samples = {a:[] for a in ARMS}; bad = {a:Counter() for a in ARMS}
    trials=0; receipts=0; groups=set()
    for meta,trial in read_trials(folder):
        trials+=1; groups.add(meta["group"]); arm=trial["arm"]
        rows,errors = score_trial(meta,trial)
        events[arm].extend(rows); bad[arm].update(errors)
        rec=recovery(meta,trial)
        if rec: restores.append(rec)
        for s in trial["samples"]:
            receipts += int(s["ack"] is not None)
            samples[arm].append(dict(valid=s["raw"]!="-", lag=s["tick"]-s["target"],
                capture=s["done"]-s["cap"], transfer=s["arrival"]-s["done"], decode=s["decoded"]-s["arrival"],
                compute=s["computed"]-s["decoded"], scheduling=s["decision"]-s["computed"]))
    assert groups==set(range(len(groups))) and trials==len(groups)*len(ARMS)*4
    summary={}; rec_summary={}
    for arm in ARMS:
        rows=events[arm]; hit=[e for e in rows if e["hit"]]; ss=samples[arm]
        info=metrics(rows)
        info.update(invalid=sum(bad[arm].values()),invalidTypes=dict(bad[arm]),samples=len(ss),
            lateCaptures=sum(s["lag"]>0 for s in ss), missing=sum(not s["valid"] for s in ss),
            sampleTime={k:quant(s[k] for s in ss if s["valid"]) for k in ("capture","transfer","decode","compute","scheduling")},
            stages={k:quant(e[k] for e in hit) for k in (*STAGES,"afterCamera","repaint","returned")},
            conditions={c:metrics([e for e in rows if e["condition"]==c]) for c in P["conditions"]},
            firstNew={c:metrics([e for e in rows if e["condition"]==c and e["postRelease"]]) for c in LOSS})
        for k in ("style","mode","maskMs"):
            info[k]={str(v):metrics([e for e in rows if e[k]==v]) for v in sorted({e[k] for e in rows})}
        summary[arm]=info
        if arm in NETS:
            rec_summary[arm]={}
            for cond in LOSS:
                rr=[x for x in restores if x["arm"]==arm and x["condition"]==cond]
                rec_summary[arm][cond]={"all":recover_stats(rr)}
                for ms in P["blackoutMs"]:
                    rec_summary[arm][cond][str(ms)]=recover_stats([x for x in rr if x["maskMs"]==ms])
    assert receipts==sum(r["hits"]+r["invalid"] for r in summary.values())
    comparisons=paired(events,len(groups))
    h,g=summary["hybrid"],summary["gru"]
    gate=(comparisons["gru"]["cost"]["ci"][1]<0 and h["misses"]<=g["misses"] and h["invalid"]<=g["invalid"])
    return dict(trials=trials,groups=len(groups),receipts=receipts,observations=sum(map(len,samples.values())),
                arms=summary,comparisons=comparisons,passPrimary=gate,recovery=rec_summary,events=events,trajectories=restores)


if __name__=="__main__":
    parser=argparse.ArgumentParser(); parser.add_argument("folder",type=Path)
    folder=parser.parse_args().folder
    result=analyze(folder)
    (folder/"result.json").write_text(json.dumps(result,allow_nan=False,indent=2),encoding="utf-8")
    print(result["groups"],result["trials"],result["observations"],result["receipts"])
    print("hybrid - gru",result["comparisons"]["gru"],"pass",result["passPrimary"])
