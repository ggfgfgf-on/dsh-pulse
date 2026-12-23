"""Ordinary business values only. Keep the interleaving oracle out of the decision stream."""
from pathlib import Path
import sys,os,time,copy,json,random,queue,threading,gzip,subprocess,sqlite3,uuid
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from office_io import office,generate,parse,digest,identity,load,write,extensions,apps,headers,other
plan=load("plan")
def stamp():return time.perf_counter_ns()
def elapsed(t):return round((stamp()-t)/1e6,4)
def pin():
    files=["plan.json","PROTOCOL.zh.md","OfficeWorker.cs","office_io.py","trial.py","graph.mjs","host.mjs","audit.py","../authoring/host.mjs","../../dsh-pulse/index.js","../../dsh-pulse/authoring/rules.js","../../dsh-pulse/authoring/outcome-preview.js"]
    return {f:digest((base/f).read_bytes()) for f in files}

class Channel:
    def __init__(self,path):self.path=path;self.p=None;self.start()
    def start(self):
        self.p=subprocess.Popen(["node","--no-warnings",str(base/"host.mjs")],cwd=self.path,stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,encoding="utf8",creationflags=subprocess.CREATE_NO_WINDOW)
        self.q=queue.Queue()
        def pump(p,q):
            for line in p.stdout:q.put(line)
            q.put(None)
        self.thread=threading.Thread(target=pump,args=(self.p,self.q),daemon=True);self.thread.start()
        msg=self.receive();assert msg["ready"];self.session=msg["session"]
    def receive(self):
        line=self.q.get(timeout=16);assert line,"host disconnected";message=json.loads(line)
        if "failure" in message:raise RuntimeError(message["failure"])
        return message
    def send(self,job,action,**args):
        self.p.stdin.write(json.dumps(dict(action=action,id=job,**args))+"\n");self.p.stdin.flush()
        if action!="close":return self.receive()
    def stop(self,hard=False):
        if not self.p:return
        if self.p.poll() is None:
            if hard:self.p.kill()
            else:self.send("control","close")
        self.p.stdin.close()
        try:self.p.wait(timeout=8)
        except subprocess.TimeoutExpired:self.p.kill();self.p.wait(5);raise
        self.thread.join(2);self.p.stdout.close();rc=self.p.returncode;self.p=None;assert (rc!=0 if hard else rc==0),rc
    def restart(self):
        old=self.session;self.stop(True);self.start();assert old!=self.session

def source(seed,case):
    rng=random.Random(seed);result={};k=1+seed%5;key=f"K{k}"
    for i,app in enumerate(apps):
        names=other if (seed+i)%2 else headers;order=list(range(1,6));rng.shuffle(order);order.remove(k);order.insert((seed+2*i)%5,k)
        index=list(range(6));rng.shuffle(index)
        data=[names]+[[f"K{j}",f"I{i}-{seed}-{j}","Review" if case=="conditional" and j==k else "Normal",f"N{j}",f"L{j}",f"Q{j+1}"] for j in order]
        if case in ("already","both") and (not i or case=="both"):data[order.index(k)+1][3+i]=["Ready","Checked"][i]
        result[app]=[[r[j] for j in index] for r in data]
    return result,key

def requested(seed,key,kind):
    def node(id,app,field,mode,target,needs,**options):
        return dict(id=id,app=app,record=key,instance=f"I{apps.index(app)}-{seed}-{key[1:]}",field=field,mode=mode,target=target,needs=needs,**options)
    goals=[];readOnly=kind=="inspect"
    if kind=="count":goals.append(node("count","excel","Count","increment",None,[]))
    else:goals.append(node("note","excel","Note","read" if readOnly else "set","Ready",["tag"] if kind=="reverse" else []))
    if kind!="single":goals.append(node("tag","word","Label","read" if readOnly else "set","Checked",[] if kind in ("reverse","join","inspect") else [goals[0]["id"]]))
    if kind=="join":goals.append(node("file","excel","Label","set","Filed",["note","tag"]))
    if kind=="conditional":goals.append(node("verify","word","Note","set","Reviewed",["tag"],when="Review"))
    random.Random(seed*7).shuffle(goals);return goals

class Trial:
    def __init__(self,worker,ctrl,seed,case):
        self.folder,self.env,self.invoke=worker;self.ctrl=ctrl;self.seed=seed;self.case=case;self.job=uuid.uuid4().hex
        self.files={a:self.folder/("candidate"+ext) for a,ext in zip(apps,extensions)}
        self.initial,self.key=source(seed,case);self.history=[];self.checks=[];self.changes=[];self.readings=[];self.start=stamp();self.ids=[ctrl.session]
        for app,path in self.files.items():
            temp=self.folder/(self.job+path.suffix);generate(temp,self.initial[app]);assert parse(temp)==self.initial[app];os.replace(temp,path)
        assert self.disk()==self.initial;self.goals=requested(seed,self.key,plan["cases"][case][1]);self.launched=stamp()
        self.nodes=self.call("init",goals=self.goals,before=self.initial)["nodes"];self.log("start")
    def call(self,action,**params):return self.ctrl.send(self.job,action,**params)
    def log(self,kind,node=None,**data):self.history.append(dict(event=kind,node=node,ms=elapsed(self.launched),round=len(self.ids)-1,**data))
    def disk(self):return {app:parse(path) for app,path in self.files.items()}
    def recheck(self,app,context):
        out=self.invoke(dict(app=app,action="read"));self.readings.append(dict(app=app,node=context,total=round(out["totalMs"],4),cells=out["cells"]))
        return out["cells"]
    def save(self,source,app,row,col,value,node,expected=None):
        cells=parse(self.files[app]);assert expected is None or expected==cells
        wanted=copy.deepcopy(cells);old=wanted[row][col];assert old!=value;wanted[row][col]=value
        result=self.invoke(dict(action="set",app=app,before=cells,row=row+1,col=col+1,value=value))
        checked=parse(self.files[app]);assert checked==wanted and result["cells"]==checked
        self.changes.append(dict(actor=source,app=app,node=node,row=row,col=col,old=old,value=value,grid=checked,
            save=round(result["savedMs"],4),total=round(result["totalMs"],4),appDigest=identity(result["cells"]),fileDigest=identity(checked)))
    def reboot(self,node):
        self.ctrl.restart();self.ids.append(self.ctrl.session);self.log("restart",node)
        blocked=self.call("next",files=self.disk());assert blocked==dict(result="blocked",node=node)
        self.log("blocked",node)
    def execute(self):
        k=self.case;attempt=0
        if k in ("changed","duplicate"):
            cells=self.initial["excel"];names=other if "Code" in cells[0] else headers;row=next(i for i,r in enumerate(cells) if self.key in r)
            if k=="changed":self.save("external","excel",row,cells[0].index(names[1]),"NewItem",None)
            else:self.save("external","excel",1+row%5,cells[0].index(names[0]),self.key,None)
            self.log("source_change")
        while True:
            current=self.call("next",files=self.disk());kind=current["result"]
            if kind=="skip":self.log("skip",current["node"]);continue
            if kind!="check":break
            app=current["app"];row=current["row"];col=current["col"];nid=current["node"];value=current["expected"]
            self.log("locate",nid,app=app,row=row+1,ready=current["ready"])
            before=self.recheck(app,nid);check=self.call("check",application=before,files=self.disk())
            if check["result"] in ("read","already"):self.log(check["result"],nid);continue
            assert check["result"]=="confirm";attempt+=1;assert attempt<=3
            msg=self.call("dispatch",files=self.disk(),permission=check["permission"])
            assert msg==dict(result="intent",app=app,row=row,col=col,value=value);self.log("intent",nid)
            assert self.call("dispatch",files=self.disk(),permission=check["permission"])["result"]=="denied"
            hit=attempt==(2 if k in ("partial","resume") else 1) and k in ("lost","twin","untouched","reverted","third","foreign","offline","readConflict","accept","acceptTwin","decline","stale","retarget","hold","counter","counterTwin","counterConfirm","partial","resume","previous")
            if hit and k in ("twin","acceptTwin","counterTwin"):self.save("external",app,row,col,value,nid)
            elif not (hit and k=="untouched"):self.save("host",app,row,col,value,nid,before)
            if hit:
                self.log("gap",nid);self.reboot(nid)
                if k in ("reverted","third"):self.save("external",app,row,col,current["before"] if k=="reverted" else "OtherValue",nid)
                if k=="foreign":self.save("external",app,1+row%5,col,"OtherValue",nid)
            else:self.log("reply",nid)
            seen=self.recheck(app,nid)
            if hit and k=="readConflict":self.save("external",app,row,col,"ChangedAgain",nid)
            files=self.disk()
            if hit and k=="offline":files[app]=None
            signal=("stop" if k=="hold" else "change" if k=="retarget" else "run") if hit else "run"
            outcome=self.call("diagnose",files=files,application=seen,reply=not hit,signal=signal)
            self.checks.append(dict(node=nid,sample=outcome["sample"],diagnosis=outcome["diagnosis"],app=app,application=seen,files=files))
            self.log("diagnose",nid,result=outcome["result"],reason=outcome["diagnosis"]["reason"])
            if hit:
                offer=outcome["offer"]
                if k=="counterConfirm":
                    assert not offer;assert self.call("decision",key="not-issued",choice="adopt",files=files,application=seen)["result"]=="review";self.log("increment_blocked",nid)
                if offer:
                    self.log("offer",nid)
                    if k in ("accept","acceptTwin","decline","stale","resume","previous"):
                        if k=="stale":self.save("external",app,row,col,"Updated",nid)
                        if k in ("previous","resume"):
                            self.reboot(nid)
                            assert self.call("decision",key=offer,choice="adopt",files=self.disk(),application=self.recheck(app,nid))["result"]=="denied"
                            self.log("expired",nid)
                            if k=="previous":self.call("hold");break
                            fresh=self.call("diagnose",files=self.disk(),application=self.recheck(app,nid),reply=False,signal="run")
                            assert fresh["offer"] and fresh["offer"]!=offer;offer=fresh["offer"];self.log("new_offer",nid)
                        decision="stop" if k=="decline" else "adopt"
                        q=dict(key=offer,choice=decision,files=self.disk(),application=self.recheck(app,nid));chosen=self.call("decision",**q)
                        self.log("decision",nid,choice=decision,result=chosen["result"])
                        if chosen["result"]=="adopted":
                            assert self.call("decision",**q)["result"]=="denied";self.log("used",nid);continue
                    else:self.call("hold")
                break
            if k=="lateChange" and attempt==2:
                first=self.changes[0];self.save("external",first["app"],first["row"],first["col"],"RemoteChange",nid);self.log("source_change",nid)
        summary=self.call("read");assert summary["state"]!="running";self.log("end",result=summary["state"])
        with sqlite3.connect(self.folder/"local.sqlite") as db:stored=json.loads(db.execute("select state from jobs where id=?",(self.job,)).fetchone()[0])
        db.close();assert not set(stored).intersection(("offer","permission","session","choice"))
        return dict(seed=self.seed,case=k,key=self.key,nodes=self.nodes,goals=self.goals,trace=self.history,initial=self.initial,final=self.disk(),
            edits=self.changes,checks=self.checks,readings=self.readings,stored=stored,rounds=len(self.ids)-1,status=summary["state"],ms=elapsed(self.launched))

def collect(group):
    assert group in ("pilot","formal");assert not (base/(group+"-records.json.gz")).exists()
    before=pin();seeds=plan["pilot" if group=="pilot" else "seeds"];agenda=[(s,k) for s in seeds for k in plan["cases"]]
    random.Random(47717).shuffle(agenda);data=[];begin=stamp()
    with office() as worker:
        service=Channel(worker[0]);ready=elapsed(begin)
        try:
            for i,(s,k) in enumerate(agenda):
                print(i+1,s,k,flush=True);t=Trial(worker,service,s,k);r=t.execute();data.append(r);print("  ",r["status"],len(r["edits"]),flush=True)
        finally:service.stop()
    assert before==pin();write(group+"-lock",before);b=gzip.compress(json.dumps(data,ensure_ascii=True,separators=(",",":")).encode(),mtime=0)
    with (base/(group+"-records.json.gz")).open("xb") as stream:stream.write(b)
    write(group+"-capture",dict(hash=digest(b),count=len(data),version=worker[1],startup=ready,total=elapsed(begin)))
if __name__=="__main__":collect(sys.argv[1])
