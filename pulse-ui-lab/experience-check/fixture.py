"""Two independent disposable applications. Never take a database path from the caller."""
from pathlib import Path
from contextlib import closing
import json,gzip,random,sqlite3,sys,tempfile,hashlib
from collections import Counter

root=Path(__file__).resolve().parent
sys.path.insert(0,str(root.parents[1]/"pulse-motor-memory"))
import sim_form as form
plan=json.loads((root/"plan.json").read_bytes())
def sha(n):return hashlib.sha256((root/n).read_bytes()).hexdigest()
def pack(obj):return json.dumps(obj,sort_keys=True,separators=(",",":"),allow_nan=False).encode()

def setup(folder,targets):
    a=folder/"form.db";b=folder/"queue.db"
    form.create(a,[(target,"old","fixed") for target,version in targets])
    with form.snapshot(a,write=True) as db:
        db.execute("CREATE UNIQUE INDEX one_record ON panel(record)")
        db.executemany("UPDATE panel SET version=? WHERE record=?",[(v,t) for t,v in targets])
    with closing(sqlite3.connect(b)) as db,db:
        db.executescript("""
            CREATE TABLE jobs(id TEXT PRIMARY KEY,stage TEXT,revision INTEGER,actor TEXT);
            CREATE TABLE events(op TEXT UNIQUE,job TEXT,prior TEXT,after TEXT,revision INTEGER);
            CREATE TABLE responses(op TEXT PRIMARY KEY,job TEXT,revision INTEGER,result TEXT);
            CREATE TRIGGER record_move AFTER UPDATE OF stage ON jobs BEGIN
               INSERT INTO events VALUES (NEW.actor,NEW.id,OLD.stage,NEW.stage,NEW.revision);
            END;""")
        db.executemany("INSERT INTO jobs VALUES (?,'open',1,NULL)",[(t,) for t,v in targets])
    return a,b

def dispatch_form(path,key,request,approve,waiting,version):
    with form.snapshot(path) as db:
        target,row=form.inspect_row(db,key);assert row["version"]==version
    cmd=form.Command(request,request,"form-v"+str(version),request,1,target,"note","set_value",
                     form.digest("old"),form.digest("new"))
    if not waiting:form.apply(path,cmd,key,"new",{"note":cmd.before},[],lambda:None,reject=not approve)
    return cmd

def audit_form(path,target,cmd):
    with form.snapshot(path) as db:
        v=form.observe(db,target,cmd)
        c=db.execute("SELECT COUNT(*) FROM changes WHERE intent=?",(cmd.intent,)).fetchone()[0]
    return {"verified":"applied","not_applied":"refused","unknown":"unknown"}[v],c

def archive(path,key,request,approve,waiting):
    if waiting:return
    with closing(sqlite3.connect(path)) as db,db:
        db.execute("BEGIN IMMEDIATE")
        if approve:
            changed=db.execute("UPDATE jobs SET stage='archived',actor=? WHERE id=? AND revision=1 AND stage='open'",(request,key))
            assert changed.rowcount==1
        db.execute("INSERT INTO responses VALUES (?,?,1,?)",(request,key,"moved" if approve else "denied"))

def audit_queue(path,target,request):
    with closing(sqlite3.connect(path.resolve().as_uri()+"?mode=ro",uri=True)) as db:
        db.execute("BEGIN")
        ack=db.execute("SELECT job,revision,result FROM responses WHERE op=?",(request,)).fetchone()
        rows=db.execute("SELECT job,prior,after,revision FROM events WHERE op=?",(request,)).fetchall()
        current=db.execute("SELECT stage,revision,actor FROM jobs WHERE id=?",(target,)).fetchone()
    if ack==(target,1,"moved") and rows==[(target,"open","archived",1)] and current==("archived",1,request):return "applied",1
    if ack==(target,1,"denied") and not rows and current==("open",1,None):return "refused",0
    return "unknown",len(rows)

def group(split,index):
    rng=random.Random(plan["seeds"][split]+index*9973)
    rates=plan["rates"]["second" if split=="second" else "first"]
    targets=[(f"entry-{t}-{i}",1+int(t>=plan["change"])) for t in range(plan["rounds"]) for i in range(plan["perApp"])]
    stream=[];feedback=[];w=f"lab-{index}";shift=split=="second"
    with tempfile.TemporaryDirectory(prefix="pulse14-apps-") as tmp:
        a,b=setup(Path(tmp),targets)
        for t in range(plan["rounds"]):
            phase=int(t>=plan["change"]);view=[];proof=[]
            for service in plan["apps"]:
                is_form=service=="form";version=1+phase if is_form else 1
                for i in range(plan["perApp"]):
                    target=f"entry-{t}-{i}";request=f"op-{t}-{i}"
                    # Both services deliberately reuse the same local keys.
                    scope=dict(workspace=w,app=service,version=version,operation="fill" if is_form else "archive",schema=1)
                    identity=dict(scope=scope,request=request,target=target,round=t)
                    waiting=rng.random()<(.15 if shift else .10)
                    success=rng.random()<rates[service][phase]
                    when=rng.randint(1300,1900) if waiting else rng.randint(60,560 if shift else 480)
                    loss=rng.random()<(.53 if shift else .42)
                    arrival=None if waiting or loss else when+rng.randint(15,440 if shift else 345)
                    if is_form:
                        cmd=dispatch_form(a,target,request,success,waiting,version)
                        result,writes=audit_form(a,target,cmd)
                    else:
                        archive(b,target,request,success,waiting)
                        result,writes=audit_queue(b,target,request)
                    assert result==("unknown" if waiting else "applied" if success else "refused")
                    assert writes==int(result=="applied")
                    ticks=[];lag=rng.randint(15,145 if shift else 105)
                    for at in plan["ticks"]:
                        done=at>=when;visible=done and success and at>=when+lag
                        changed=visible or (not done and rng.random()<.12)
                        busy=rng.random()<(.67 if not done else .28)
                        absent=rng.random()<(.36 if shift else .22)
                        ticks.append("absent" if absent else "after" if changed else "beforeBusy" if busy else "beforeIdle")
                    notification=result if arrival is not None and arrival<=380 else None
                    view.append(dict(**identity,symbols=ticks,notification=notification))
                    due=3 if waiting else max(1,(when+399)//400,rng.choice([1,2,3] if shift else [1,1,2]))
                    proof.append(dict(**identity,available=t+due,verdict=result,writes=writes,attempts=1,
                                      arrival=arrival,decision=when))
            stream.append(view);feedback.append(proof)
    return stream,feedback

def run(split):
    assert split in plan["streams"]
    frozen=None
    if split!="pilot":
        frozen=sha("seal.json")
        for f,h in json.loads((root/"seal.json").read_bytes())["files"].items():assert sha(f)==h,f
    views=[];evidence=[]
    for n in range(plan["streams"][split]):
        v,y=group(split,n);views.append(v);evidence.append(y)
    for name,records in [("inputs",views),("audit",evidence)]:
        raw=pack(dict(name=split,seal=frozen,records=records))
        dst=root/(split+"-"+name+".json.gz")
        if dst.exists():assert gzip.decompress(dst.read_bytes())==raw
        else:
            with dst.open("xb") as f:f.write(gzip.compress(raw,mtime=0))
    print(split,len(views),Counter(event["verdict"] for series in evidence for batch in series for event in batch))

if __name__=="__main__":
    for split in sys.argv[1:]:run(split)
