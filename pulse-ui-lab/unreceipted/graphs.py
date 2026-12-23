"""Graph-only stress: use a real decision process, with no application attached."""
import copy,random,tempfile,sys,collections
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from trial import Channel,source,apps,headers,other,write
def make(n,seed):
    rng=random.Random(seed);data,_=source(seed,"normal");goals=[]
    for i in range(n):
        app=apps[i%2];k=(i//4)%5+1;record="K"+str(k);field=["Note","Label"][i//2%2]
        node=dict(id="g"+str(i),app=app,record=record,instance=f"I{i%2}-{seed}-{k}",field=field,mode="set",target=f"Done{i}",needs=[])
        if i>=2:node["needs"]=sorted(rng.sample([g["id"] for g in goals],rng.randint(1,min(3,i))))
        if i>1 and rng.randrange(5)==0:node["when"]="Review" if i%2 else "Normal"
        if i>1 and rng.randrange(5)==0:node["mode"]="read"
        goals.append(node)
    rng.shuffle(goals);return data,goals
def run(ctrl,n,seed,hold):
    data,goals=make(n,seed);job="trial"+str(seed);call=lambda a,**p:ctrl.send(job,a,**p)
    nodes=call("init",goals=goals,before=data)["nodes"];assert len(nodes)==n
    done=[];paths=[];totals=collections.Counter();by={g["id"]:g for g in goals}
    while len(done)<n:
        ready={k for k,v in by.items() if k not in done and set(v["needs"])<=set(done)}
        move=call("next",files=data);key=move["node"];assert key in ready;node=by[key];app=node["app"];table=data[app]
        paths.append([key,sorted(ready)]);ids=other if "Code" in table[0] else headers
        row=next(i for i,r in enumerate(table) if node["record"] in r);col=table[0].index(ids[headers.index(node["field"])])
        if node.get("when")=="Review":assert move["result"]=="skip";totals["skipped"]+=1
        else:
            assert set(move["ready"])==ready and move["row"]==row and move["col"]==col and move["app"]==app
            d=call("check",files=data,application=table)
            if node["mode"]=="read":assert d["result"]=="read";totals["read"]+=1
            else:
                assert call("dispatch",files=data,permission="not-issued")["result"]=="denied"
                intent=call("dispatch",files=data,permission=d["permission"]);assert intent==dict(result="intent",row=row,col=col,value=node["target"],app=app)
                offered=len(done)==0 and hold;table[row][col]=intent["value"];totals["set"]+=1
                reply=call("diagnose",files=data,application=table,signal="run",reply=not offered)
                if offered:
                    assert len(ready)>1 and reply["result"]=="review" and call("next",files=data)==dict(result="blocked",node=key)
                    assert call("hold")["result"]=="review";totals["blocked"]+=1;break
                assert reply["result"]=="satisfied"
        done.append(key)
    assert call("next",files=data)["result"]==("review" if hold else "done") and call("read")["done"]==done
    return dict(n=n,seed=seed,hold=hold,edges=sum(len(t["needs"]) for t in goals),goals=goals,path=paths,counts=dict(totals))
def bad(ctrl,kind):
    data,g=make(4,47980);g.sort(key=lambda r:r["id"]);a,b=g[:2]
    if kind=="overlap":g[1]={**a,"id":b["id"]}
    if kind=="cycle":a["needs"]=[b["id"]];b["needs"]=[a["id"]]
    if kind=="instance":a["instance"]="changed"
    if kind=="missing":b["needs"]=["absent"]
    if kind=="identifier":b["id"]=a["id"]
    if kind=="header":data["excel"][0][0]="Unknown"
    if kind=="empty":g=[]
    if kind=="field":a["field"]="Other"
    if kind=="excess":data,g=make(13,47980)
    if kind=="action":a["mode"]="print"
    if kind=="condition":a["when"]="Unknown"
    if kind=="duplicate":data["word"][1]=data["word"][2][:]
    try:ctrl.send(kind,"init",goals=g,before=data)
    except RuntimeError as e:assert "AssertionError" in str(e);return True
    raise AssertionError(kind)
with tempfile.TemporaryDirectory(prefix="pulse47-app-") as p:
    c=Channel(Path(p))
    try:
        runs=[run(c,n,47400+12*i+n,False) for n in range(1,13) for i in range(6)]
        holds=[run(c,n,47700+n,True) for n in range(2,13)]
        blocked=[k for k in "overlap cycle instance missing identifier header empty field excess action condition duplicate".split() if bad(c,k)]
    finally:c.stop()
counts=sum((collections.Counter(r["counts"]) for r in runs),collections.Counter());assert sum(counts.values())==468
write("graphs",dict(runs=runs,holds=holds,invalid=blocked,counts=dict(counts)));print(len(runs),counts,len(holds),blocked)
