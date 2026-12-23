"""Reproduce the evidence summary without starting either Office application."""
import sys,copy,collections,itertools,os,subprocess,math,statistics
from pathlib import Path
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from office_io import load,write,identity,apps
from audit import load_group,audit,fields,plan,stats
def transcript(r):
    grid=copy.deepcopy(r["initial"]);log=r["edits"];observed=r["readings"];ptr=edit=checked=0;external=[];pending=None;state=0;proof=None
    def update():
        nonlocal edit
        e=log[edit];a=e["app"];t=grid[a];i,j=e["row"],e["col"];old=t[i][j];v=e["value"];assert old==e["old"] and old!=v and 1<=i<=5 and 0<=j<6
        if e["actor"]=="external":external.append([a,fields(t).index(j),v if v[:1] not in "KN" else v[:1]])
        t[i][j]=v;assert t==e["grid"];edit+=1
    def look(node):
        nonlocal ptr
        rd=observed[ptr];assert rd["app"]==node["app"] and rd["node"]==node["id"] and rd["cells"]==grid[node["app"]];ptr+=1
    k=r["case"];nodes={n["id"]:n for n in r["nodes"]};steps=[]
    for item in r["trace"]:
        n=item["node"];node=nodes.get(n);what=item["event"];assert item["round"]==state+(what=="restart")
        if what=="source_change":update()
        if what=="locate":
            assert pending is None;look(node);assert item["app"]==node["app"] and set(item["ready"])=={a for a,t in nodes.items() if a not in steps and set(t["needs"])<=set(steps)}
        if what in ("already","read","skip"):steps.append(n)
        if what=="intent":
            assert node["enabled"] and pending is None and n not in steps and set(node["needs"])<=set(steps);pending=n
            if k!="untouched":update()
        if what=="restart":state+=1;assert n==pending
        if what=="diagnose":
            if k in ("reverted","third","foreign"):update()
            look(node);app=node["app"];c=r["checks"][checked];checked+=1;sample=c["sample"];assert c["application"]==grid[app] and n==pending==c["node"]
            if k=="readConflict":update()
            files=copy.deepcopy(grid)
            if k=="offline":files[app]=None
            assert c["files"]==files and item["result"]==c["diagnosis"]["result"] and item["reason"]==c["diagnosis"]["reason"]
            assert (item["reason"]=="returned")== (sample["dispatch"]=="returned");assert sample["before"]==node["before"]
            if item["reason"]=="returned":steps.append(n);pending=None
            else:proof=copy.deepcopy(c);proof["sample"]["context"]["session"]="local"
        if what in ("expired","new_offer","decision"):
            if k=="stale":update()
            assert pending==n;look(node)
            if what=="decision":
                assert item["result"]=={"decline":"stopped","stale":"conflict"}.get(k,"adopted") and item["choice"]==("stop" if k=="decline" else "adopt")
                if item["result"]=="adopted":pending=None;steps.append(n)
    assert ptr==len(observed) and edit==len(log) and checked==len(r["checks"]) and r["stored"]["done"]==steps and grid==r["final"]
    expectations={"twin":["excel",3,"Ready"],"acceptTwin":["excel",3,"Ready"],"counterTwin":["excel",5,"Q"+str(int(r["key"][1:])+2)],
        "reverted":["excel",3,"N"],"third":["excel",3,"OtherValue"],"foreign":["excel",3,"OtherValue"],"changed":["excel",1,"N"],
        "duplicate":["excel",0,"K"],"readConflict":["excel",3,"ChangedAgain"],"stale":["excel",3,"Updated"],"lateChange":["excel",3,"RemoteChange"]}
    assert external==([expectations[k]] if k in expectations else [])
    return proof
def speech():
    groups=[load("contrast-"+str(k)) for k in range(2)];options=load("contrast-plan");allrows=[];out=[]
    for i,g in enumerate(groups):
        rows=g["results"];seq=itertools.product(options["waves"][i]["rates"],options["words"]+[None],options["volumes"],options["conditions"])
        for r,q in zip(rows,seq,strict=True):
            assert (r["rate"],r["word"],r["volume"],r["variant"])==q and r["expected"]==(r["word"] in ("停止","暂停"))
            for p,d in r["outputs"].items():assert d["ms"]>0 and d["asr"]>0 and d["window"]==(32 if p=="wide32" else 64) and d["stop"]==(d["usable"] and d["heard"] in ("暂停","停止","停"))
        allrows.extend(rows)
    for i,rows in enumerate([g["results"] for g in groups]+[allrows]):
        batch={}
        for k in [*options["conditions"],"all"]:
            events=[r for r in rows if r["variant"]==k or k=="all"];m=batch[k]={}
            for name in options["paths"]:
                labels=collections.Counter((r["expected"],r["outputs"][name]["stop"]) for r in events)
                d=dict(tp=labels[True,True],miss=labels[True,False],fp=labels[False,True],tn=labels[False,False],echo=sum(r["word"] is None and r["outputs"][name]["stop"] for r in events),labels=sum(r["word"]==r["outputs"][name]["heard"] for r in events))
                if i<2:assert d==groups[i]["summary"][k][name]
                m[name]={**d,**{t:stats([r["outputs"][name][t] for r in events]) for t in ("ms","asr")}}
        out.append(batch)
    return out
def verify():
    for group in ("pilot","formal"):audit(group)
    rows=load_group("formal");proofs={(r["case"],r["seed"]):transcript(r) for r in rows};matches=[]
    for a,b in plan["pairs"]:
        for s in plan["seeds"]:
            assert proofs[a,s]==proofs[b,s] and proofs[a,s] is not None;matches.append([s,a,b,identity(proofs[a,s])])
    for k in ("lost","readConflict","stale","resume","acceptTwin","lateChange"): 
        record=next(t for t in rows if t["case"]==k)
        for fault in range(4):
            r=copy.deepcopy(record)
            if fault==0:r["readings"][-1]["cells"][4][4]="modified"
            elif fault==1:r["checks"][0]["application"][2][0]="bad"
            elif fault==2:r["trace"][-1]["round"]+=1
            else:r["stored"]["done"].append("imaginary")
            try:transcript(r)
            except AssertionError:continue
            raise AssertionError((k,fault))
    for cmd in ([sys.executable,"-I","-B","cold.py"],["node","contrast.mjs","0"],["node","contrast.mjs","1"],["node","probe.mjs"],["node","layout.mjs"],[sys.executable,"-I","-B","graphs.py"]):subprocess.run(cmd,cwd=base,check=True,timeout=90)
    layout=load("layout");assert (layout["seen"],layout["blocked"],len(layout["extra"]),layout["rejected"])==(256,8,96,80)
    assert load("tests")["pass"]==load("tests")["tests"]==318 and load("motor-tests")["count"]==73 and load("rollback")["previous"]==plan["source"]
    vis=load("visual");runs=vis["rows"];agree=sum(a==b for r in runs for a,b in zip(r["native"]["timeline"],r["python"]["timeline"],strict=True))
    assert all(r["native"]["frames"][0][2]==r["python"]["frames"][0][2]==[None,None] for r in runs)
    result=dict(pairs=matches,additionalRejections=24,formal=load("formal-audit"),visual=vis["report"],classificationAgreement=agree,speech=speech())
    write("evidence",result);print(len(matches),"paired projections;",agree,"matching frame verdicts;",len(rows),"tasks")
if __name__=="__main__":verify()
