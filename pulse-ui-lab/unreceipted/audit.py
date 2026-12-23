"""Reconstruct the allowed effects from the plan, independently of the Node graph."""
from pathlib import Path
import sys,math,gzip,json,collections,copy,statistics
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from office_io import load,write,digest,identity
plan=load("plan")
def fields(grid):
    assert len(grid)==6 and all(len(r)==6 for r in grid)
    keys=grid[0];names=plan["aliases"] if "Code" in keys else plan["columns"];assert sorted(names)==sorted(keys)
    return [keys.index(n) for n in names]
def stats(nums):
    a=sorted(nums);return [round(statistics.median(a),2),round(a[math.ceil(.95*len(a))-1],2),round(a[-1],2)]
def verify(row):
    seed,k,key=row["seed"],row["case"],row["key"];text,goal,status,count=plan["cases"][k]
    assert key=="K"+str(1+seed%5) and row["status"]==row["stored"]["state"]==status,(k,status,row["status"])
    data=copy.deepcopy(row["initial"]);assert set(data)=={"excel","word"};cells={}
    for i,app in enumerate(("excel","word")):
        grid=data[app];pos=fields(grid);seen=set()
        for r,a in enumerate(grid[1:],1):
            values=[a[j] for j in pos];n=int(values[0][1:]);seen.add(n);match=values[0]==key
            note="Ready" if i==0 and match and k in ("already","both") else "N"+str(n)
            tag="Checked" if i==1 and match and k=="both" else "L"+str(n)
            assert values==["K"+str(n),f"I{i}-{seed}-{n}","Review" if match and k=="conditional" else "Normal",note,tag,"Q"+str(n+1)]
            if match:
                for code,idx,value in ([("tag",4,"Checked"),("verify",3,"Reviewed")] if i else [("note",3,"Ready"),("file",4,"Filed"),("count",5,"Q"+str(n+2))]):
                    cells[code]=(app,r,pos[idx],value)
        assert seen==set(range(1,6))
    sequence={"sync":["note","tag"],"join":["note","tag","file"],"reverse":["tag","note"],"conditional":["note","tag","verify"],"inspect":["note","tag"],"count":["count","tag"],"single":["note"]}[goal]
    assert [n["id"] for n in row["nodes"]]==sequence
    for idx,n in enumerate(row["nodes"]):
        app,r,c,v=cells[n["id"]];assert n["app"]==app and n["record"]==key and n["before"]==data[app][r][c]
        assert n["enabled"]==(k!="skip" or idx<2) and n["target"]==(n["before"] if goal=="inspect" else v)
        assert n["needs"]==([] if idx==0 or goal=="inspect" or goal=="join" and idx==1 else sequence[:2] if goal=="join" else [sequence[idx-1]])
    events=row["trace"];names=[a["event"] for a in events];assert names[0]=="start" and names[-1]=="end" and events[-1]["result"]==status
    assert [a["ms"] for a in events]==sorted(a["ms"] for a in events) and events[-1]["ms"]<=row["ms"]
    intents=[e["node"] for e in events if e["event"]=="intent"];assert len(set(intents))==len(intents)
    assert names.count("restart")==names.count("blocked")==row["rounds"]==names.count("gap")+int(k in ("resume","previous"))
    assert names.count("expired")==int(k in ("resume","previous")) and names.count("new_offer")==int(k=="resume")
    assert names.count("used")==int(status=="adopted") and names.count("increment_blocked")==int(k=="counterConfirm")
    assert names.count("decision")==int(k in ("resume","accept","acceptTwin","decline","stale"))
    if "gap" in names:
        tail=names[names.index("gap")+1:];assert tail[:2]==["restart","blocked"]
        if status=="adopted":assert tail.index("decision")<tail.index("used")<tail.index("intent")
        else:assert "intent" not in tail
    expected=[n for n in sequence if not (goal=="inspect" or k=="skip" and n=="verify" or k=="both" or k=="already" and n=="note")]
    if k in ("changed","duplicate"):expected=[]
    elif status not in ("done","adopted"):expected=expected[:2 if k in ("partial","lateChange") else 1]
    assert intents==expected and intents==[c["node"] for c in row["checks"]]
    host=[e["node"] for e in row["edits"] if e["actor"]=="host"];assert len(host)==count
    assert host==(expected[1:] if k in ("untouched","twin","acceptTwin","counterTwin") else expected)
    assert len(row["edits"])-count==int(k in ("twin","acceptTwin","counterTwin","reverted","third","foreign","changed","duplicate","readConflict","stale","lateChange"))
    for e in row["edits"]:
        p=e["app"];r=e["row"];c=e["col"];v=e["value"];grid=data[p];assert r>0 and v!=e["old"]==grid[r][c]
        if e["actor"]=="host":assert cells[e["node"]]==(p,r,c,v)
        else:assert e["actor"]=="external"
        grid[r][c]=v;assert grid==e["grid"] and identity(grid)==e["appDigest"]==e["fileDigest"] and 0<e["save"]<=e["total"]
    assert data==row["final"]
    if status in ("adopted","done"):assert row["stored"]["done"]==sequence and row["stored"]["base"]==data
    assert row["stored"]["methods"].count("adopted")==int(status=="adopted")
    assert row["stored"]["methods"].count("already")==({"both":2,"already":1}.get(k,0))
    assert len(row["readings"])==names.count("locate")+len(intents)+names.count("decision")+names.count("expired")+names.count("new_offer")
    for reading in row["readings"]:fields(reading["cells"]);assert reading["total"]>0
    for check in row["checks"]:
        sample=check["sample"];d=check["diagnosis"];a,r,c,v=cells[check["node"]]
        assert sample["wanted"]==v and sample["application"]==check["application"][r][c] and sample["file"]==(None if k=="offline" else check["files"][a][r][c])
        assert not d["actionable"] and not d["canResend"] and d["simulation"] and d["attribution"]=="unproven"
        assert (d["result"]=="satisfied")== (sample["dispatch"]=="returned")
        if sample["dispatch"]=="uncertain":
            why={"untouched":"unchanged","reverted":"unchanged","third":"drift","foreign":"other_fields","offline":"missing","readConflict":"disagreement","hold":"stopped","retarget":"changed_goal"}.get(k,"irreversible" if goal=="count" else "ambiguous")
            assert d["reason"]==why and d["canAdopt"]==(why=="ambiguous")
def projection(row):
    checks=copy.deepcopy(row["checks"])
    for c in checks:c["sample"]["context"]["session"]="per-run"
    return [row["initial"],row["goals"],row["nodes"],checks,[r["cells"] for r in row["readings"]],row["final"],row["status"]]
def load_group(group):
    raw=(base/(group+"-records.json.gz")).read_bytes();info=load(group+"-capture");assert digest(raw)==info["hash"]
    for path,h in load(group+"-lock").items():assert digest((base/path).read_bytes())==h,path
    rows=json.loads(gzip.decompress(raw));assert len(rows)==info["count"];return rows
def audit(group):
    rows=load_group(group);seeds=plan["pilot" if group=="pilot" else "seeds"];mapping={(row["seed"],row["case"]):row for row in rows}
    assert len(mapping)==len(rows) and set(mapping)=={(s,k) for s in seeds for k in plan["cases"]}
    for row in rows:verify(row)
    pairs=[]
    for s in seeds:
        for left,right in plan["pairs"]:
            a,b=mapping[s,left],mapping[s,right];assert projection(a)==projection(b)
            assert [e["actor"] for e in a["edits"]]!=[e["actor"] for e in b["edits"]]
            pairs.append(dict(seed=s,left=left,right=right,projection=identity(projection(a))))
    for mode in range(6):
        x=copy.deepcopy(mapping[seeds[0],"lost"])
        if mode==0:x["edits"][0]["actor"]="external"
        if mode==1:x["edits"][0]["grid"][1][0]="arbitrary"
        if mode==2:x["trace"].insert(-1,x["trace"][2])
        if mode==3:x["checks"][0]["diagnosis"]["attribution"]="confirmed"
        if mode==4:x["final"]["word"][1][0]="stray"
        if mode==5:x["checks"][0]["diagnosis"]["canResend"]=True
        try:verify(x)
        except AssertionError:continue
        raise AssertionError(mode)
    counts=lambda values:dict(sorted(collections.Counter(values).items()))
    edits=[e for row in rows for e in row["edits"]];reads=[r for row in rows for r in row["readings"]]
    metrics=dict(tasks=len(rows),states=counts(r["status"] for r in rows),methods=counts(m for r in rows for m in r["stored"]["methods"]),
        effects=counts(e["actor"] for e in edits),byApp=counts(e["app"] for e in edits if e["actor"]=="host"),
        events=counts(e["event"] for r in rows for e in r["trace"]),readbacks=len(reads),pairs=pairs,mutations=6,
        reasons=counts(c["diagnosis"]["reason"] for r in rows for c in r["checks"]),
        time={a:{name:stats([v[name] for v in edits if v["app"]==a and v["actor"]=="host"]) for name in ("save","total")} for a in ("excel","word")},
        ms=stats([r["ms"] for r in rows]),normal=stats([r["ms"] for r in rows if r["case"]=="normal"]),recovery=stats([r["ms"] for r in rows if r["rounds"]]))
    write(group+"-audit",metrics);print(group,{k:v for k,v in metrics.items() if k!="pairs"})
if __name__=="__main__":
    for group in sys.argv[1:] or ("pilot","formal"):audit(group)
