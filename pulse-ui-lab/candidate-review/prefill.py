"""No path arguments: the only execution destination is a fresh disposable simulation."""
from pathlib import Path
from contextlib import closing
import subprocess,sys,tempfile,json,collections,random
from concurrent.futures import ThreadPoolExecutor
base=Path(__file__).resolve().parent;study=base.parents[1]/"pulse-motor-memory"
sys.path[:0]=[str(base),str(study)]
from metrics import cfg,save,sha
from test_rehearsal import seed,RECORD,OTHER,VALUES,ARGS
from rehearsal import Rehearsal,stop
import combo,sim_form

def proof(file):
    with sim_form.snapshot(file) as db:
        row=db.execute("SELECT instance,note,label FROM panel WHERE record=?",(RECORD,)).fetchone()
        other=db.execute("SELECT note,label FROM panel WHERE record=?",(OTHER,)).fetchone()
        writes=db.execute("SELECT instance,field,new FROM changes ORDER BY rowid").fetchall()
        assert tuple(other)==("","")
        assert len(set(w[1] for w in writes))==len(writes) and all(w[0]==row[0] and VALUES[w[1]]==w[2] for w in writes)
        assert tuple(row)[1:]==tuple(v if any(w[1]==k for w in writes) else "" for k,v in VALUES.items()) or not writes
        return row[0],len(writes),tuple(row)[1:]==tuple(VALUES.values())

def case(folder,library,form,kind,grant,reader):
    instance=proof(form)[0]
    def observe():
        grant.stdin.write(json.dumps(dict(kind=kind,instance=instance))+"\n");grant.stdin.flush()
        line=reader.submit(grant.stdout.readline).result(timeout=10)
        if not line:raise RuntimeError("host stopped")
        row=json.loads(line);assert row["checks"] in (1,2)
        return row["status"]=="done" and row["instance"]==instance
    if kind=="noop":
        with sim_form.snapshot(form,write=True) as db:
            db.execute("DELETE FROM panel WHERE record=?",(RECORD,))
            db.execute("INSERT INTO panel(record,instance,note,label) VALUES(?,?,?,?)",(RECORD,instance,*VALUES.values()))
    original,_count,_match=proof(form)
    if not observe():
        assert kind in ("wrong-row","late-read") and proof(form)[1]==0
        return ["handoff",0,0]
    assert kind not in ("wrong-row","late-read")
    def start():return Rehearsal(library,form,**ARGS)
    def hook(stage,n):
        if kind=="stop-between" and (stage,n)==("after_receipt",1):
            with closing(combo.connect(library)) as db:stop(db,1)
        if kind=="no-receipt" and (stage,n)==("after_effect",1):
            with sim_form.snapshot(form,write=True) as db:db.execute("DELETE FROM receipts")
    with closing(start()) as task:
        if kind!="noop":assert task.run()=="needs_confirmation"
        with sim_form.snapshot(form) as db:
            target,record=sim_form.inspect_row(db,RECORD);assert target==task.target and record["instance"]==original
        if kind=="commit-exit":
            p=subprocess.run([sys.executable,"-B",str(study/"test_rehearsal.py"),str(folder),"after_effect","1","crash"],
                             timeout=12,check=False,stdout=subprocess.DEVNULL)
            assert p.returncode==73 and task.run()=="needs_reconciliation"
            assert proof(form)[1]==1 and task.reconcile()=="verified" and task.run()=="needs_confirmation"
            assert observe() and proof(form)[1]==1
        ticket=task.confirm() if kind!="noop" else None
        if kind=="stop-before":stop(task.db,1)
        if kind=="supersede":
            with closing(combo.connect(library)) as db:combo.revise(db,"job",1,enable=False)
        if kind=="replaced":
            with sim_form.snapshot(form,write=True) as db:db.execute("UPDATE panel SET instance='changed' WHERE record=?",(RECORD,))
        result=task.run(ticket,hook=hook,lose_ack_at=1 if kind=="ack-lost" else None,reject_at=1 if kind=="reject" else None)
        if result=="done":
            assert task.run()=="done"
            assert all(r["state"]=="verified" for r in task.history()) and len(task.history())==2
            if kind=="ack-lost":assert task.history()[0]["ack"]=="lost"
        if kind=="no-receipt":assert task.reconcile()=="uncertain" and task.run()=="needs_reconciliation"
        if kind=="reject":assert task.run(task.confirm())=="retry_confirmation_required"
        attempts=sum(r["attempt"] for r in task.history());assert attempts==len(task.history())
    _,writes,complete=proof(form)
    expected={"normal":("done",2),"noop":("done",0),"ack-lost":("done",2),"commit-exit":("done",2),
              "stop-before":("stopped",0),"stop-between":("stopped",1),"supersede":("superseded",0),
              "no-receipt":("uncertain",1),"replaced":("target_changed",0),"reject":("not_applied",0)}
    assert (result,writes)==expected[kind],(kind,result,writes)
    assert complete==(result=="done")
    return [result,writes,attempts]

def run():
    plan=cfg["chain"];rows=[]
    with tempfile.TemporaryDirectory(prefix="pulse17-check-") as tmp,ThreadPoolExecutor(max_workers=1) as reader:
        outer=Path(tmp);cases=[(i,k) for i in range(plan["groups"]) for k in plan["cases"]]
        random.Random(170634).shuffle(cases)
        with subprocess.Popen(["node",str(base/"read-gate.mjs"),str(outer)],stdin=subprocess.PIPE,stdout=subprocess.PIPE,
                              text=True,encoding="utf8",bufsize=1) as proc:
            try:
                for i,kind in cases:
                    with tempfile.TemporaryDirectory(prefix="round-",dir=outer) as work:
                        folder=Path(work);library,form=seed(folder)
                        proc.stdin.write(json.dumps({"select":folder.name})+"\n");proc.stdin.flush()
                        row=case(folder,library,form,kind,proc,reader);rows.append([i,kind,*row])
            finally:
                proc.stdin.close()
                try:proc.wait(timeout=6)
                except subprocess.TimeoutExpired:proc.kill();proc.wait()
            assert proc.returncode==0
    result=dict(n=len(rows),outcomes=collections.Counter(r[2] for r in rows),writes=sum(r[3] for r in rows),
                duplicate=0,foreign=0,records=rows,source={p:sha(p) for p in ("prefill.py","read-gate.mjs","../../pulse-motor-memory/rehearsal.py")})
    save("prefill.json",result);print(result["n"],result["outcomes"],result["writes"])
if __name__=="__main__":run()
