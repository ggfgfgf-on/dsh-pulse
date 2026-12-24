"""Exercise only fresh Office fixtures. The supervisor never hands a saved reply to a restarted worker."""
import hashlib, json, os, queue, runpy, sqlite3, subprocess, sys, tempfile, threading, time
from contextlib import closing, contextmanager
from pathlib import Path

if not __debug__: raise SystemExit("Keep assertions enabled")
HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]
OFFICE=runpy.run_path(str(HERE.parent/"save-gap"/"office.py"))
xml=OFFICE["xml"]
FILES=["authoring/"+s for s in ("file-witness.js","recover-document.js","handoff.js","handoff-ledger.js","save-guard.js","sense/structured.js")]
FILES += ["experiments/save-gap/GapOffice.cs","experiments/save-gap/office.py","experiments/flow/office.py","package-lock.json"]
FILES += ["experiments/dual-recovery/"+s for s in ("worker.mjs","run.py","PROTOCOL.zh.md")]
def pins(): return {k:hashlib.sha256((ROOT/k).read_bytes()).hexdigest() for k in FILES}

class Role:
    def __init__(self,path,role):
        self.child=subprocess.Popen(["node","--no-warnings",str(HERE/"worker.mjs"),role],cwd=path,
            stdin=subprocess.PIPE,stdout=subprocess.PIPE,encoding="utf-8",creationflags=subprocess.CREATE_NO_WINDOW)
        self.lines=queue.Queue()
        def collect():
            for line in self.child.stdout:self.lines.put(line)
            self.lines.put(None)
        self.reader=threading.Thread(target=collect,daemon=True);self.reader.start()
        self.role=role
    def read(self):
        line=self.lines.get(timeout=15);assert line,"fixture role exited early"
        return json.loads(line)
    def call(self,**args):
        print(json.dumps(args,separators=(",",":")),file=self.child.stdin,flush=True)
        return self.read()
    def close(self):
        if self.child.poll() is None:self.child.kill()
        self.child.wait(8);self.child.stdin.close();self.reader.join(3);self.child.stdout.close()

@contextmanager
def workers(storage):
    roles=[]
    try:
        for name in ("controller","witness"):
            agent=Role(storage,name);roles.append(agent)
            assert agent.read()==dict(started=name,pid=agent.child.pid)
        yield roles
        for agent in roles:
            if agent.child.poll() is None:
                assert agent.call(kind="quit")=={"ok":True}
                agent.child.stdin.close();assert agent.child.wait(8)==0
    finally:
        for agent in roles:agent.close()

def disk_state(storage):
    def read(name,sql):
        with closing(sqlite3.connect((storage/name).as_uri()+"?mode=ro",uri=True)) as db:
            assert db.execute("PRAGMA integrity_check").fetchone()==("ok",)
            row,=db.execute(sql).fetchall();return row
    ctrl=read("controller.sqlite","SELECT state,step,attempt FROM handoff_intent")
    state=read("document-witness.sqlite","SELECT state,proof IS NOT NULL FROM entries")
    assert ctrl[1:]==(1,1)
    return dict(controller=ctrl[0],witness=state[0],sealed=bool(state[1]))

def snapshot(doc,grid,rev):
    fields=[dict(zip(grid[0],r)) for r in grid[1:]]
    def view(name):
        rows=[]
        for r in fields:
            value=r["value"] if name==doc else ("saved2" if r["key"]=="K2" and name=="right" else "old"+r["key"][-1])
            rows.append(dict(key=r["key"],instance=r["instance"],value=value))
        return dict(binding=dict(instance=name,version="1",context="safe"),rows=rows,revision=rev if name==doc else 1)
    return dict(left=view("left"),right=view("right"),target=view(doc))

def trial(root,native,app,layout,case):
    started=time.perf_counter();trace=[]
    def mark(phase,**kw):trace.append(dict(phase=phase,ms=round((time.perf_counter()-started)*1000,3),**kw))
    initial=native(app+layout);serial=initial["serial"];before=initial["created"]
    ext=".xlsx" if app=="excel" else ".docx"
    path=root/f"sample{serial}{ext}";alias=root/f"alias{serial}{ext}";renamed=root/f"rename{serial}{ext}"
    storage=root/f"dual-{serial}";storage.mkdir()
    assert before==xml(path) and not alias.exists() and not renamed.exists()
    initial_stat=path.stat()
    with workers(storage) as pair:
        controller,service=pair;old_ids={x.child.pid for x in pair}
        meta=service.call(kind="enroll",name=path.name);doc=meta["instance"]
        job=dict(scope="fixture",operation="transfer",owner=7,tables=snapshot(doc,before,1))
        intent=dict(scope="fixture",operation="transfer",owner=7,step=1,attempt=1,revision=1,
                    binding=job["tables"]["target"]["binding"],key="K2",instance="R2",before="old2",wanted="saved2")
        msg=controller.call(kind="issue",job=job)
        prompts=0
        for _ in range(6):
            if msg["kind"]=="read":
                assert service.call(kind="identify",name=path.name)==meta
                msg=controller.call(owner=7,tables=snapshot(doc,xml(path),1))
            elif msg["kind"]=="approve":
                assert msg["value"]==intent and not prompts;prompts+=1
                print("true",file=controller.child.stdin,flush=True);msg=controller.read()
            else:break
        assert prompts==1 and msg=={"kind":"dispatch","value":intent}
        assert service.call(kind="reserve",name=path.name,i=intent)=={"reserved":True}
        mark("reserved")
        response=native("save");after=xml(path)
        r,c=response["row"]-1,response["column"]-1
        diff=[(u,v) for u in range(5) for v in range(5) if before[u][v]!=after[u][v]]
        assert diff==[(r,c)] and after[r][c]=="saved2"
        mark("saved",row=r+1,column=c+1,changedObject=not os.path.samestat(initial_stat,path.stat()))
        if case!="lost":
            assert service.call(kind="seal",name=path.name,response=response)=={"sealed":True}
        del response
        if case=="published":assert service.call(kind="publish",name=path.name,i=intent)=={"published":True}
        checkpoint=disk_state(storage);mark("before-kill",**checkpoint)
        assert all(x.child.poll() is None for x in pair)
        for x in pair:x.child.kill()
        codes=[x.child.wait(8) for x in pair];assert all(c!=0 for c in codes)
        mark("both-exited",exitCodes=codes)
    assert disk_state(storage)==checkpoint
    reopened=native("read")["rows"];assert reopened==after==xml(path)
    alias.hardlink_to(path);assert alias.samefile(path)
    mark("native-reopen",sameLink=alias.samefile(path))
    with workers(storage) as pair:
        controller,service=pair
        assert not old_ids.intersection(x.child.pid for x in pair)
        mark("new-pair",fresh=True,**disk_state(storage))
        def resolve(p):return service.call(kind="identify",name=p.name)
        linked=resolve(alias)
        if "blocked" in linked:
            assert case=="lost" and linked["blocked"]=="unrecognized-file"
            assert service.call(kind="enroll",name=alias.name)=={"blocked":"unsealed-save"}
        else:assert linked["instance"]==doc
        assert alias.samefile(path) and not renamed.exists()
        alias.rename(renamed);assert renamed.samefile(path) and resolve(renamed)==linked
        # Same content, different physical file. Never replace the actual saved output.
        with alias.open("xb") as f:f.write(path.read_bytes())
        assert not alias.samefile(path) and alias.read_bytes()==path.read_bytes()
        copy=resolve(alias)
        assert copy.get("blocked") in ("path-replaced","unrecognized-file")
        mark("aliases",link=linked.get("blocked","matched"),renamed=resolve(renamed).get("blocked","matched"),
             copy=copy["blocked"],copyEqual=True,copyDistinct=True)
        if case=="takeover":assert service.call(kind="transfer",name=renamed.name,i=intent)=={"owner":8}
        other={**job,"operation":"new-job","tables":snapshot(doc,xml(renamed),2)}
        guard=controller.call(kind="renamed",job=other)
        assert guard["kind"]=="status" and guard["result"]["reason"]=="document-pending"
        mark("renamed-job",result=guard["result"])
        def recover(phase):
            msg=controller.call(kind="recover",job=job);read_count=proof_count=0
            for _ in range(11):
                if msg["kind"]=="status":break
                if msg["kind"]=="identify":
                    info=resolve(renamed);msg=controller.call(**info)
                elif msg["kind"]=="read":
                    read_count+=1
                    assert info["instance"]==doc and info["revision"]==msg["value"]
                    msg=controller.call(**snapshot(doc,xml(renamed),info["revision"]))
                elif msg["kind"]=="resolve":
                    proof_count+=1
                    proof=service.call(kind="resolve",name=renamed.name,i=intent,query=msg["value"])
                    print(json.dumps(proof),file=controller.child.stdin,flush=True);msg=controller.read()
                else:raise RuntimeError("recovery requested a new approval or dispatch")
            assert msg["kind"]=="status" and not msg["result"]["dispatched"]
            mark(phase,reads=read_count,queries=proof_count,result=msg["result"])
            return msg["result"]["status"]
        first=recover("initial-check")
        assert first==("done" if case=="published" else "pending")
        action=service.call(kind="publish",name=renamed.name,i=intent)
        if case=="takeover":assert action.get("blocked")=="binding-changed"
        elif case=="lost":assert action.get("published") is False or action.get("blocked")=="unrecognized-file"
        else:assert action=={"published":True}
        mark("release",outcome=action)
        last=recover("final-check")
        assert last==("done" if case in ("delayed","published") else "pending")
    assert xml(path)==after;mark("final",**disk_state(storage))
    return dict(serial=serial,app=app,layout=layout,case=case,initial=before,reopened=reopened,
                final=xml(path),trace=trace,approvals=prompts,dispatches=1)

def run(smoke):
    before=pins();samples=[]
    with tempfile.TemporaryDirectory(prefix="pulse-gap-") as tmp:
        root=Path(tmp)
        with OFFICE["isolated"](root) as (versions,native):
            for app in ("excel","word"):
                for layout in ("A","B"):
                    for case in (("lost","delayed") if smoke else ("lost","delayed","published","takeover")):
                        row=trial(root,native,app,layout,case);samples.append(row)
                        print(row["serial"],app,layout,case,row["trace"][6]["link"],row["trace"][-1]["controller"],flush=True)
    assert pins()==before
    return dict(schema=1,versions=versions,fixtureOnly=True,smoke=smoke,sourceHashes=before,rows=samples)

if __name__=="__main__":
    flags=sys.argv[1:]
    if os.name!="nt" or flags not in (["--isolated-office"],["--isolated-office","--smoke"],["--isolated-office","--record"]):
        raise SystemExit("Run on a Windows test machine with Excel and Word closed: --isolated-office [--smoke | --record]")
    dest=ROOT/"results/dual-recovery-dev/runs.json"
    if "--record" in flags and dest.exists():raise FileExistsError(dest.name)
    report=run("--smoke" in flags)
    if "--record" in flags:
        dest.parent.mkdir(exist_ok=True,parents=True)
        with dest.open("x",encoding="utf8",newline="\n") as f:json.dump(report,f,indent=1,allow_nan=False);f.write("\n")
    print("complete",len(report["rows"]))
