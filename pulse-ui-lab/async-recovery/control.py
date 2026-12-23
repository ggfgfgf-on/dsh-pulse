"""Per-workspace controller process. No Office COM or application handles here."""
import sys,os,json,sqlite3,uuid,tempfile
from pathlib import Path
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base.parents[1]/"pulse-motor-memory"))
from ledger import tx

def connect(path):
    db=sqlite3.connect(path,timeout=4,isolation_level=None);db.row_factory=sqlite3.Row
    db.executescript("""PRAGMA synchronous=FULL;
        CREATE TABLE IF NOT EXISTS control(k INTEGER PRIMARY KEY CHECK(k=1),generation INTEGER,revision INTEGER);
        INSERT OR IGNORE INTO control VALUES(1,1,1);
        CREATE TABLE IF NOT EXISTS tasks(operation TEXT PRIMARY KEY,scope TEXT,body TEXT,epoch INTEGER,step INTEGER,status TEXT);
        CREATE UNIQUE INDEX IF NOT EXISTS hold_target ON tasks(scope) WHERE status IN ('active','uncertain','review');
        CREATE TABLE IF NOT EXISTS requests(token TEXT PRIMARY KEY,operation TEXT,epoch INTEGER,step INTEGER,attempt INTEGER,
          scope TEXT,source TEXT,state TEXT,UNIQUE(operation,step,attempt));""")
    return db

class Controller:
    def __init__(self,folder):self.db=connect(folder/"control.db");self.grant=None
    def handle(self,q):
        op=q["operation"];cmd=q["cmd"];db=self.db
        if cmd=="exit":os._exit(74)
        with tx(db):
            gen,rev=db.execute("select generation,revision from control").fetchone()
            old=db.execute("select * from tasks where operation=?",(op,)).fetchone()
            if cmd=="bind":
                if old:
                    return "already_"+old["status"] if (old["body"],old["scope"],old["epoch"])==(q["body"],q["scope"],q["epoch"]) else "binding_changed"
                if q["epoch"]!=gen or rev!=1:return "revoked"
                try:db.execute("insert into tasks values(?,?,?,?,1,'active')",(op,q["scope"],q["body"],gen))
                except sqlite3.IntegrityError:return "target_busy"
                return "bound"
            if not old:return "unknown"
            if old["status"]!="active":return old["status"]
            if old["epoch"]!=gen or rev!=1:return "revoked"
            if cmd=="grant":
                if q["epoch"]!=gen or q["body"]!=old["body"] or q["step"]!=old["step"]:return "wrong_grant"
                self.grant=(op,gen,old["body"],old["step"]);return "granted"
            if cmd!="reserve":raise ValueError("invalid controller request")
            if self.grant!=(op,gen,old["body"],old["step"]):return "needs_grant"
            self.grant=None;step=old["step"]
            prev=db.execute("select * from requests where operation=? and step=? order by attempt desc limit 1",(op,step)).fetchone()
            if prev:
                if prev["state"]!="refused":return "duplicate"
                if prev["attempt"]>=2 or prev["source"]!=q["source"] or not q.get("retry"):return "not_retryable"
            num=2 if prev else 1;token=uuid.uuid4().hex
            db.execute("insert into requests values(?,?,?,?,?,?,?,'queued')",(token,op,gen,step,num,old["scope"],q["source"]))
            return dict(token=token,operation=op,scope=old["scope"],epoch=gen,step=step,attempt=num,source=q["source"])

if __name__=="__main__":
    folder=Path.cwd();assert folder.parent==Path(tempfile.gettempdir()).resolve() and folder.name.startswith("pulse43-app-")
    agent=Controller(folder)
    try:
        for i,line in enumerate(sys.stdin):
            assert i<96 and len(line)<4096
            print(json.dumps(agent.handle(json.loads(line))),flush=True)
    finally:agent.db.close()
