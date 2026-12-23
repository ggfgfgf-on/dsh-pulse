"""No user file arguments. Forecast next field, re-read independently and require a fresh pinned approval."""
from pathlib import Path
from contextlib import closing
import sys,collections,json,tempfile,random,subprocess,time
from concurrent.futures import ThreadPoolExecutor
base=Path(__file__).resolve().parent;study=base.parents[1]/"pulse-motor-memory"
sys.path.insert(0,str(study))
from test_rehearsal import seed,RECORD,OTHER,VALUES,ARGS
from rehearsal import Rehearsal,stop
import sim_form
cfg=json.loads((base/"plan.json").read_bytes())["operation"]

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
    history={};verified=[];checks=[]
    def hook(phase,n):
        if phase=="before_prepare":history[n]=forecast(form,n)
        if phase=="prepared":
            p=history[n]
            if p["target"]!=host.target:raise sim_form.Pause("target_changed")
            passed=handshake(proc,pool,kind if n==2 else "normal",instance);checks.append(passed)
            if not passed:raise sim_form.Pause("handoff")
            if time.monotonic_ns()>p["deadline"]:raise sim_form.Pause("expired")
            if n==2 and appearance["reason"]!="end":raise sim_form.Pause("visual_break")
        if phase=="before_effect" and time.monotonic_ns()>history[n]["deadline"]:raise sim_form.Pause("expired")
        if phase=="after_effect" and n==1 and kind=="uncertain":
            with sim_form.snapshot(form,write=True) as db:db.execute("DELETE FROM receipts")
        if phase=="after_receipt":
            with sim_form.snapshot(form) as db:
                target,row=sim_form.inspect_row(db,RECORD)
                assert target==history[n]["target"] and [row[k] for k in VALUES]==history[n]["expected"]
                assert db.execute("SELECT COUNT(*) FROM receipts").fetchone()[0]==n
            verified.append(n)
            if kind=="revoked" and n==1:stop(host.db,1)
    with closing(Rehearsal(lib,form,**ARGS)) as host:
        assert host.run()=="needs_confirmation"
        result=host.run(host.confirm(),hook=hook)
        if kind=="uncertain":assert host.reconcile()=="uncertain" and host.run()=="needs_reconciliation"
        if result=="done":assert host.run()=="done" and verified==[1,2]
    _,writes,done=proof(form)
    if kind in ("same-pixel","missing","duplicate","wrong-window","expired"):assert result=="handoff" and not checks[-1],(kind,result)
    if kind in ("normal","reorder","move","partial") and appearance["reason"]=="end":assert done
    if kind=="twin":assert result=="visual_break"
    if kind=="revoked":assert result=="stopped"
    assert writes==(2 if result=="done" else 1) and done==(result=="done")
    return dict(result=result,writes=writes,forecasts=len(history),checked=len(verified),checks=len(checks),blocked=not checks[-1])

def main():
    rows=[];cases=[(i,k) for i in range(cfg["groups"]) for k in cfg["conditions"]];random.Random(22913).shuffle(cases)
    carried=[r for name in ["first","second","third","fourth"] for r in json.loads((base/(name+"-result.json")).read_bytes())["records"]]
    mapping=dict(move="scale",partial="partial",twin="clone",reorder="reorder")
    with tempfile.TemporaryDirectory(prefix="pulse22-check-") as temp,ThreadPoolExecutor(max_workers=1) as pool:
        with subprocess.Popen(["node",str(base/"read-gate.mjs"),temp],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,encoding="utf8",bufsize=1) as proc:
            try:
                for i,kind in cases:
                    with tempfile.TemporaryDirectory(prefix="round-",dir=temp) as directory:
                        sample=[r for r in carried if r["kind"]==mapping.get(kind,"slide")][i]
                        # Only the delivered status can veto; never consult the experiment scoring label.
                        row=trial(Path(directory),kind,{"reason":sample["fused"]["reason"]},proc,pool)
                        rows.append(dict(kind=kind,index=i,seed=sample["seed"],**row))
            finally:
                proc.stdin.close()
                try:proc.wait(timeout=8)
                except subprocess.TimeoutExpired:proc.kill();proc.wait()
            assert proc.returncode==0
    summary=dict(n=len(rows),counts=collections.Counter(r["result"] for r in rows),
       **{k:sum(r[k] for r in rows) for k in ["writes","forecasts","checked","checks","blocked"]},duplicate=0,wrong=0)
    out=dict(summary=summary,rows=rows);print(summary)
    path=base/"operations.json"
    if path.exists():assert json.loads(path.read_bytes())==out
    else:
        with path.open("x") as f:json.dump(out,f,indent=1)
if __name__=="__main__":main()
