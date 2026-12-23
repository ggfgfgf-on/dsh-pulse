"""Two real Office apps, generated inputs only. A separate broker owns publication and receipts."""
import sys,time,os,queue,json,subprocess,tempfile,shutil,threading,random,sqlite3,copy,uuid,gzip
from pathlib import Path
from contextlib import closing
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from office_io import apps,extensions,generate,parse,synthetic,office,identity,digest,load,write,root,headers,other
from controller import recipe,locate,Pause,shape,Ledger,combo,tx
cfg=load("plan")["office"]
def lock():
    files=["PROTOCOL.zh.md","plan.json","OfficeWorker.cs","office_io.py","controller.py","exercise.py","audit_office.py","../../pulse-motor-memory/ledger.py","../../pulse-motor-memory/combo.py"]
    return {p:digest((base/p).read_bytes()) for p in files}
def stamp():return time.perf_counter_ns()
def age(t):return round((stamp()-t)/1e6,5)
def coordinates(rows,key,i):
    # The broker does its own header and instance checks; never trust a proposed row number.
    h=rows[0];allowed=headers if "Key" in h else other
    if len(h)!=6 or set(h)!=set(allowed):raise Pause("layout")
    fields=[h.index(k) for k in allowed];idx,version=fields[:2]
    if len({r[idx] for r in rows[1:]})!=len(rows)-1:raise Pause("duplicate")
    hits=[n for n in range(1,len(rows)) if rows[n][idx]==key]
    if len(hits)!=1:raise Pause("missing")
    return hits[0],fields[3+i],fields[5],version
def canon(rows):
    h=rows[0];lookup=headers if "Key" in h else other
    return sorted([[row[h.index(k)] for k in lookup] for row in rows[1:]])

class Broker:
    def __init__(self,folder,worker,seed,case):
        self.path=folder;self.officeRoot,self.info,self.invoke=worker;self.seed=seed;self.case=case
        self.before,self.key=synthetic(seed,case);self.pinned=copy.deepcopy(self.before);self.initial=self.before;self.trace=[];self.start=stamp()
        self.epoch=1;self.revision=1;self.work=None;self.events=[];self.log=[];self.currentPermit=False;self.invalidated=None
        self.files=[folder/("input"+e) for e in extensions];self.store=folder/"plan.db"
        for i,app in enumerate(apps):generate(self.files[i],self.before[app])
        self.original=self.contents();assert self.original==self.before;self.src=[self.keyAt(0),self.keyAt(1)]
        self.evidence=sqlite3.connect(folder/"witness.db",isolation_level=None)
        self.evidence.execute("create table receipts(step integer primary key,token text unique,identity text,source text,process integer)")
        m=recipe(self.store);assert m["rev"]==1 and m["enabled"]
        self.journal=Ledger(self.store);self.db=self.journal.db
        self.timeline("fixture")
    def close(self):self.journal.close();self.evidence.close()
    def timeline(self,stage,step=-1,**given):
        self.trace.append(dict(phase=stage,ms=age(self.start),step=step,epoch=self.epoch,**given))
    def contents(self):return {app:parse(self.files[i]) for i,app in enumerate(apps)}
    def keyAt(self,i):return digest(self.files[i].read_bytes())
    def external(self,i,change):
        dest=self.files[i];candidate=self.path/("external"+extensions[i]);rows=parse(dest);change(rows)
        generate(candidate,rows);assert parse(candidate)==rows;os.replace(candidate,dest)
        self.events.append(dict(index=i,after=rows));self.timeline("external",i)
    def inject(self):
        case=self.case;key=self.key
        def edit(rows):
            pos,c,rc,v=coordinates(rows,key,0)
            if case=="duplicate":rows[pos%5+1][rows[0].index("Key")]=key
            elif case=="replaced":rows[pos][v]="I-alternate"
            elif case=="changed":rows[pos][c]="manual"
            elif case=="wrongSource":rows[pos][rows[0].index("Key")]="K-unknown"
        if case in ("duplicate","replaced","changed","wrongSource"):self.external(0,edit)
        if case=="reordered":
            for i in range(2):self.external(i,lambda v:v.insert(1,v.pop()))
    def bind(self):
        return dict(seed=self.seed,key=self.key,case=self.case,rev=1,generation=self.epoch,expected=self.pinned,driver=2,granted=True)
    def invalidate(self,revise=False):
        if revise:combo.revise(self.db,"cross-office",1,enable=False);self.revision=2
        else:
            with tx(self.db):
                self.epoch+=1;self.db.execute("update control set g=? where id=1",(self.epoch,))
        self.currentPermit=False;self.timeline("revoke" if revise else "stop")
    def evidence_ok(self,i,intent):
        row=self.evidence.execute("select token,identity,source from receipts where step=?",(i,)).fetchone()
        data=parse(self.files[i]);pos,c,rc,_=coordinates(data,self.key,i)
        return bool(row and row==(intent,identity(data),self.keyAt(i)) and data[pos][rc]=="P43-"+intent and data[pos][c]==f"OK-{self.seed}-{i}")
    def check_prior(self,i):
        for n in range(i):
            v=self.evidence.execute("select token from receipts where step=?",(n,)).fetchone()
            if v:
                if not self.evidence_ok(n,v[0]):return False
            elif self.case!="same":return False
        return True
    def intent(self,token,i,state):
        record=self.db.execute("select step,action,state,execution from intents where id=?",(token,)).fetchone()
        assert record and record[0]==i+1 and record[2]==state;return record
    def apply(self,packet):
        i=packet["step"];app=apps[i];token=packet["intent"];record=self.intent(token,i,"dispatching")
        self.timeline("intent",i);case=self.case;key=self.key;epoch=packet["generation"]
        if case in ("stopBefore","retarget","revision") and i==0 and epoch==1:self.invalidate(case=="revision")
        if not self.currentPermit or self.epoch!=epoch or self.revision!=packet["rev"]:
            self.timeline("blocked",i);return dict(ack="lost",outcome="revision" if case=="revision" else "stopped")
        if not self.check_prior(i):raise Pause("prior")
        assert self.work.poll() is None and packet["key"]==key and self.keyAt(i)==packet["source"]
        rows=parse(self.files[i]);pos,c,rc,ver=coordinates(rows,key,i);prior=self.pinned[app]
        assert rows==packet["before"] and canon(rows)==canon(prior) and rows[pos][ver]==f"I{i}-{self.seed}-{key[1:]}"
        assert [pos+1,c+1,rc+1]==[packet[k] for k in ("row","col","receipt")] and record[1]==packet["action"]
        desired=f"OK-{self.seed}-{i}";assert packet["value"]==desired
        if record[1]=="read":
            assert rows[pos][c]==desired and rows==packet["expected"];self.timeline("already",i);return dict(ack="ack",outcome="saved")
        intended=copy.deepcopy(rows);intended[pos][c]=desired;intended[pos][rc]="P43-"+token;assert packet["expected"]==intended
        candidate=self.officeRoot/("candidate"+extensions[i]);shutil.copyfile(self.files[i],candidate)
        command={k:packet[k] for k in ("row","col","receipt","value","before","proof")};command["app"]=app
        assert command["proof"]==intended[pos][rc];self.timeline("open",i)
        response=self.invoke(command);self.timeline("reopen",i,save=round(response["savedMs"],4),total=round(response["totalMs"],4))
        staged=parse(candidate);assert staged==response["cells"]==intended
        if case=="bystander" and i==0:
            staged[pos%5+1][c]="unexpected";bad=self.officeRoot/"changed.xlsx";generate(bad,staged);os.replace(bad,candidate)
        if parse(candidate)!=intended:
            self.timeline("bad_stage",i);return dict(ack="lost",outcome="bystander")
        if case=="stopStaged" and i==0:
            self.invalidate();self.timeline("blocked",i);return dict(ack="lost",outcome="stopped")
        if self.keyAt(i)!=packet["source"] or self.epoch!=epoch or self.revision!=packet["rev"] or not self.check_prior(i):raise Pause("changed")
        if case=="saveFailed" and i==0:
            try:
                with self.files[i].open("rb") as locked:os.replace(candidate,self.files[i])
            except PermissionError:
                self.timeline("locked",i);return dict(ack="lost",outcome="saveFailed")
            raise AssertionError("expected destination sharing violation")
        os.replace(candidate,self.files[i]);saved=self.keyAt(i);assert parse(self.files[i])==intended
        self.log.append(dict(index=i,epoch=epoch,target=key,source=packet["source"],saved=saved,token=token,rows=intended))
        self.timeline("published",i);self.currentPermit=False
        if not(case=="receiptMissing" and i==0):
            with tx(self.evidence):self.evidence.execute("insert into receipts values(?,?,?,?,?)",(i,token,identity(intended),saved,self.work.pid))
            self.timeline("witness",i)
        return dict(ack="lost" if case=="lostAck" and i==0 else "ack",outcome="saved")
    def answer(self,q):
        cmd=q["cmd"];i=q.get("step",0)
        if cmd=="read":
            self.timeline("observe",i);return dict(data=self.contents(),source=self.keyAt(i),evidence=self.check_prior(i))
        if cmd=="apply":return self.apply(q)
        if cmd=="negative":
            self.intent(q["intent"],i,"awaiting_verify")
            clean=not any(v["index"]==i for v in self.log) and self.keyAt(i)==q["version"]
            self.timeline("not_applied" if clean else "unknown",i);return {"clean":clean}
        if cmd=="verify":
            rec=self.intent(q["intent"],i,"awaiting_verify");data=parse(self.files[i]);assert identity(data)==q["digest"]
            ok=self.evidence_ok(i,q["intent"]) if rec[1]=="set_value" else data==self.pinned[apps[i]]
            self.timeline("verified" if ok else "unproven",i)
            if ok and i==0:
                if self.case=="stopBetween":self.invalidate()
                elif self.case=="afterFirst":
                    def external(rows):
                        p,c,_,_=coordinates(rows,self.key,0);rows[p][c]="manually-amended"
                    self.external(0,external)
                else:self.currentPermit=True
            return dict(data=data,ok=ok)
        assert cmd=="end";return dict(data=self.contents(),evidence=self.check_prior(2))
    def run_worker(self,task):
        self.currentPermit=task["granted"];self.timeline("start" if self.currentPermit else "denied_restart")
        worker=self.work=subprocess.Popen([sys.executable,"-I","-B",str(base/"controller.py")],stdin=subprocess.PIPE,stdout=subprocess.PIPE,cwd=self.path,text=True,encoding="utf8")
        def send(data):worker.stdin.write(json.dumps(data)+"\n");worker.stdin.flush()
        rows=queue.Queue()
        def pump():
            for line in worker.stdout:rows.put(line)
            rows.put(None)
        reader=threading.Thread(target=pump,daemon=True);reader.start();outcome=None
        try:
            send(task)
            while True:
                line=rows.get(timeout=32)
                if line is None:break
                q=json.loads(line)
                if q["cmd"]=="return":outcome=q["outcome"];break
                send(self.answer(q))
            code=worker.wait(timeout=6)
        finally:
            if worker.poll() is None:worker.kill();worker.wait(timeout=6)
            worker.stdin.close();reader.join(2);worker.stdout.close();self.currentPermit=False
        if code in (73,74):self.timeline("exit",code=code);return "crashed"
        assert code==0 and outcome is not None,(self.case,code);return outcome
    def recover(self):
        assert self.work.poll() is not None
        failed=self.db.execute("select id,step from intents where state='dispatching'").fetchall();assert len(failed)==1
        token,step=failed[0];ok=self.evidence_ok(step-1,token);self.timeline("reconciled" if ok else "unknown",step-1)
        return self.journal.reconcile(token,"verified" if ok else "unknown",worker_exited=True)
    def run(self):
        self.inject();task=self.bind();before=self.contents();phases=[];t=stamp();result=self.run_worker(task);phases.append(result)
        if self.case=="retarget":
            assert result=="stopped";self.key="K"+str(int(self.key[1:])%5+1);task=self.bind();self.timeline("new_target")
            result=self.run_worker(task);phases.append(result)
        if result=="crashed":
            status=self.recover();phases.append(status);refused=self.run_worker({**task,"granted":False});assert refused=="fresh_authorization";phases.append(refused)
            if status=="verified":result=self.run_worker(task);phases.append(result)
            else:result="uncertain";assert self.run_worker(task)=="reconcile_first"
        if result=="unverified" and self.case=="receiptMissing":assert self.run_worker(task)=="reconcile_first"
        latency=age(t);self.timeline("outcome",state=result)
        if result=="done":assert self.run_worker(task)=="already_done";self.timeline("deduplicated")
        allRows=self.contents();log=[dict(r) for r in self.db.execute("select step,state,action,ack from intents order by rowid")]
        assert not self.currentPermit;return dict(case=self.case,seed=self.seed,key=self.key,before=before,original=self.original,after=allRows,log=self.log,events=self.events,trace=self.trace,
          witnesses=self.evidence.execute("select count(*) from receipts").fetchone()[0],status=result,history=log,phases=phases,duration=latency)

if __name__=="__main__":
    pilot=sys.argv[1:]==["confirm"];assert pilot or sys.argv[1:]==["record"]
    tag="app-confirm" if pilot else "office";plan=lock();write(tag+"-lock",plan)
    work=[(43010,s) for s in ("restartSecond","retarget","afterFirst","stopStaged","saveFailed","same","receiptMissing","aliases")] if pilot else [(seed,s) for seed in cfg["seeds"] for s in cfg["cases"]+["stopStaged"]]
    if not pilot:random.Random(43122).shuffle(work)
    assert not (base/(tag+"-records.json.gz")).exists();data=[];init=stamp()
    with office() as worker:
        ready=age(init);version=worker[1]
        for seed,case in work:
            with tempfile.TemporaryDirectory(prefix="pulse43-app-") as rootdir:
                broker=Broker(Path(rootdir),worker,seed,case)
                try:r=broker.run();data.append(r);print(len(data),case,r["status"],len(r["log"]),flush=True)
                finally:broker.close()
    assert lock()==plan;blob=gzip.compress(json.dumps(data,separators=(",",":"),ensure_ascii=True).encode(),mtime=0)
    with (base/(tag+"-records.json.gz")).open("xb") as out:out.write(blob)
    write(tag+"-capture",dict(count=len(data),versions=version,sha=digest(blob),readyMs=ready,seconds=round(age(init)/1000,4),lock=identity(plan)))
