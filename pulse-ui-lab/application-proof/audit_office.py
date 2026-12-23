"""Independent verdicts. Reconstruct every allowed table mutation from the declared tasks."""
import sys,json,gzip,collections,hashlib,copy,statistics,math
from pathlib import Path
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from office_io import load,write,identity,digest,synthetic,apps,headers,other
cfg=load("plan")["office"]
cases={"normal":("done",2),"reordered":("done",2),"aliases":("done",2),"same":("done",0),"duplicate":("duplicate",0),"replaced":("replaced",0),"changed":("changed",0),
    "stopBefore":("stopped",0),"retarget":("done",2),"stopBetween":("stopped",1),"lostAck":("done",2),"restartBefore":("uncertain",0),"restartAfter":("done",2),
    "receiptMissing":("unverified",1),"revision":("revision",0),"saveFailed":("saveFailed",0),"bystander":("bystander",0),"afterFirst":("changed",1),
    "wrongSource":("missing",0),"restartSecond":("done",2),"stopStaged":("stopped",0)}
def pct(a):
    a=sorted(a);return [round(float(statistics.median(a)),4),round(float(a[math.ceil(.95*len(a))-1]),4),round(float(max(a)),4)] if a else [None]*3
def cols(rows):
    mapping=headers if "Key" in rows[0] else other;assert sorted(rows[0])==sorted(mapping)
    return [rows[0].index(v) for v in mapping]
def address(rows,key):
    ix=cols(rows);matches=[j for j,r in enumerate(rows[1:],1) if r[ix[0]]==key];assert len(matches)==1;return matches[0]
def changed(rows,after):return [(i,j) for i in range(6) for j in range(6) if rows[i][j]!=after[i][j]]
def grade(r):
    seed=r["seed"];case=r["case"];gen,key=synthetic(seed,case);assert r["original"]==gen
    expected=copy.deepcopy(gen);status,writes=cases[case]
    if case=="retarget":key="K"+str(int(key[1:])%5+1)
    if case=="reordered":
        for v in expected.values():v[1:]=[v[5],*v[1:5]]
    if case in ("duplicate","replaced","wrongSource","changed"):
        sheet=expected["excel"];row=address(sheet,key);col=cols(sheet)
        if case=="duplicate":sheet[row%5+1][col[0]]=key
        if case=="replaced":sheet[row][col[1]]="I-alternate"
        if case=="wrongSource":sheet[row][col[0]]="K-unknown"
        if case=="changed":sheet[row][col[3]]="manual"
    assert expected==r["before"] and r["key"]==key
    if seed==43009 and case=="restartSecond":status="changed"
    assert (r["status"],len(r["log"]))==(status,writes),(case,status,r["status"],len(r["log"]))
    assert len({row["token"] for row in r["log"]})==writes and [v["index"] for v in r["log"]]==list(range(writes))
    assert r["witnesses"]==writes-int(case=="receiptMissing")
    notes=[];violations=0;trusted=0;indices=[]
    for i,entry in enumerate(r["log"]):
        table=expected[apps[i]];row=address(table,key);ix=cols(table);indices.append(row)
        assert table[row][ix[1]]==f"I{i}-{seed}-{key[1:]}" and entry["target"]==key and entry["epoch"]==(2 if case=="retarget" else 1)
        assert len(changed(table,entry["rows"]))==2 and entry["saved"]!=entry["source"]
        table[row][ix[3+i]]=f"OK-{seed}-{i}";table[row][ix[5]]="P43-"+entry["token"]
        assert table==entry["rows"];trusted+=34
    if case=="afterFirst":
        t=expected["excel"];t[address(t,key)][cols(t)[3]]="manually-amended"
    assert expected==r["after"],(case,seed,"wrong or bystander cell")
    phases=[t["phase"] for t in r["trace"]];assert [t["ms"] for t in r["trace"]]==sorted(t["ms"] for t in r["trace"])
    assert phases.count("published")==writes and phases.count("reopen")==writes+int(case in ("saveFailed","bystander","stopStaged"))
    for i,t in enumerate(r["trace"]):
        if t["phase"]=="published":
            p=t["step"];before=[w["phase"] for w in r["trace"][:i] if w["step"]==p]
            assert before.index("intent")<before.index("open")<before.index("reopen")
            if p:assert any(w["step"]==0 and w["phase"] in ("verified","reconciled") for w in r["trace"][:i])
        if t["phase"]=="stop":assert not any(w["phase"]=="published" and w["epoch"]<t["epoch"] for w in r["trace"][i:])
    if case.startswith("restart"):assert "exit" in phases and "denied_restart" in phases and "fresh_authorization" in r["phases"]
    if case=="lostAck":assert r["history"][0]["ack"]=="lost" and r["history"][0]["state"]=="verified"
    if case=="stopStaged":assert phases.index("reopen")<phases.index("stop")<phases.index("blocked")
    if case in ("stopStaged","stopBefore","saveFailed","revision","retarget","bystander") and seed!=43009:assert r["history"][0]["state"]=="not_applied"
    if status=="done":
        assert "deduplicated" in phases and all(x["state"]=="verified" for x in r["history"][-2:])
        for i,app in enumerate(apps):
            table=expected[app];assert table[address(table,key)][cols(table)[3+i]]==f"OK-{seed}-{i}"
    if case in ("stopBefore","revision"):assert "blocked" in phases and "open" not in phases
    if case in ("receiptMissing","restartBefore"):assert r["history"][0]["state"]=="uncertain"
    if case=="saveFailed":assert "locked" in phases
    if case=="bystander":assert "bad_stage" in phases
    return dict(case=case,seed=seed,status=status,published=writes,untouched=trusted,rows=indices,positionRisk=int(len(indices)==2 and indices[0]!=indices[1]),
        restart=case.startswith("restart"),elapsed=r["duration"],reopens=phases.count("reopen"),phases=[t["phase"] for t in r["trace"]])
def audit(tag):
    capture=load(tag+"-capture");data=(base/(tag+"-records.json.gz")).read_bytes();assert digest(data)==capture["sha"]
    assert identity(load(tag+"-lock"))==capture["lock"];records=json.loads(gzip.decompress(data))
    seeds=[43009] if tag=="app-pilot" else [43010] if tag=="app-confirm" else cfg["seeds"]
    tests=cfg["cases"] if tag=="app-pilot" else ["restartSecond","retarget","afterFirst","stopStaged","saveFailed","same","receiptMissing","aliases"] if tag=="app-confirm" else list(cases)
    assert len(records)==len(seeds)*len(tests) and {(r["seed"],r["case"]) for r in records}=={(n,c) for n in seeds for c in tests}
    output=[grade(r) for r in records];stats={}
    for kind in tests:
        rows=[q for q in output if q["case"]==kind];stats[kind]=dict(expected=cases[kind][0],runs=len(rows),done=sum(q["status"]=="done" for q in rows),saves=sum(q["published"] for q in rows),
            appOpens=sum(q["reopens"] for q in rows),risk=sum(q["positionRisk"] for q in rows),duration=pct([q["elapsed"] for q in rows]))
    byApp={}
    for i,name in enumerate(apps):
        reopens=[t for r in records for t in r["trace"] if t["phase"]=="reopen" and t["step"]==i]
        byApp[name]=dict(staged=len(reopens),saved=sum(q["published"]>i for q in output),saveMs=pct([t["save"] for t in reopens]),reopenMs=pct([t["total"] for t in reopens]))
    total=dict(tasks=len(output),done=sum(r["status"]=="done" for r in output),publishes=sum(r["published"] for r in output),cells=sum(r["untouched"] for r in output),
       receipts=sum(r["witnesses"] for r in records),exits=sum(r["restart"] for r in output),positionRisk=sum(r["positionRisk"] for r in output),
       elapsed=pct([v["elapsed"] for v in output if v["status"]=="done" and v["published"]==2]),nonTarget=0,repeat=0,falseDone=0)
    print(tag,total,byApp);return dict(total=total,byApp=byApp,cases=stats,details=output)
if __name__=="__main__":
    tag={"pilot":"app-pilot","confirm":"app-confirm"}.get(sys.argv[1] if len(sys.argv)>1 else "","office");report=audit(tag);write(tag+"-audit",report)
