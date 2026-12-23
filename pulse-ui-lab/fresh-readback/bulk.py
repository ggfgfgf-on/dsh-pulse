"""A registered laboratory reader: Office COM and XML are not an operation journal."""
from pathlib import Path
import itertools,sys,subprocess,tempfile,queue,threading,json,time,copy,os,random,shutil
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from table_io import office,generate,parse,digest,identity,headers,apps,extensions
def load(name):return json.loads((base/(name+".json")).read_bytes())
def pins():
    names=["bulk.py","bulk-host.mjs","bulk-plan.json","host.mjs","table_io.py","TableWorker.cs","BULK.zh.md",*["../../dsh-pulse-github/"+f for f in load("bulk-plan")["files"]]]
    return {n:digest((base/n).read_bytes()) for n in names}
class Bridge:
    def __init__(self,folder):
        self.p=subprocess.Popen([shutil.which("node"),str(base/"bulk-host.mjs")],cwd=folder,stdin=subprocess.PIPE,stdout=subprocess.PIPE,creationflags=subprocess.CREATE_NO_WINDOW,text=True,encoding="utf8")
        self.q=queue.Queue()
        def pump():
            for line in self.p.stdout:self.q.put(line)
            self.q.put(None)
        self.t=threading.Thread(target=pump,daemon=True);self.t.start();assert self.read()["ready"]
    def read(self):
        line=self.q.get(timeout=12);assert line;return json.loads(line)
    def send(self,item):self.p.stdin.write(json.dumps(item)+"\n");self.p.stdin.flush()
    def close(self):
        if self.p.poll() is None:self.send({"action":"close"});self.p.stdin.close()
        try:self.p.wait(timeout=8)
        except subprocess.TimeoutExpired:self.p.kill();self.p.wait(5);raise
        self.t.join(2);self.p.stdout.close();assert self.p.returncode==0
def run(seed,kind,app,channel,folder,call,order):
    idx=1+seed%5;initial=[headers]+[["K"+str(i),"B"+str(seed)+"-"+str(i),"Normal","Draft","Review","Q1"] for i in range(1,6)]
    ext=extensions[apps.index(app)];path=folder/("candidate"+ext);new=folder/("fresh"+ext);generate(new,initial);os.replace(new,path)
    assert parse(path)==initial;col=5 if kind=="counter" else 3;expected="Q2" if col==5 else "Ready"
    target=dict(key=initial[idx][0],role="row",instance=initial[idx][1]);epoch=seed%10+1
    intent=dict(operation="job"+str(seed),target=target,kind="increment" if col==5 else "set",before=initial[idx][col],wanted=expected,initialRevision=1,epoch=epoch)
    final=copy.deepcopy(initial);revision=1;actor="none";saved=None
    if kind!="unchanged":
        c=1 if kind=="substitute" else col;v="replacement" if c==1 else expected;final[idx][c]=v
        saved=call(dict(action="set",app=app,before=initial,row=idx+1,col=c+1,value=v));assert saved["cells"]==parse(path)==final
        revision+=1;actor="original" if kind in ("saved","missing") else "other"
    binding=dict(instance=app,version="v1",context="demo");arms=[];source=digest(path.read_bytes())
    for arm in order:
        assert digest(path.read_bytes())==source;reads=[];opened=False;begin=time.perf_counter()
        channel.send(dict(action="verify",path=arm,intent=intent,binding=binding))
        try:
            while True:
                q=channel.read()
                if "result" in q:break
                req=q["request"];at=time.perf_counter();protected=False;seen=None;visits=None
                if req=="begin":
                    assert arm!="reopen" and not reads;call(dict(app=app,action="begin"));opened=True
                    try:
                        with path.open("r+b"):pass
                    except PermissionError:protected=True
                    assert protected;answer=dict(opened=True)
                elif req=="end":
                    assert opened;res=call(dict(app=app,action="end"));opened=False;visits=res["visits"]
                    assert visits==sum(r["source"]=="app" for r in reads)
                    answer=dict(owner=epoch,revision=revision,unchanged=digest(path.read_bytes())==source)
                elif req=="app":
                    assert opened==(arm!="reopen");grid=call(dict(app=app,action="bulk" if arm=="bulk" else "observe" if opened else "read"))["cells"];assert grid==final;seen=identity(grid)
                    answer=dict(owner=epoch,revision=revision,items=[dict(key=row[0],instance=row[1],role="row",state=row[col]) for row in grid[1:]])
                else:
                    assert req=="file";grid=parse(path);assert grid==final;seen=identity(grid)
                    answer={} if kind=="missing" else dict(owner=epoch,revision=revision,observed=grid[idx][col],changes=None,state="unknown")
                reads.append(dict(source=req,ms=round((time.perf_counter()-at)*1000,3),grid=seen,response=answer,protected=protected,visits=visits));channel.send(answer)
            assert not opened
        finally:
            if opened:call(dict(app=app,action="end"))
        t=round((time.perf_counter()-begin)*1000,3);result=q["result"];assert q["queries"]==len(reads) and parse(path)==final and digest(path.read_bytes())==source
        message=result["text"];assert "已生效" not in message and "verify adopt" not in message and "没有写入或重发" in message,message
        arms.append(dict(path=arm,ms=t,reads=reads,result=result,source=source))
    return dict(seed=seed,case=kind,app=app,actor=actor,intent=intent,initial=initial,final=final,arms=arms)
def main(group):
    assert group in ("pilot","formal");cfg=load("bulk-plan");cases=[(s,k,a) for s in cfg["seeds" if group=="formal" else "pilot"] for k in cfg["scenarios"] for a in apps];random.Random(51237).shuffle(cases)
    before=pins();file=base/("bulk-"+group+".json");assert not file.exists();rows=[]
    with office() as (folder,info,call):
        channel=Bridge(folder)
        try:
            for seed,kind,app in cases:
                arms=list(cfg["arms"])
                order=list(itertools.permutations(arms));arms=order[(seed+list(cfg["scenarios"]).index(kind)+apps.index(app))%len(order)]
                r=run(seed,kind,app,channel,folder,call,arms);rows.append(r);print(seed,app,kind,[(v["path"],v["ms"],len(v["reads"]),v["result"]["kind"]) for v in r["arms"]],flush=True)
        finally:channel.close()
    assert before==pins()
    with file.open("x",encoding="utf8") as f:json.dump(dict(hashes=before,rows=rows,version=info),f,ensure_ascii=False,indent=1)
if __name__=="__main__":main(sys.argv[1])
