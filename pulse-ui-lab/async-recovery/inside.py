"""A real Office process is already editing its staging copy when the client exits or changes intent."""
import sys,os,threading,queue,subprocess,tempfile,json,time,copy,shutil,sqlite3,uuid
from pathlib import Path
from contextlib import contextmanager
sys.path.insert(0,str(Path(__file__).resolve().parent))
from common import *
from run import Task
@contextmanager
def stage_worker():
    with tempfile.TemporaryDirectory(prefix="pulse43-app-") as folder:
        d=Path(folder);compiler=Path(os.environ["SystemRoot"])/"Microsoft.NET/Framework64/v4.0.30319/csc.exe"
        csharp=(previous/"OfficeWorker.cs").read_text(encoding="utf8")
        assert digest(csharp.encode())==load("formal-lock")["../application-proof/OfficeWorker.cs"]
        point='doc.Save();Require(doc.Saved,"not_saved");'
        assert csharp.count(point)==1
        replacement='Emit(new {inside=true});Require(Console.ReadLine()=="resume","closed");'+point
        (d/"Stage.cs").write_text(csharp.replace(point,replacement),encoding="utf8")
        exe=d/"worker.exe";subprocess.run([str(compiler),"/nologo","/codepage:65001","/optimize+","/platform:x64","/r:System.Web.Extensions.dll","/r:Microsoft.CSharp.dll","/out:"+str(exe),str(d/"Stage.cs")],check=True,timeout=18)
        p=subprocess.Popen([str(exe)],cwd=d,stdin=subprocess.PIPE,stdout=subprocess.PIPE,encoding="utf8",text=True,creationflags=subprocess.CREATE_NO_WINDOW)
        q=queue.Queue()
        def collect():
            for s in p.stdout:q.put(s)
            q.put(None)
        reader=threading.Thread(target=collect,daemon=True);reader.start()
        def receive():
            v=q.get(timeout=25);assert v,"Office ended";return json.loads(v)
        def post(s):p.stdin.write(s+"\n");p.stdin.flush()
        def apply(cmd,interrupt):
            post(json.dumps(cmd));next_state=receive();assert next_state.get("inside"),next_state
            interrupt();post("resume");out=receive();assert out["ok"];return out
        try:
            info=receive();assert info["ready"];yield d,info,apply
        finally:
            p.stdin.close()
            try:p.wait(timeout=15)
            except subprocess.TimeoutExpired:p.kill();p.wait(5)
            reader.join(timeout=2);p.stdout.close()

def inspect_event(worker,seed,condition,app):
    with tempfile.TemporaryDirectory(prefix="pulse43-app-") as d:
        task=Task(Path(d),worker,condition,seed);i=apps.index(app);stage=task.officeRoot/("candidate"+extensions[i]);doc=task.files[app]
        try:
            task.claim();task.grant(1);q=task.client.send("reserve",operation=task.op,source=task.serial());task.event("queued",q)
            assert task.db.execute("update requests set state='accepted' where token=? and state='queued'",(q["token"],)).rowcount==1
            task.event("accepted",q);shutil.copyfile(doc,stage);raw=parse(stage);r,c,m,inst=address(raw,task.key,"Note")
            master=copy.deepcopy(task.orig);expected=master[app];expected[r][c]=target(seed,1,1);expected[r][m]=token_for(q)
            def change():
                task.event("inside_app",q);assert task.serial()==q["source"]
                if condition=="worker_exit":task.restart(q)
                elif condition=="changed_source":task.mutate(app,"replacement")
                else:task.stop(q)
            result=worker[2](dict(app=app,row=r+1,col=c+1,receipt=m+1,value=expected[r][c],proof=expected[r][m],before=raw),change)
            assert result["cells"]==parse(stage)==expected;task.event("staged",q)
            if condition=="changed_source":
                assert task.serial()!=q["source"];task.event("discard",q);expected=task.mutations[0]["rows"];master[app]=expected;outcome="conflict"
            elif condition=="stop_before_publish":
                assert task.generation!=q["epoch"];task.event("discard",q);master=task.orig;outcome="stopped"
            else:
                assert task.serial()==q["source"];os.replace(stage,doc);task.event("published",q)
                proof={**proof_fields(q),"instance":inst,"file":digest(doc.read_bytes()),"value":identity(expected),"state":"applied"}
                task.application.execute("insert into proof values(?,?)",(q["token"],json.dumps(proof)));task.event("receipt",q)
                stored=json.loads(task.application.execute("select payload from proof where token=?",(q["token"],)).fetchone()[0])
                actual=task.readback();now=actual[app];row,col,mark,instance=address(now,task.key,"Note")
                assert stored=={**proof_fields(q),"instance":instance,"file":digest(task.files[app].read_bytes()),"value":identity(now),"state":"applied"}
                assert actual==master and now[row][mark]==token_for(q) and now[row][col]==target(seed,1,1)
                task.event("settled",q);outcome="verified" if condition=="worker_exit" else "old_effect"
            assert task.readback()==master;task.decision(outcome)
            return dict(seed=seed,case=condition,app=app,status=outcome,before=task.orig,after=master,trace=task.trace,
               published=condition in ("worker_exit","stop_after_accept"),reopened=True)
        finally:task.close()
cases=["stop_before_publish","stop_after_accept","worker_exit","changed_source"]
if __name__=="__main__":
    if sys.argv[1:]==["record"]:
        assert not (base/"inside.json").exists();out=[]
        with stage_worker() as worker:
            for j in range(3):
                for app in apps:
                    for k in cases:out.append(inspect_event(worker,44410+j,k,app))
        save("inside",out)
    else:out=load("inside")
    assert len(out)==24 and len({(r["case"],r["app"],r["seed"]) for r in out})==24
    for r in out:
        by=[v["stage"] for v in r["trace"]];idx=by.index("inside_app");assert idx<by.index("staged")
        trigger={"changed_source":"external","worker_exit":"crash"}.get(r["case"],"stop");assert idx<by.index(trigger)<by.index("staged")
        assert r["published"]==("published" in by);assert ("settled" in by)==r["published"]
        if r["case"]=="stop_before_publish":assert r["before"]==r["after"]
    print(collections.Counter((v["case"],v["status"]) for v in out))
