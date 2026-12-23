"""Independent consumer: queued != accepted != published != independently verified."""
import sys,queue,tempfile,threading,subprocess,random,shutil,uuid
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0,str(Path(__file__).resolve().parent))
from common import *
from control import connect,tx

class Client:
    def __init__(self,folder):
        self.proc=subprocess.Popen([sys.executable,"-I","-B",str(base/"control.py")],cwd=folder,stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,encoding="utf8",creationflags=subprocess.CREATE_NO_WINDOW)
        self.q=queue.Queue()
        def pump():
            for line in self.proc.stdout:self.q.put(line)
            self.q.put(None)
        self.thread=threading.Thread(target=pump,daemon=True);self.thread.start()
    def send(self,cmd,**args):
        self.proc.stdin.write(json.dumps(dict(cmd=cmd,**args))+"\n");self.proc.stdin.flush()
        if cmd=="exit":assert self.proc.wait(timeout=5)==74;return
        answer=self.q.get(timeout=8);assert answer is not None,(cmd,self.proc.poll());return json.loads(answer)
    def close(self):
        self.proc.stdin.close()
        try:self.proc.wait(timeout=4)
        except subprocess.TimeoutExpired:self.proc.kill();self.proc.wait(timeout=5)
        self.thread.join(timeout=2);self.proc.stdout.close()

class Task:
    def __init__(self,folder,app,case,seed):
        self.folder=folder;self.officeRoot,self.info,self.invoke=app;self.case=case;self.seed=seed
        self.duration=cfg["waitsMs"][seed%3];self.commands=[];self.mutations=[];self.trace=[];self.images=[];self.ledger=folder/"control.db";self.receipts=folder/"application.db"
        self.db=connect(self.ledger);self.application=sqlite3.connect(self.receipts,isolation_level=None)
        self.application.execute("create table proof(token text primary key,payload text not null)")
        self.start=time.perf_counter_ns();self.guard=threading.Lock();self.generation=1;self.op="a";self.client=None
        self.orig,self.key=source(seed,case);self.expected=copy.deepcopy(self.orig)
        self.files={k:folder/("input"+e) for k,e in zip(apps,extensions)}
        for a in apps:generate(self.files[a],self.orig[a])
        assert self.readback()==self.orig;self.firstKey=self.key
        self.client=Client(self.folder);self.event("initial")
    def close(self):
        if self.client:self.client.close()
        self.db.close();self.application.close()
    def event(self,phase,req=None,**extra):
        with self.guard:
            self.trace.append(dict(stage=phase,at=round((time.perf_counter_ns()-self.start)/1e6,4),g=self.generation,
                step=req["step"] if req else 0,op=req["operation"] if req else self.op,attempt=req["attempt"] if req else 0,**extra))
    def readback(self):return {app:parse(p) for app,p in self.files.items()}
    def serial(self):return identity([digest(p.read_bytes()) for p in self.files.values()])
    def claim(self):
        tokens=[destination(self.orig,self.key,i)[-1] for i in (1,2)]
        self.bound=dict(operation=self.op,scope=identity([self.key,tokens]),body=identity([self.key,self.generation,self.orig,cfg["program"]]),epoch=self.generation)
        assert self.client.send("bind",**self.bound)=="bound";self.event("bound",key=self.key)
    def grant(self,step):
        r=self.client.send("grant",operation=self.op,body=self.bound["body"],epoch=self.generation,step=step)
        assert r=="granted",r;self.event("grant",stepNo=step)
    def refuse_replay(self,req):
        other=Client(self.folder)
        try:
            assert other.send("bind",**self.bound)=="already_active"
            assert other.send("bind",**{**self.bound,"operation":"other"})=="target_busy"
            assert other.send("bind",**{**self.bound,"body":"changed"})=="binding_changed"
            assert other.send("grant",operation=self.op,body=self.bound["body"],epoch=self.generation,step=req["step"])=="granted"
            assert other.send("reserve",operation=self.op,source=req["source"])=="duplicate"
            self.event("duplicate_blocked",req)
        finally:other.close()
    def restart(self,req):
        self.client.send("exit",operation=self.op);self.client.close();self.event("crash",req)
        self.client=Client(self.folder);assert self.client.send("bind",**self.bound)=="already_active"
        assert self.client.send("reserve",operation=self.op,source=req["source"])=="needs_grant";self.event("reopen",req)
        self.refuse_replay(req)
    def stop(self,req,revision=False):
        with tx(self.db):
            self.generation+=1;self.db.execute("update control set generation=?,revision=?",(self.generation,2 if revision else 1))
        self.event("version" if revision else "stop",req)
    def mutate(self,app,mode):
        obj=self.files[app];rows=parse(obj);h=other if self.seed%2 else headers;idx=rows[0].index(h[0]);n=next(i for i,r in enumerate(rows) if r[idx]==self.key)
        if mode=="conflict":rows[n%5+1][idx]=self.key
        elif mode=="replacement":rows[n][rows[0].index(h[1])]="new-instance"
        elif mode=="drift":rows[n][rows[0].index(h[3])]="changed-elsewhere"
        else:rows[n][rows[0].index(h[4])]="branch-changed"
        changed=self.folder/("external"+obj.suffix);generate(changed,rows);os.replace(changed,obj)
        self.mutations.append(dict(app=app,reason=mode,rows=rows));self.event("external",reason=mode)
    def worker(self,req,app,grid,expected,fields,signal,resume):
        # Only the worker may save. A queued job passes one serialized acceptance fence.
        db=connect(self.ledger);w=sqlite3.connect(self.receipts,isolation_level=None)
        try:
            token=req["token"];step=req["step"];i=apps.index(app);case=self.case
            with tx(db):
                epoch,rev=db.execute("select generation,revision from control").fetchone()
                if epoch!=req["epoch"] or rev!=1:
                    db.execute("update requests set state='cancelled' where token=? and state='queued'",(token,));self.event("cancelled",req);return "cancelled"
                record=db.execute("select * from requests where token=?",(token,)).fetchone()
                assert record and all(record[k]==v for k,v in proof_fields(req).items())
                if req["source"]!=self.serial():return "stale"
                if case=="retry" and step==1 and req["attempt"]==1:
                    db.execute("update requests set state='refused' where token=?",(token,));self.event("refused",req);return "refused"
                assert db.execute("update requests set state='accepted' where token=? and state='queued'",(token,)).rowcount==1
            self.event("accepted",req);signal[0].set()
            if not resume[0].wait(8):raise TimeoutError("acceptance barrier")
            if step==1 and case in ("delayed","stopAccepted","changeAccepted","crashAccepted","expired","replay"):time.sleep(self.duration/1000)
            path=self.files[app];dest=self.officeRoot/("candidate"+path.suffix);shutil.copyfile(path,dest)
            row,col,marker=fields;cmd=dict(app=app,row=row+1,col=col+1,receipt=marker+1,value=expected[row][col],proof=expected[row][marker],before=grid)
            self.event("app_open",req);out=self.invoke(cmd);assert out["cells"]==parse(dest)==expected
            self.event("staged",req,save=round(out["savedMs"],4),total=round(out["totalMs"],4))
            if self.serial()!=req["source"]:return "stale"
            if case=="lateLock" and step==1:
                try:
                    with path.open("rb"):os.replace(dest,path)
                except PermissionError:self.event("locked",req);return "locked"
                raise AssertionError("expected sharing violation")
            os.replace(dest,path);assert parse(path)==expected
            self.images.append(dict(app=app,step=step,epoch=req["epoch"],key=self.key,token=token,rows=expected,stamp=self.serial(),digest=digest(path.read_bytes())))
            self.event("published",req);signal[1].set()
            if not resume[1].wait(8):raise TimeoutError("publication barrier")
            if case=="expired" and step==1:self.event("no_receipt",req);return "unknown"
            proof={**proof_fields(req),"instance":fields_for(grid,self.key,step),"value":identity(expected),"file":digest(path.read_bytes()),"state":"applied"}
            if case=="wrongReceipt" and step==1:proof["operation"]="other"
            with tx(w):w.execute("insert into proof values(?,?)",(token,json.dumps(proof)))
            self.event("receipt",req);return "returned"
        finally:db.close();w.close()
    def verify(self,q,after):
        row=self.application.execute("select payload from proof where token=?",(q["token"],)).fetchone()
        if not row:return False
        actual=self.readback();app=labels[q["step"]-1]
        expected={**proof_fields(q),"instance":fields_for(after[app],self.key,q["step"]),"value":identity(after[app]),"file":digest(self.files[app].read_bytes()),"state":"applied"}
        return json.loads(row[0])==expected and actual==after
    def decision(self,status):
        with tx(self.db):self.db.execute("update tasks set status=? where operation=?",(status,self.op))
        self.event(status);return status
    def emit(self,step,attempt,run):
        app=labels[step-1];rows=self.readback();before=rows[app];case=self.case;key=self.key
        try:a,r,c,m,instance=destination(rows,key,step)
        except ValueError as err:self.event("identity",reason=str(err));return "rejected"
        if rows!=self.expected or instance!=destination(self.orig,key,step)[-1]:
            self.event("identity",reason="drift");return "review" if self.images else "rejected"
        if step==2 and before[r][c]==target(self.seed,step,self.generation):
            self.event("skip",stepNo=step);self.advance(step);return "next"
        self.grant(step);q=self.client.send("reserve",operation=self.op,source=self.serial(),retry=attempt>1)
        assert isinstance(q,dict) and q["attempt"]==attempt and q["step"]==step
        self.commands.append(q);self.event("queued",q)
        if step==1 and self.generation==1:
            if case in ("stopQueue","changeQueue","priorRev"):self.stop(q,case=="priorRev")
            if case=="crashQueue":self.restart(q);self.event("queue_unknown",q);return "uncertain"
        after=copy.deepcopy(rows);after[app][r][c]=target(self.seed,step,q["epoch"]);after[app][r][m]=token_for(q)
        sent=[threading.Event() for _ in range(2)];release=[threading.Event() for _ in range(2)]
        f=run.submit(self.worker,q,app,before,after[app],(r,c,m),sent,release)
        def wait(k):
            while not sent[k].wait(.04):
                if f.done():return False
            return True
        try:
            if wait(0):
                if (step==1 and case in ("stopAccepted","changeAccepted")) or (step==2 and case=="staleAfter"):self.stop(q)
                if (case,step) in (("crashAccepted",1),("crashSecond",2),("crashThird",3)):self.restart(q)
                if case=="replay" and step==1:self.refuse_replay(q)
                release[0].set()
                if step==1 and case in ("delayed","expired"):
                    if not sent[1].wait(.02):self.event("timeout",q);self.refuse_replay(q)
                if wait(1):
                    if step==1 and case=="stopPublished":self.stop(q)
                    if step==1 and case=="crashPublished":self.restart(q)
        finally:
            for gate in release:gate.set()
        result=f.result(timeout=35)
        if result=="cancelled":return "retarget" if case=="changeQueue" else "stopped"
        if result=="refused":
            assert self.serial()==q["source"] and not self.images and not self.application.execute("select 1 from proof").fetchone()
            self.event("negative",q);return "retry"
        if result=="locked":return "rejected"
        if not self.verify(q,after):self.event("no_match",q);return "uncertain"
        self.expected=after;self.event("settled",q)
        if self.generation!=q["epoch"]:
            self.event("old_effect",q);return "review" if case=="changeAccepted" else "stopped"
        self.advance(step,q);return "next"
    def advance(self,step,q=None):
        with tx(self.db):
            if q:assert self.db.execute("update requests set state='verified' where token=? and state='accepted'",(q["token"],)).rowcount==1
            assert self.db.execute("update tasks set step=step+1 where operation=? and step=? and epoch=(select generation from control) and status='active'",(self.op,step)).rowcount==1
    def execute(self,run):
        self.claim();start=time.perf_counter_ns()
        if self.case in ("replacement","conflict"):self.mutate("excel",self.case)
        step=1;attempt=1
        while step<=3:
            outcome=self.emit(step,attempt,run)
            if outcome=="retarget":
                self.decision("superseded");self.op="b";self.key="K"+str(int(self.key[1:])%5+1);self.event("new_target",key=self.key);self.claim();continue
            if outcome=="retry":assert attempt==1;attempt+=1;continue
            if outcome!="next":break
            if step==1 and self.case in ("drift","failBranch"):self.mutate("excel" if self.case=="drift" else "word",self.case)
            attempt=1;step+=1
        if step==4:
            assert self.readback()==self.expected;outcome="completed"
        status=self.decision(outcome);elapsed=(time.perf_counter_ns()-start)/1e6
        assert self.client.send("bind",**self.bound)=="already_"+status
        if status in ("uncertain","review"):assert self.client.send("bind",**{**self.bound,"operation":"new-execution","epoch":self.generation})=="target_busy"
        proof=[json.loads(row[0]) for row in self.application.execute("select payload from proof order by rowid")]
        return dict(seed=self.seed,case=self.case,status=status,firstKey=self.firstKey,key=self.key,waitMs=self.duration,ms=round(elapsed,4),trace=self.trace,
            before=self.orig,after=self.readback(),mutations=self.mutations,requests=self.commands,published=self.images,proof=proof)

def fields_for(grid,key,step):return address(grid,key,columns[step-1])[-1]
def collect(batch):
    assert batch in ("pilot","formal");assert not (base/(batch+"-records.json.gz")).exists()
    sources=seal(["PROTOCOL.zh.md","plan.json","control.py","run.py","common.py","audit.py","../application-proof/OfficeWorker.cs","../application-proof/office_io.py","../../pulse-motor-memory/ledger.py"])
    save(batch+"-lock",sources);seeds=cfg["pilot"] if batch=="pilot" else cfg["seeds"]
    cases=[(seed,k) for seed in seeds for k in cfg["cases"]];random.Random(44111).shuffle(cases);data=[];epoch=time.monotonic()
    with office() as worker,ThreadPoolExecutor(max_workers=1,thread_name_prefix="office-executor") as executor:
        startup=time.monotonic()-epoch
        for seed,kind in cases:
            with tempfile.TemporaryDirectory(prefix="pulse43-app-") as t:
                task=Task(Path(t),worker,kind,seed)
                try:r=task.execute(executor);data.append(r);print(len(data),kind,r["status"],len(r["published"]),flush=True)
                finally:task.close()
    assert seal(sources)==sources;blob=gzip.compress(json.dumps(data,separators=(",",":"),ensure_ascii=True).encode(),mtime=0)
    with (base/(batch+"-records.json.gz")).open("xb") as f:f.write(blob)
    save(batch+"-capture",dict(count=len(data),versions=worker[1],ready=round(startup,4),seconds=round(time.monotonic()-epoch,4),sha=digest(blob),pin=identity(sources)))
if __name__=="__main__":collect(sys.argv[1])
