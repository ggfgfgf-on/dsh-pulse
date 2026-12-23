"""Independent aggregation, negative controls, and matched timing comparisons."""
import sys,collections,copy,math,numpy as np
from pathlib import Path
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from common import load,save,loadraw,identity,digest,quant,seal,source,cfg,apps
from audit import validate,audit
from timing import aggregate,pct
def record(r,step=1):return next(x for x in r["trace"] if x["stage"]=="accepted" and x["step"]==step)
def negative(rows):
    failures=[]
    def expect(name,kind,change):
        case=copy.deepcopy(next(t for t in rows if t["case"]==kind));change(case)
        try:validate(case)
        except (AssertionError,ValueError,StopIteration,KeyError,IndexError,TypeError):failures.append(name);return
        raise AssertionError(name)
    for f in ("instance","operation","step","epoch","attempt","source","file","value","state","token"):
        expect("receipt_"+f,"normal",lambda row:row["proof"][0].update({f:"incorrect"}))
    expect("bystander","normal",lambda r:r["after"]["excel"][1].__setitem__(4,"mismatch"))
    expect("late_epoch","stopAccepted",lambda r:record(r).update(g=2))
    expect("duplicate","replay",lambda r:r["published"].append(r["published"][0]))
    expect("false_done","wrongReceipt",lambda r:r.update(status="completed"))
    expect("bad_order","crashPublished",lambda r:r["trace"].reverse())
    expect("missing_step","normal",lambda r:r["trace"].remove(record(r,2)))
    expect("wrongTarget","changeQueue",lambda r:r["published"][0].update(key=r["firstKey"]))
    expect("wrong_branch","branch",lambda r:r["published"][1].update(step=2))
    expect("wrong_stage","staleAfter",lambda r:r.update(trace=[t for t in r["trace"] if t["stage"]!="old_effect"]))
    return failures

def applications():
    audit("formal");rows=loadraw("formal");tests=negative(rows);app=load("formal-audit");cases=app["cases"];stops=[];files={};alerts=[];counts=collections.Counter()
    assert len({q["token"] for r in rows for q in r["requests"]})==sum(len(r["requests"]) for r in rows)
    for row in rows:
        tr=row["trace"];stages=[e["stage"] for e in tr];counts.update(stages)
        for s in (e for e in tr if e["stage"] in ("stop","version")):
            late=[e for e in tr if e["at"]>s["at"] and e["op"]==s["op"]]
            assert not any(e["stage"] in ("accepted","queued") for e in late)
            def extra(phase):return next((round(e["at"]-s["at"],4) for e in late if e["stage"]==phase),None)
            stops.append(dict(case=row["case"],seed=row["seed"],publish=extra("published"),receipt=extra("receipt"),settle=extra("settled")))
        if row["case"] in ("delayed","expired"):
            a=next(t for t in tr if t["stage"]=="timeout");p=next(t for t in tr if t["stage"]=="published")
            alerts.append(dict(case=row["case"],seed=row["seed"],after=round(p["at"]-a["at"],5)))
        assert len({(e["step"],e["epoch"]) for e in row["published"]})==len(row["published"])
        for v in row["published"]:
            assert v["stamp"]==identity([v["digest"],row["published"][1]["digest"]]) if v["step"]==3 and len(row["published"])==3 else bool(v["digest"])
    for i,k in enumerate(apps):
        samples=[e for r in rows for e in r["trace"] if e["stage"]=="staged" and int(e["step"]==2)==i]
        published=sum(x["app"]==k for r in rows for x in r["published"]);files[k]=dict(staged=len(samples),published=published,unchanged=published*34,save=quant([x["save"] for x in samples]),total=quant([x["total"] for x in samples]))
    projection=load("projection");assert projection["calls"]==counts["queued"] and projection["opened"]==0 and projection["blocked"]==6
    assert sum(x["late"] for x in projection["results"])==sum(s["publish"]!=None for s in stops)==18
    assert counts["settled"]+counts["no_match"]==counts["published"]==228 and counts["accepted"]==234 and counts["receipt"]==222
    layout=load("layout");assert len(layout["rows"])==len(rows)==144 and len(layout["extra"])==96 and layout["invalid"]==72
    for r,answer in zip(rows,layout["rows"],strict=True):
        assert [r["case"],r["seed"]]==answer[:2]
        if answer[2]=="111":assert r["status"]=="completed"
    inside=load("inside");assert len(inside)==24
    for r in inside:
        data,key=source(r["seed"],r["case"]);assert data==r["before"];focus=r["app"];grid=data[focus];head=grid[0];entries=r["trace"]
        names=[e["stage"] for e in entries];assert names.index("inside_app")<min(names.index(k) for k in ("stop","external","crash") if k in names)<names.index("staged")
        row=next(v for v in grid[1:] if v[head.index("Key" if "Key" in head else "Record")]==key)
        if r["published"]:
            row[head.index("Note" if "Note" in head else "Comment")]=f"OK-{r['seed']}-1-1"
            field=head.index("Receipt" if "Receipt" in head else "Stamp");marker=next(v[field] for v in r["after"][focus][1:] if v[field].startswith("P43-"));row[field]=marker
        elif r["case"]=="changed_source":row[head.index("Instance" if "Instance" in head else "Version")]="new-instance"
        assert data==r["after"] and r["status"]==dict(stop_after_accept="old_effect",changed_source="conflict",worker_exit="verified",stop_before_publish="stopped")[r["case"]]
    late=[t["publish"] for t in stops if t["publish"] is not None];old=[t["receipt"] for t in stops if t["receipt"] is not None]
    result=dict(counts=dict(counts),apps=files,stops=stops,ages=quant(late),delayed=alerts,waitAfterTimeout=quant([x["after"] for x in alerts]),
        receipts=quant(old),changes=tests,inside=dict(collections.Counter(t["status"] for t in inside)),unaffected=sum(t["unchanged"] for t in files.values()))
    save("integrity",result);print("post_stop",len(late),quant(late),"after_timeout",len(alerts),result["waitAfterTimeout"],files)

def schedules():
    current=load("pair-lock");assert seal(current)==current
    for label in ("pair","timing"):
        legacy=load(label+"-version");locks=load(label+"-lock");assert locks.keys()==legacy.keys()
        for k,v in legacy.items():assert digest(("\n".join(v)+"\n").encode())==locks[k],k
    old=load("timing-lock");assert [k for k in old if k!="timing.mjs" and old[k]!=current.get(k)]==["../../dsh-pulse/authoring/receipt-preview.js"]
    groups={};raws=[];parity=load("parity");assert parity["frames"]==sum(v["frames"] for v in parity["details"])
    for group in ("main","repeat"):
        records=load(group+"-results");meta=load(group+"-capture");assert len(meta)==len(records)==36
        seen=set()
        for row,m in zip(records,meta,strict=True):
            assert digest((base/m["file"]).read_bytes())==m["hash"];assert row["index"]==m["index"] and row["seed"]==m["seed"] and row["arm"]==m["arm"]
            k=(m["index"],m["size"],m["arm"]);assert k not in seen;seen.add(k)
            assert row["inputs"]<=48 and row["accepted"]==row["draws"] and row["verdict"]["tp"]+row["verdict"]["miss"]==row["events"]
        groups[group]=records;raws+=records
    groups["both"]=raws;out={};rng=np.random.default_rng(44405)
    for group,r in groups.items():
        parts={k:sorted([t for t in r if t["arm"]==k],key=lambda u:(u["index"],u["seed"])) for k in ("even","ready")}
        pairs=list(zip(parts["even"],parts["ready"],strict=True));assert all((a["index"],a["seed"])==(b["index"],b["seed"]) for a,b in pairs)
        stats={k:aggregate(rows) for k,rows in parts.items()};stats["deltas"]={}
        for i,field in ((2,"first"),(4,"inclusive"),(-1,"alert")):
            d=np.array([b["first"][i]-a["first"][i] if i>=0 else np.mean(b["due"])-np.mean(a["due"]) for a,b in pairs if i>=0 or a["events"]>0 and len(a["due"])==len(b["due"])==a["events"]])
            dist=d[rng.integers(0,len(d),(5000,len(d)))].mean(1);stats["deltas"][field]=dict(n=len(d),faster=int((d<0).sum()),mean=round(float(d.mean()),5),ci=np.percentile(dist,[2.5,97.5]).round(5).tolist())
        out[group]=stats
    save("summary",out);print(out["both"])

if __name__=="__main__":
    applications()
    if len(sys.argv)==1:schedules()
