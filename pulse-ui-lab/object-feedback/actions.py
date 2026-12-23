"""No user file arguments. Forecast next field, re-read independently and require a fresh pinned approval."""
from pathlib import Path
from contextlib import closing
import sys,collections,json,tempfile,random,subprocess,time
from concurrent.futures import ThreadPoolExecutor
base=Path(__file__).resolve().parent;study=base.parents[1]/"pulse-motor-memory"
sys.path.insert(0,str(study))
from test_rehearsal import seed,RECORD,OTHER,VALUES,ARGS
from rehearsal import Rehearsal,stop
import sim_form,combo
cfg=json.loads((base/"plan.json").read_bytes())["action"]

def proof(file):
    with sim_form.snapshot(file) as db:
        row=db.execute("SELECT instance,note,label FROM panel WHERE record=?",(RECORD,)).fetchone()
        other=db.execute("SELECT note,label FROM panel WHERE record=?",(OTHER,)).fetchone()
        writes=db.execute("SELECT instance,field,new FROM changes ORDER BY rowid").fetchall()
        assert tuple(other)==("","")
        assert len(set(w[1] for w in writes))==len(writes) and all(w[0]==row[0] and VALUES[w[1]]==w[2] for w in writes)
        assert tuple(row)[1:]==tuple(v if any(w[1]==k for w in writes) else "" for k,v in VALUES.items()) or not writes
        return row[0],len(writes),tuple(row)[1:]==tuple(VALUES.values())

def handshake(proc,pool,kind,instance):
    proc.stdin.write(json.dumps(dict(kind=kind,instance=instance))+"\n");proc.stdin.flush()
    reply=pool.submit(proc.stdout.readline).result(timeout=9)
    if not reply:raise RuntimeError("host stopped")
    data=json.loads(reply);assert 1<=data["checks"]<=2
    return data["status"]=="done" and data["instance"]==instance

def forecast(file,step):
    with sim_form.snapshot(file) as db:
        target,row=sim_form.inspect_row(db,RECORD);before=[row[k] for k in VALUES]
        expected=before.copy();expected[step-1]=list(VALUES.values())[step-1]
        return dict(target=target,old=before,expected=expected,deadline=time.monotonic_ns()+1_600_000_000)

def trial(folder,kind,appearance,proc,pool):
    lib,form=seed(folder);instance=proof(form)[0]
    proc.stdin.write(json.dumps({"select":folder.name})+"\n");proc.stdin.flush()
    if kind=="already":
        with sim_form.snapshot(form,write=True) as db:
            db.execute("DELETE FROM panel WHERE record=?",(RECORD,))
            db.execute("INSERT INTO panel(record,instance,note,label) VALUES(?,?,?,?)",(RECORD,instance,*VALUES.values()))
    if not handshake(proc,pool,kind,instance):
        assert kind in ("wrong-record","late") and proof(form)[1]==0;return ["handoff",0,0,0]
    assert kind not in ("wrong-record","late")
    predictions={};readback=[];passes=[]
    def verify(n):
        pred=predictions[n]
        with sim_form.snapshot(form) as db:
            target,row=sim_form.inspect_row(db,RECORD);actual=[row[k] for k in VALUES]
            if target!=pred["target"] or actual!=pred["expected"]:raise sim_form.Pause("mismatch")
            assert len(db.execute("SELECT intent FROM receipts").fetchall())>=n
        readback.append(n)
    def hook(phase,n):
        if phase=="before_prepare":
            predictions[n]=forecast(form,n)
            if kind=="forecast-expired" and n==2:predictions[n]["deadline"]=time.monotonic_ns()-1
            if kind=="id-changed" and n==2:
                with sim_form.snapshot(form,write=True) as db:db.execute("UPDATE panel SET runtime='editor.2' WHERE record=?",(RECORD,))
        if phase=="prepared":
            p=predictions[n]
            if p["target"]!=host.target:raise sim_form.Pause("target_changed")
            if not handshake(proc,pool,kind,instance):raise sim_form.Pause("handoff")
            if time.monotonic_ns()>p["deadline"]:raise sim_form.Pause("expired")
            if n==2 and appearance["state"]!="consistent":raise sim_form.Pause("visual_break")
            passes.append(n)
        if phase=="before_effect" and time.monotonic_ns()>predictions[n]["deadline"]:raise sim_form.Pause("expired")
        if phase=="after_effect" and n==1 and kind=="missing-receipt":
            with sim_form.snapshot(form,write=True) as db:db.execute("DELETE FROM receipts")
        if phase=="after_receipt":
            verify(n)
            if n==1 and kind=="stop-between":stop(host.db,1)
    with closing(Rehearsal(lib,form,**ARGS)) as host:
        if kind!="already":assert host.run()=="needs_confirmation"
        if kind=="exit-after":
            predictions[1]=forecast(form,1)
            child=subprocess.run([sys.executable,"-B",str(study/"test_rehearsal.py"),str(folder),"after_effect","1","crash"],timeout=12,stdout=subprocess.DEVNULL)
            assert child.returncode==73 and host.run()=="needs_reconciliation" and proof(form)[1]==1
            assert host.reconcile()=="verified";verify(1);assert host.run()=="needs_confirmation"
            assert handshake(proc,pool,kind,instance);passes.append(1)
        ticket=host.confirm() if kind!="already" else None
        if kind=="stop-before":stop(host.db,1)
        if kind=="supersede":
            with closing(combo.connect(lib)) as db:combo.revise(db,"job",1,enable=False)
        result=host.run(ticket,hook=hook,lose_ack_at=1 if kind=="lost-ack" else None,reject_at=1 if kind=="app-refuse" else None)
        if kind=="missing-receipt":assert host.reconcile()=="uncertain" and host.run()=="needs_reconciliation"
        if kind=="app-refuse":assert host.run(host.confirm())=="retry_confirmation_required"
        if kind=="lost-ack":assert host.history()[0]["ack"]=="lost"
        if result=="done":assert host.run()=="done" and readback==[1,2]
    expected={"normal":("done",2),"already":("done",0),"lost-ack":("done",2),"exit-after":("done",2),
              "stop-before":("stopped",0),"stop-between":("stopped",1),"supersede":("superseded",0),
              "missing-receipt":("uncertain",1),"app-refuse":("not_applied",0),"visual-break":("visual_break",1),
              "forecast-expired":("expired",1),"id-changed":("target_changed",1)}
    _,writes,done=proof(form);assert (result,writes)==expected[kind],(kind,result,writes)
    assert done==(result=="done") and len(readback)==len(set(readback))
    return [result,writes,len(predictions),len(readback)]

def main():
    records=[];cases=[(i,k) for i in range(cfg["groups"]) for k in cfg["cases"]];random.Random(212887).shuffle(cases)
    prior=[r for split in ["first","second"] for r in json.loads((base/(split+"-visual.json")).read_bytes())]
    safe=[r for r in prior if r["style"] in ("near","steady","relocate")]
    risk=[r for r in prior if r["style"] in ("twin","occlusion","replace")]
    with tempfile.TemporaryDirectory(prefix="pulse21-check-") as tmp,ThreadPoolExecutor(max_workers=1) as pool:
        with subprocess.Popen(["node",str(base/"read-gate.mjs"),tmp],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,encoding="utf8",bufsize=1) as proc:
            try:
                for i,kind in cases:
                    with tempfile.TemporaryDirectory(prefix="round-",dir=tmp) as directory:
                        sample=(risk if kind=="visual-break" else safe)[i]
                        assert sample["discovered"] and not sample["discovered"]["identityVerified"]
                        outcome=trial(Path(directory),kind,sample["discovered"],proc,pool)
                        records.append([i,kind,*outcome,sample["seed"]])
            finally:
                proc.stdin.close()
                try:proc.wait(timeout=8)
                except subprocess.TimeoutExpired:proc.kill();proc.wait()
            assert proc.returncode==0
    result=dict(n=len(records),cases=cfg["cases"],records=records,counts=collections.Counter(r[2] for r in records),
                writes=sum(r[3] for r in records),forecasts=sum(r[4] for r in records),checked=sum(r[5] for r in records),duplicate=0,wrong=0)
    print(result["n"],result["counts"],result["writes"],result["forecasts"],result["checked"])
    path=base/"actions.json"
    if path.exists():assert json.loads(path.read_bytes())==result
    else:
        with path.open("x") as f:json.dump(result,f,indent=1)
if __name__=="__main__":main()
