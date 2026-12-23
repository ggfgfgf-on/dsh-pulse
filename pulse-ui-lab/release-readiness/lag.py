"""Controlled late effects. The decision process receives only business observations and decision context."""
from pathlib import Path
import sys,subprocess,tempfile,os,queue,threading,sqlite3,random,contextlib,time,shutil,json
sys.path.insert(0,str(Path(__file__).resolve().parent))
from package_review import root,load,sha,store
cfg=load("late-plan")
def pin():
    return {n:sha((root/n).read_bytes()) for n in ("late-plan.json","LATE.zh.md","lag.py","writer.py","judge.mjs","late_audit.py","../../dsh-pulse/authoring/outcome-preview.js")}
class Child:
    def __init__(self,d,role):
        exe=[shutil.which("node"),str(root/"judge.mjs")] if role=="decision" else [sys.executable,"-I","-B",str(root/"writer.py"),role]
        self.p=subprocess.Popen(exe,cwd=d,stdin=subprocess.PIPE,stdout=subprocess.PIPE,creationflags=subprocess.CREATE_NO_WINDOW,text=True,encoding="utf8");self.q=queue.Queue()
        def pump():
            for line in self.p.stdout:self.q.put(line)
            self.q.put(None)
        self.t=threading.Thread(target=pump,daemon=True);self.t.start();v=self.recv();assert v["ready"];self.pid=v["pid"]
    def recv(self):
        line=self.q.get(timeout=8);assert line,"Child disconnected";return json.loads(line)
    def call(self,action,**kw):
        self.p.stdin.write(json.dumps(dict(action=action,**kw))+"\n");self.p.stdin.flush();return self.recv()
    def close(self):
        if self.p.poll() is None:self.p.stdin.close()
        try:self.p.wait(5)
        except subprocess.TimeoutExpired:self.p.kill();self.p.wait(5);raise
        self.t.join(2);self.p.stdout.close();assert self.p.returncode==0
def execute(conn,old,new,judge,key,mode,k,seed):
    title,phase,signal,choice=cfg["cases"][k];trace=[];begin=time.perf_counter();revision=seed%11+1;owner=seed%7+1
    def snap():return list(conn.execute("SELECT value,revision,owner FROM jobs WHERE k=?",(key,)).fetchone())
    conn.execute("INSERT INTO jobs VALUES(?,?,?,?)",(key,"Draft",revision,owner));initial=snap()
    def event(who,action,**args):
        res=who.call(action,key=key,**args);actual=snap();assert actual==res["snapshot"]
        trace.append(dict(actor="old" if who==old else "new",step=action,snapshot=actual,count=res.get("count"),ms=round((time.perf_counter()-begin)*1000,4)));return actual
    event(old,"open");event(new,"open");early=phase in ("early","edit","aba","switch")
    def commit():return event(old,"release",mode=mode)
    if early:commit()
    event(new,"handover")
    if phase in ("after","same"):event(new,"edit",value="Ready" if phase=="same" else "Revised")
    if not early and phase!="during":commit()
    seen=event(new,"read")
    if phase=="during":commit()
    disk=snap();session="current"
    def sample(view,second):
        return dict(session=session,id="row"+str(key),observed=view[0],file=second[0] if second else None,signal=signal,revision=None if mode=="plain" else view[1])
    projection=sample(seen,disk if phase!="missing" else None);q=judge.call("review",**projection,settled=early);answer=q["status"];out=None;again=None
    if q["canOffer"]:
        if phase in ("edit","aba"):event(new,"edit",value="Revised")
        if phase=="aba":event(new,"edit",value="Ready")
        if phase=="switch":event(new,"handover");session="next"
        fresh=event(new,"read");current=sample(fresh,snap());out=judge.call("choice",**current,choice=choice);answer=out["status"]
        again=judge.call("choice",**current,choice=choice);assert again["status"]=="expired"
    return dict(case=k,seed=seed,mode=mode,first=initial,trace=trace,final=snap(),projection=projection,review=q,choice=out,replay=again,status=answer)
def run():
    assert not (root/"late-records.json").exists();before=pin();scheduled=[(m,k,s) for m in cfg["variants"] for k in cfg["cases"] for s in cfg["seeds"]];random.Random(48119).shuffle(scheduled)
    with tempfile.TemporaryDirectory(prefix="pulse48-late-") as d,contextlib.ExitStack() as stack:
        c=stack.enter_context(contextlib.closing(sqlite3.connect(Path(d)/"work.sqlite",isolation_level=None)));c.execute("PRAGMA journal_mode=WAL")
        c.execute("CREATE TABLE jobs(k INTEGER PRIMARY KEY,value TEXT,revision INTEGER,owner INTEGER)");c.execute("INSERT INTO jobs VALUES(-1,'unchanged',1,1)")
        children=[]
        for role in ("old","new","decision"):
            child=Child(d,role);stack.callback(child.close);children.append(child)
        assert len({os.getpid(),*(w.pid for w in children)})==4
        records=[execute(c,*children,i+1,*q) for i,q in enumerate(scheduled)]
        assert c.execute("SELECT * FROM jobs ORDER BY k").fetchall()==[(-1,"unchanged",1,1)]+[(i+1,*v["final"]) for i,v in enumerate(records)]
    assert before==pin();store("late-records",dict(locks=before,rows=records,distinctProcesses=4,unrelatedChanges=0));print(len(records))
if __name__=="__main__":run()
