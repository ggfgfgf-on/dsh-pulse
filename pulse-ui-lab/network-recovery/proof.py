"""Cross-check the transport, process checkpoints, wall-clock supplement and side measures."""
import json,sys,collections,copy,statistics,numpy as np
from pathlib import Path
root=Path(__file__).resolve().parent;sys.path.insert(0,str(root))
from audit import audit,raw,read,save,validate,sha,plan,pct
from timing import aggregate
def broken(rows):
    tests=[]
    def reject(k,bad,alter):
        r=copy.deepcopy(next(q for q in rows if q["kind"]==k));alter(r)
        try:validate(r)
        except (AssertionError,ValueError,KeyError,TypeError,IndexError,StopIteration):tests.append(bad);return
        raise AssertionError(bad)
    def evt(r,k):return next(t for t in r["trace"] if t["type"]==k)
    def item(r,k):return r["files"][k][0]
    def corrupt(r,field):
        t=item(r,"ledger");a=json.loads(t["body"]);a[field]="other";t["body"]=json.dumps(a)
    for field in ["before","after","key","attempt","step","instance","job","revision"]:reject("commitLost","detail_"+field,lambda r:corrupt(r,field))
    reject("partialReply","false_ack",lambda r:next(t for t in r["trace"] if t.get("status")=="truncated").update(status="applied"))
    reject("claimLost","changed_holder",lambda r:item(r,"task").update(owner="past"))
    reject("double","two_winners",lambda r:evt(r,"race").update(won=2))
    reject("claimGap","missing_activation",lambda r:r["trace"].remove(evt(r,"activated")))
    reject("claimBefore","reuse_grant",lambda r:r["trace"].remove(evt(r,"revoked")))
    reject("incomplete","invented_receipt",lambda r:r["serviceTrace"].append(r["serviceTrace"][0]))
    reject("readLost","missing_server_read",lambda r:r["serviceTrace"].pop())
    reject("stale","bad_cache",lambda r:next(t for t in r["trace"] if t.get("reason")=="stale_reply").update(matched=True,version=5000))
    reject("onlyStale","stale_progress",lambda r:next(t for t in r["trace"] if t.get("reason")=="stale_reply").update(prefix=1))
    reject("pendingStop","stop_missing",lambda r:item(r,"task").update(signal="run"))
    reject("stopOffline","no_late_settle",lambda r:r["trace"].remove(evt(r,"independent_settlement")))
    reject("changed","retarget_lost",lambda r:item(r,"task").update(signal="run"))
    reject("branch","extra_effect",lambda r:r["files"]["business"].append(item(r,"business")))
    reject("outbox","unconfirmed_draft",lambda r:r["trace"].remove(evt(r,"draft_restored")))
    reject("newFirst","accepted_old",lambda r:next(t for t in r["wire"] if t["mode"]=="late").update(reply="applied"))
    reject("oldFirst","wrong_item",lambda r:item(r,"business").update(item=2))
    reject("ttlExact","retained_details",lambda r:item(r,"ledger").update(body="{}"))
    reject("ttlLater","retained_marker",lambda r:evt(r,"expiry").update(markers=0))
    reject("ttlGone","false_done",lambda r:r.update(status="done"))
    reject("purgeRetry","step_watermark",lambda r:item(r,"control").update(water=0))
    reject("many","missed_exit",lambda r:r["trace"].remove(evt(r,"exit")))
    reject("plain","other_row",lambda r:item(r,"items").update(available=0))
    reject("refused","third_attempt",lambda r:item(r,"intents").update(attempt=3))
    reject("lastLost","incorrect_final",lambda r:r["files"]["items"][3].update(batch=1))
    return tests

def compare(windows,rng):
    pairs=collections.defaultdict(dict)
    for r in windows:pairs[r["index"],r["seed"]][r["arm"]]=r
    assert len(pairs)*2==len(windows);groups=[[p[k] for p in pairs.values()] for k in ("even","minimal")]
    out={a:aggregate(rows) for a,rows in zip(("even","minimal"),groups)}
    for metric in ("first","due","boot"):
        diffs=[]
        for a,b in zip(*groups,strict=True):
            assert a["arm"]=="even" and b["arm"]=="minimal" and a["events"]==b["events"]
            if metric=="due" and (not a["events"] or len(a["due"])!=a["events"] or len(b["due"])!=b["events"]):continue
            def get(x):return x["first"][2] if metric=="first" else x["boot"] if metric=="boot" else statistics.mean(x["due"])
            diffs.append(get(b)-get(a))
        d=np.asarray(diffs);means=d[rng.integers(0,len(d),(5000,len(d)))].mean(1)
        out[metric]=dict(n=len(d),faster=int((d<0).sum()),mean=round(float(d.mean()),5),ci=np.percentile(means,[2.5,97.5]).round(5).tolist())
    return out

def acoustic(names,cfg):
    sets=[];allRows=[];issues=[]
    for i,name in enumerate(names):
        batch=read(name);assert batch["index"]==i and all(sha((root/k).read_bytes())==h for k,h in batch["sources"].items())
        rows=batch["results"];allRows+=rows
        expected={(v,a,b,c) for v in cfg["conditions"] for a in cfg["waves"][i]["rates"] for b in [*cfg["words"],None] for c in cfg["volumes"]}
        assert len(rows)==len(expected) and {(v["variant"],v["rate"],v["word"],v["volume"]) for v in rows}==expected
        for r in rows:
            assert r["expected"]==(r["word"] in ("停止","暂停"))
            for j,key in enumerate(cfg["paths"]):
                t=r["outputs"][key];assert t["window"]==cfg["thresholds"]["frames"][j]/16 and t["ms"]>0
                assert t["stop"]==(t["usable"] and t["heard"] in ("停","停止","暂停"))
                if t["stop"]!=r["expected"]:issues.append([i,key,r["variant"],r["rate"],r["word"],r["volume"],t["heard"]])
        sets.append(batch["summary"])
    out={};seen=set(r["hash"] for r in allRows)
    for kind in [*cfg["conditions"],"all"]:
        chosen=[r for r in allRows if r["variant"]==kind or kind=="all"];out[kind]={}
        for key in cfg["paths"]:
            s=out[kind][key]={f:sum(q[kind][key][f] for q in sets) for f in ("tp","miss","fp","tn","echo","labels")}
            assert s["tp"]==sum(r["outputs"][key]["stop"] and r["expected"] for r in chosen)
            assert s["fp"]==sum(r["outputs"][key]["stop"] and not r["expected"] for r in chosen)
            assert s["tp"]+s["miss"]+s["fp"]+s["tn"]==len(chosen);s["compute"]=pct([r["outputs"][key]["ms"] for r in chosen])
    return dict(batches=sets,totals=out,inputs=len(allRows),unique=len(seen),errors=issues)

def business():
    for tag in ("pilot","formal"):audit(tag)
    rows=raw("formal");report=read("formal-audit");full=report["details"]
    assert all(sha(("\n".join(v)+"\n").encode())==read("pilot-lock")[k] for k,v in read("pilot-version").items())
    sessions=[q["session"] for r in rows for q in r["sessions"]];assert len(sessions)==len(set(sessions))
    deny=broken(rows);wire=collections.Counter(x["mode"] for r in rows for x in r["wire"]);types=collections.Counter(v["type"] for r in rows for v in r["trace"])
    operations=collections.Counter(x["status"] for r in rows for x in r["serviceTrace"]);queries=collections.Counter(v["reason"] for r in rows for v in r["trace"] if v["type"]=="query")
    assert types["revoked"]==types["exit"] and operations["applied"]+types["settle"]+types["independent_settlement"]==report["total"]["writes"]
    assert operations["applied"]+operations["accepted"]+operations["skipped"]+operations["denied"]+wire["drop"]-4+wire["half"]+operations["fenced"]==types["send"]
    live=read("handover");assert len(live)==len({(x["seed"],x["mode"]) for x in live})==12
    for t in live:
        lost=t["mode"]=="drop";assert t["local"]==1 and t["server"]==2-int(lost) and t["confirmed"]==(not lost)
        assert t["oldAnswer"]==("applied" if lost else "fenced") and t["writes"]==int(lost)
        assert t["ack"]==("won" if t["mode"]=="success" else "unconfirmed")
    wall=read("wall");assert len(wall)==len(set(r["seed"] for r in wall))==6
    for r in wall:
        assert r["hard"]==r["writes"]==1 and [s["status"] for s in r["phases"]]==["duplicate","marker","past_step"]
        a,b,c=r["phases"];assert 0<=a["ms"]<1200<=b["ms"]<2800<=c["ms"] and [a["entries"],b["entries"],c["entries"]]==[1,0,0]
    layout=read("layout");assert layout["active"]["table"]==layout["sequential"]["table"] and not layout["incomplete"]["ok"]
    for v,r in zip(layout["rows"],full,strict=True):assert (v["seed"],v["kind"],v["value"])==(r["seed"],r["kind"],None if r["kind"]=="replaced" else r["final"])
    assert all(q[2]==(q[1] in ("onePage","manyPages")) for q in layout["extra"])
    return dict(total=report["total"],negative=deny,wire=dict(wire),actions=dict(types),server=dict(operations),queries=dict(queries),
        validRecovery=sum(len(q["recovery"]) for q in full),sideRows=6*len(rows),rejectedDuringActivation=sum(not t["writes"] for t in live))

def run():
    result=business();result["speech"]=acoustic(["audio-0","audio-1"],read("sound-plan"));result["stress"]=acoustic(["contrast-0"],read("contrast-plan"))
    print(len(result["negative"]),result["validRecovery"],result["speech"]["totals"]["all"],result["stress"]["totals"]["all"])
    if sys.argv[1:]==["business"]:return
    assert all(sha((root/k).read_bytes())==h for k,h in read("pair-lock").items())
    rng=np.random.default_rng(46101);clock={};trials=[]
    for group in ("main","repeat"):
        batch=read(group+"-results");meta=read(group+"-capture");assert len(batch)==len(meta)==24
        for v,m in zip(batch,meta,strict=True):
            assert v["group"]==group and (v["index"],v["arm"],v["seed"])==(m["index"],m["arm"],m["seed"]) and sha((root/m["file"]).read_bytes())==m["hash"]
        clock[group]=compare(batch,rng);trials+=batch
    clock["both"]=compare(trials,rng);result["clock"]=clock;save("evidence",result)
    print({k:v["first"] for k,v in clock.items()})
if __name__=="__main__":run()
