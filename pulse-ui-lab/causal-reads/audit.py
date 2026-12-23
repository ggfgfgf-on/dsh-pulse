"""Reconstruct fixture transitions from data retained by the independent driver."""
import json,hashlib,math,re,statistics,sys
from collections import Counter
from copy import deepcopy
from pathlib import Path
root=Path(__file__).resolve().parent
def load(name):return json.loads((root/(name+".json")).read_bytes())
def sha(b):return hashlib.sha256(b).hexdigest()
def store(name,obj):
    file=root/(name+".json")
    if file.exists():assert obj==load(name),name
    else:
        with file.open("x",encoding="utf8",newline="\n") as f:json.dump(obj,f,indent=1,ensure_ascii=False,allow_nan=False);f.write("\n")
p=load("plan")
def clock(a):
    t=sorted(a);return [round(statistics.median(t),3),t[math.ceil(.95*len(t))-1],t[-1]]
def sample(part):
    d=load(part);saved=load("paired-sources") if part!="strict" else {};saved.update(load("pilot-sources") if part=="pilot" else {})
    for file,h in d["hashes"].items():
        b=("\n".join(saved[file])+"\n").encode() if file in saved else (root/file).read_bytes()
        assert sha(b)==h,file
    rows=d["rows"];seeds=[k+50 for k in p["formal"]] if part=="strict" else p["formal" if part=="formal" else "pilot"]
    assert d["processes"]==1+4*len(seeds)
    assert sorted((x["seed"],x["k"],x["method"]) for x in rows)==sorted((s,k,m) for s in seeds for k in p["scenes"] for m in p["order"])
    for i in range(0,len(rows),2):
        a,b=rows[i:i+2];assert (a["k"],a["seed"],a["final"])==(b["k"],b["seed"],b["final"])
        assert (a["method"]=="ordered")==bool((a["seed"]+list(p["scenes"]).index(a["k"]))%2)
    return rows
words={"applied":"本次操作已生效","clock":"时钟校准无效","jump":"区间不一致","back":"时钟倒退","restart":"服务已重启","owner":"持有代次","order":"序号重复","readId":"读回不属于本次","journalId":"当前查询的回执","early":"较早的快照","timeDomain":"缺少声明的时钟","revision":"版本不一致","pending":"仍在处理","unknown":"保留未决","refused":"明确拒绝","unavailable":"来源不可用","stopped":"核验已取消","baseline":"基准一致","adopted":"已采用当前值","expired":"现场已变","stale":"最早的证据已过期"}
def grade(x,pilot=False):
    k=x["k"];enh=x["method"]=="ordered";goal=p["scenes"][k][2 if enh else 1];events=x["logs"];state=x["observed"]
    assert x["expected"]==goal
    if pilot and enh and k in ("staleSample","back"):goal={"staleSample":"jump","back":"early"}[k]
    assert goal==state and x["kind"]==events[-2 if events[-1]["event"]=="rejected" else -1]["kind"]
    assert all(0<=a["ms"]<=b["ms"]<=x["elapsed"] for a,b in zip(events,events[1:]))
    names=Counter(e["event"] for e in events);result=[e for e in events if e["event"]=="result"];last=result[-1]
    assert words[state] in last["text"] and all("verify adopt" not in e["text"] and "verify decline" not in e["text"] for e in result)
    assert (x["kind"]=="success")== (state in ("applied","refused","pending","unknown","baseline","adopted"))
    assert sum("本次操作已生效" in e["text"] for e in result)==(state=="applied")
    hand=k in ("adopt","selectRestart","reused");assert names["open"]==len(result)==(3 if k=="adopt" else 2 if hand else 1)
    assert names["rejected"]==hand and names["restart"]==int(k in ("reboot","selectRestart"))
    assert names["halt"]==(k=="halt") and names["detach"]==(k=="detach") and names["disconnect"]==(k=="lost")
    takeover=k in ("cached","mask","contended");assert names["takeover"]==takeover and names["restored"]==(k=="revision")
    rev=x["seed"]%31+1+int(k!="refused");value="Draft" if k=="refused" else "Ready"
    assert x["final"]==dict(value=value,owner=7+int(takeover),revision=rev+2*int(k=="revision"))
    assert x["requests"]==names["journal"]+names["snapshot"]+names["pause"]+names["disconnect"]
    prev=None;broken=False;opening=0
    for e in events:
        tag=e["event"]
        if tag=="open":
            opening+=1;assert e["turn"]==opening;seq=0;boot=e["boot"];low,high=-math.inf,math.inf;earliest=e["ms"];continue
        if tag=="result":
            if e["kind"]=="success":
                assert seq==3 and (not enh or not broken) and ("三次响应顺序已核对" in e["text"])==enh
                age=int(re.search(r"上界 (\d+) ms",e["text"]).group(1));assert 0<=age<350
            continue
        if tag not in ("snapshot","journal"):continue
        seq+=1;assert 0<=e["sequence"]<=9007199254740991 and e["step"]==seq and e["turn"]==opening and (tag=="journal")== (seq==2)
        assert e["attached"]==(enh and not (k=="missing" and seq==2)) and e["linked"]==(not(k=="cached" and seq==3))
        assert e["echo"]==(not(k=="oldProof" and seq==2 or k=="cached" and seq==3))
        assert e["validClock"]==(not(k=="clockMissing" and seq==2)) and e["owner"]==7+int(k=="contended" and seq==3)
        assert e["value"]==value and e["revision"]==rev+2*int(k=="revision" and seq==3)
        status="settled" if hand else k if k in ("refused","unknown","pending") else "applied"
        assert e["state"]==(status if tag=="journal" else None)
        assert e["ms0"]>=earliest and e["ms1"]>=e["ms0"] and e["ms"]>=e["ms1"] and abs(e["ms1"]-e["ms0"]-e["rtt"])<.002
        assert e["sample"]<=e["remote"] and (e["rtt"]>80)==(k=="late" and seq==2)
        assert (e["boot"]!=boot)==(k=="reboot" and seq>=2)
        if prev and e["boot"]==prev["boot"]:
            bad_seq=(k in ("duplicate","outOfOrder") and seq==2 or k=="mask" and seq==3 or k=="reused" and seq==1 and opening==2)
            assert (e["sequence"]<=prev["sequence"])==bad_seq
            if k=="gap":assert e["sequence"]==prev["sequence"]+7
            if bad_seq or e["sample"]<prev["remote"]:broken=True
        low=max(low,e["remote"]-e["ms1"]);high=min(high,(e["sample"] if enh else e["remote"])-e["ms0"])
        if k=="jump" and seq==2:assert low-high>1500
        if k=="back" and seq==2:assert prev["remote"]-e["remote"]>1500
        if k=="staleSample" and seq==1:assert e["remote"]-e["sample"]>55
        if k=="overdue" and seq==2:assert e["ms0"]-earliest>=350
        if low-high>.002 or not(e["validClock"] and e["linked"] and e["echo"] and e["attached"]) or e["boot"]!=boot or e["rtt"]>80:broken=True
        prev=e
    assert not (enh and k in p["faults"] and x["kind"]!="error")
    return dict(success=int(state=="applied"),accepted=int(state=="adopted"),guard=int(x["kind"]=="error"),adoption=int(hand),requests=x["requests"],received=names["snapshot"]+names["journal"],events=len(events),lateOwner=int(takeover and state=="applied"))
def run():
    pilot=sample("pilot");confirm=sample("confirm");formal=sample("formal");assert len(formal)==224
    for t in pilot:grade(t,True)
    for t in confirm:grade(t)
    output={"pilot":len(pilot),"revised":len(confirm),"pilotDiff":sum(x["observed"]!=x["expected"] for x in pilot)}
    for method in p["order"]:
        trials=[t for t in formal if t["method"]==method];groups={};total=Counter()
        for k in p["scenes"]:
            items=[x for x in trials if x["k"]==k];c=Counter()
            for t in items:c.update(grade(t))
            total.update(c);groups[k]={**c,"n":len(items),"ms":clock([t["elapsed"] for t in items]),"result":items[0]["observed"]}
        normal=[x for x in trials if x["k"] in ("normal","shift","jitter","gap")]
        edge=[x for x in trials if x["k"] in p["faults"]]
        output[method]=dict(n=len(trials),cases=groups,rapid=clock([x["elapsed"] for x in normal]),normal=len(normal),faults=len(edge),rejected=sum(x["kind"]=="error" for x in edge),**total)
    rejected=0
    for k in ("normal","cached","mask","jump","reboot","adopt","selectRestart","missing"):
        good=next(t for t in formal if t["k"]==k and t["method"]=="ordered")
        for field in ("ms1","revision","linked","attached","turn","sequence"):
            bad=deepcopy(good);target=next(t for t in bad["logs"] if t["event"]=="journal")
            if field in ("linked","attached"):target[field]=not target[field]
            elif field=="sequence":target["sequence"]=-1
            else:target[field]+=2
            try:grade(bad)
            except AssertionError:rejected+=1;continue
            raise AssertionError((k,field))
    output["rejectedMutations"]=rejected;store("audit",output);print([(k,output[k]["rejected"],output[k]["lateOwner"],output[k]["rapid"]) for k in p["order"]],rejected)
if __name__=="__main__":run()
