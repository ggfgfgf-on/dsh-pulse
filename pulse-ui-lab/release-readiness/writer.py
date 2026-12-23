"""Two long-lived writer processes, independent SQLite connections, controlled input only."""
import json,sqlite3,sys,tempfile,os
from pathlib import Path
location=Path.cwd().resolve();assert location.parent==Path(tempfile.gettempdir()).resolve() and location.name.startswith("pulse48-late-")
assert sys.argv[1] in ("old","new");old=sys.argv[1]=="old"
db=sqlite3.connect(location/"work.sqlite",timeout=4,isolation_level=None);db.execute("PRAGMA synchronous=FULL")
pending=None;key=None
def read():return list(db.execute("SELECT value,revision,owner FROM jobs WHERE k=?",(key,)).fetchone())
def emit(x):print(json.dumps(x,separators=(",",":")),flush=True)
emit(dict(pid=os.getpid(),ready=True))
try:
    for line in sys.stdin:
        req=json.loads(line);action=req["action"]
        if action=="close":break
        if action=="open":
            assert pending is None;key=req["key"];assert isinstance(key,int) and key>0
            if old:pending=read()
            emit(dict(snapshot=read()));continue
        assert key==req["key"]
        if action=="read":emit(dict(snapshot=read()));continue
        db.execute("BEGIN IMMEDIATE")
        try:
            if old:
                assert action=="release" and pending is not None;v,r,o=pending;mode=req["mode"];args=[key]
                sql="UPDATE jobs SET value='Ready',revision=revision+1 WHERE k=?"
                if mode in ("version","guarded"):sql+=" AND revision=? AND value=?";args.extend([r,v])
                if mode=="guarded":sql+=" AND owner=?";args.append(o)
                assert mode in ("plain","version","guarded");count=db.execute(sql,args).rowcount;pending=None
            elif action=="handover":count=db.execute("UPDATE jobs SET owner=owner+1 WHERE k=?",(key,)).rowcount
            elif action=="edit":
                v=req["value"];assert v in ("Revised","Ready");count=db.execute("UPDATE jobs SET value=?,revision=revision+1 WHERE k=?",(v,key)).rowcount
            else:raise ValueError(action)
            db.commit()
        except BaseException:db.rollback();raise
        emit(dict(count=count,snapshot=read()))
finally:db.close()
