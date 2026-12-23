"""Pinned two-step recipe for generated Office copies. No user path or macro capability."""
from pathlib import Path
import copy,os,json,sys,time
sys.path.insert(0,str(Path(__file__).resolve().parent))
from office_io import root,identity,apps,extensions,parse,synthetic,headers,other
sys.path.insert(0,str(root/"pulse-motor-memory"))
from ledger import Ledger,tx
import combo

class Pause(Exception):pass
def require(ok,code):
    if not ok:raise Pause(code)

def decode(rows,version):
    mapping={c:c for c in headers}
    if version==2:mapping.update(dict(zip(other,headers,strict=True)))
    require(version in (1,2) and len(rows)==6 and all(len(v)==6 for v in rows),"layout")
    cols=[mapping.get(name) for name in rows[0]];require(set(cols)==set(headers),"layout")
    seq=[dict(zip(cols,row,strict=True)) for row in rows[1:]]
    require(len(set(v["Key"] for v in seq))==len(seq),"duplicate")
    return cols,seq
def shape(rows):
    cols,seq=decode(rows,2);return {v["Key"]:v for v in seq}
def locate(rows,key,index,version=2):
    cols,seq=decode(rows,version);selected=[n for n,r in enumerate(seq,1) if r["Key"]==key]
    require(len(selected)==1,"missing");return selected[0],cols.index(headers[3+index]),cols.index("Receipt")
def probe(pair,expected):
    for app in apps:
        now=shape(pair[app]);old=shape(expected[app]);require(now.keys()==old.keys(),"wrongSource")
        require(all(now[k]["Instance"]==old[k]["Instance"] for k in old),"replaced")
        require(now==old,"changed")
def serial(x):return json.dumps(x,separators=(",",":"),sort_keys=True)
def channel(payload):
    print(serial(payload),flush=True);line=sys.stdin.readline();require(bool(line),"closed");return json.loads(line)
def recipe(path):
    db=combo.connect(path);name="cross-office"
    if not db.execute("select count(*) from mm_version").fetchone()[0]:
        combo.revise(db,name,0,steps=[{"field":"note","mode":"fill"},{"field":"label","mode":"fill"}])
    work=combo.head(db,name);db.close();return work

class Task:
    def __init__(self,db,task):
        self.ledger=Ledger(db);self.db=self.ledger.db;self.recipe=recipe(db);self.intent=task
        self.seed=task["seed"];self.key=task["key"];self.case=task["case"];self.generation=task["generation"]
        self.operation=identity([self.seed,self.case,self.generation]);self.version=task["rev"]
        self.db.executescript("""create table if not exists binding(id text primary key,exec text unique,request text);
            create table if not exists control(id integer primary key,g integer);insert or ignore into control values(1,1);""")
        request=identity({k:task[k] for k in ("seed","case","generation","key","rev","expected","driver")})
        with tx(self.db):
            found=self.db.execute("select exec,request from binding where id=?",(self.operation,)).fetchone()
            if found:
                self.execution=found[0];require(found[1]==request,"request_drift")
            else:
                self.execution=self.ledger._insert_execution("office",self.version,2)
                self.db.execute("insert into binding values(?,?,?)",(self.operation,self.execution,request))
    def current(self):
        require(self.db.execute("select g from control where id=1").fetchone()[0]==self.generation,"stopped")
        item=combo.head(self.db,"cross-office");require(item["rev"]==self.version and item["enabled"] and item["spec"]==self.recipe["spec"],"revision")
    def execute(self):
        expected=copy.deepcopy(self.intent["expected"]);self.current();require(self.intent["granted"],"fresh_authorization")
        if self.db.execute("select state from executions where id=?",(self.execution,)).fetchone()[0]=="done":return "already_done"
        # Restore the whole verified prefix before comparing a reopened pair.
        prior=self.ledger.history(self.execution)
        for j,entry in enumerate(prior):
            require(entry["state"]=="verified","reconcile_first")
            table=expected[apps[j]];row,col,stamp=locate(table,self.key,j,self.intent["driver"])
            table[row][col]=f"OK-{self.seed}-{j}"
            if entry["action"]=="set_value":table[row][stamp]="P43-"+entry["id"]
        for i,step in enumerate(self.recipe["spec"]):
            require(step=={"field":("note","label")[i],"mode":"fill"},"revision")
            app=apps[i];self.current();prior=self.ledger.history(self.execution)
            if len(prior)>i:require(prior[i]["state"]=="verified","reconcile_first")
            snap=channel({"cmd":"read","step":i});before=snap["data"];old=before[app]
            pos,col,rc=locate(old,self.key,i,self.intent["driver"])
            value=f"OK-{self.seed}-{i}";cell=old[pos][col]
            if len(prior)>i:
                probe(before,expected);require(snap["evidence"],"unverified");continue
            probe(before,expected);require(snap["evidence"],"unverified");self.current()
            action="read" if cell==value else "set_value"
            rec=self.ledger.prepare(self.execution,i+1,"t"+identity([app,self.key,old[pos][old[0].index(headers[1] if headers[1] in old[0] else other[1])]])[:48],action)
            after=copy.deepcopy(old);after[pos][col]=value
            if action=="set_value":after[pos][rc]="P43-"+rec
            expected[app]=after;result={}
            def callback():
                self.current()
                if self.case=="restartBefore" and i==0:os._exit(73)
                reply=channel(dict(cmd="apply",intent=rec,step=i,action=action,proof=after[pos][rc],before=old,expected=after,
                    key=self.key,rev=self.version,generation=self.generation,col=col+1,row=pos+1,receipt=rc+1,value=value,source=snap["source"]))
                if (self.case=="restartAfter" and i==0) or (self.case=="restartSecond" and i==1):os._exit(74)
                result.update(reply);return reply["ack"]
            self.ledger.dispatch(rec,callback)
            if result.get("outcome")!="saved":
                outcome=result.get("outcome","uncertain")
                # Only a broker refusal before publication with an unchanged pair proves a negative.
                verdict=channel({"cmd":"negative","step":i,"intent":rec,"version":snap["source"]})
                self.ledger.reconcile(rec,"not_applied" if verdict["clean"] else "unknown")
                return outcome
            verified=channel(dict(cmd="verify",step=i,intent=rec,action=action,digest=identity(expected[app])))
            state=self.ledger.reconcile(rec,"verified" if verified["ok"] else "unknown")
            require(state=="verified","unverified");require(verified["data"]==after,"readback")
        self.current();end=channel({"cmd":"end"});probe(end["data"],expected);require(end["evidence"],"unverified")
        return self.ledger.finish(self.execution)

if __name__=="__main__":
    path=Path.cwd();assert path.name.startswith("pulse43-app-") and path.parent==Path(os.environ["TEMP"]).resolve()
    task=json.loads(sys.stdin.readline());runner=None
    try:
        runner=Task(path/"plan.db",task);outcome=runner.execute()
    except Pause as err:outcome=str(err)
    finally:
        if runner is not None:runner.ledger.close()
    print(serial({"cmd":"return","outcome":outcome}),flush=True)
