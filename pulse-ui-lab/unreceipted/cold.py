"""Same-JPEG pair replay; no capture, live application or panel."""
from pathlib import Path
import gzip,json,sys,tempfile,time,subprocess,math,statistics,os,threading,queue,random,collections
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from office_io import digest,load,write,identity
from audit import stats
prev=base.parent/"network-recovery";old=base.parent/"temporal-events";vis=base.parents[1]/"dsh-pulse"/"visual"
spec=[(prev,"main",None),(prev,"repeat",None),(old,"final",[5,6]),(old,"extra",[15,16,18]),(old,"challenge",[19])]
def jobs():
    for folder,batch,ids in spec:
        training=json.loads((folder/(batch+"-training.json")).read_bytes())["views"];assert len(training)==2
        for m in json.loads((folder/(batch+"-capture.json")).read_bytes()):
            if (m.get("arm")!="even" if ids is None else m["index"] not in ids):continue
            path=folder/m["file"];assert path.parent==folder and path.suffix==".gz"
            raw=path.read_bytes();assert digest(raw)==m["hash"];data=json.loads(gzip.decompress(raw))
            assert (data["seed"],data["index"])==(m["seed"],m["index"]) and not data["reference"]["inputs"] and not data["reference"]["controls"]
            f=data["frames"];assert 2<=len(f)<=48 and all(0<y["acquired"]-x["acquired"]<=240 for x,y in zip(f,f[1:]))
            yield dict(file=path.name,group=batch,index=m["index"],size=m["size"],sha=m["hash"],training=identity(training)),training,data
def wire(views,data,native,gap=False):
    if native:
        def descriptor(t):
            l,u,r,b=t["box"];return " ".join(map(str,[(r-l)*t["aspect"]/1e7,(b-u)/1000,t["shade"],*t["chroma"]]))
        init="\n".join(map(descriptor,views))
    else:init=json.dumps(dict(views=views,groups=[1,1],seconds=4))
    frames=[]
    for i,row in enumerate(data["frames"]):
        timepoint=row["acquired"]-data["origin"];w,h,j=row["width"],row["height"],row["jpeg"]
        if gap and i==2:timepoint=frames[-1][0]+241
        raw=(f"{w} {h} {timepoint} {j}" if native else json.dumps(dict(width=w,height=h,at=timepoint,jpeg=j)))
        frames.append((timepoint,(raw+"\n").encode("ascii")))
        if gap and i==2:break
    return (init+"\n").encode("ascii"),frames
def process(bin,views,data,native,gap=False):
    init,frames=wire(views,data,native,gap);q=queue.Queue();exe=[str(bin)] if native else [sys.executable,"-I","-B","-u",str(vis/"scene_bank.py")]
    now=time.perf_counter;start=now();ms=lambda:round((now()-start)*1000,4)
    p=subprocess.Popen(exe,cwd=bin.parent,stdin=subprocess.PIPE,stdout=subprocess.PIPE,creationflags=subprocess.CREATE_NO_WINDOW)
    def reader():
        for line in p.stdout:q.put(line.strip())
        q.put(None)
    def submit(line):
        p.stdin.write(line);p.stdin.flush();ans=q.get(timeout=6);assert ans is not None;return ans
    thread=threading.Thread(target=reader,daemon=True);thread.start();result=[]
    try:
        assert submit(init)==b"ready";ready=ms()
        for i,(stamp,raw) in enumerate(frames):
            if i==1:time.sleep(max(0,(ready+stamp-frames[0][0]-ms())/1000))
            begin=ms();line=submit(raw)
            if native:
                stop=line==b"stop";boxes=[] if stop else [None if r==b"-" else list(map(int,r.split(b","))) for r in line.split()]
            else:
                msg=json.loads(line);stop=msg["status"]=="stopped";boxes=[s["region"] for s in msg["targets"]]
            result.append([begin,ms(),boxes]);assert stop==(gap and i==2),(i,line[:120]);assert stop or len(boxes)==2
        p.stdin.close();assert p.wait(5)==0
    finally:
        if p.poll() is None:p.kill();p.wait(4)
        thread.join(1);p.stdout.close();p.stdin.close()
    assert result[0][2]==[None,None]
    if gap:assert result[-1][2]==[]
    return dict(ready=ready,frames=result)
def label(actors):
    if len(actors)>2:return "competition"
    if len(actors)<2:return "absent"
    if any(not a["original"] for a in actors):return "replacement"
    if any(a["partial"] for a in actors):return "partial"
    return "clear"
def evaluate(data,run):
    marks=data["reference"]["marks"];seq=dict(data["paints"]);ticks=run["frames"];assert ticks[0][0]>=run["ready"]>0
    previous=0;timeline=[];first=None
    for i,(frame,(a,b,boxes)) in enumerate(zip(data["frames"],ticks,strict=True)):
        assert b>a>=previous;previous=b;assert frame["ordinal"]==i+1 and len(boxes)==2
        mark=seq[frame["acquired"]];assert mark>=0 and marks[mark]["serial"]==mark
        actors=marks[mark]["actors"];key=label(actors);by={x["slot"]:x for x in actors};pair=all(boxes);status="none"
        if pair:
            status="unsafe"
            if key=="clear":
                status="hit";errors=[]
                for j,(l,u,r,d) in enumerate(boxes,1):
                    assert 0<=l<r<=1000 and 0<=u<d<=1000;actor=by[j]
                    errors.append(math.hypot(.32*(l+r)-actor["x"],.192*(u+d)-actor["y"]))
                if max(errors)>=20:status="wrong"
                elif first is None:first=b
        timeline.append([key,status])
    return dict(first=first,timeline=timeline)
def summarize(rows):
    selected={}
    for name,values in (("cold",rows[:24]),("stress",rows[24:]),("all",rows)):
        measures={}
        for arm in ("python","native"):
            runs=[x[arm] for x in values];first=[r["first"] for r in runs if r["first"] is not None];tasks=[t for r in runs for t in r["timeline"]]
            counts={k:{v:sum(x==[k,v] for x in tasks) for v in ("none","hit","unsafe","wrong")} for k in sorted({x[0] for x in tasks})}
            measures[arm]=dict(n=len(runs),ready=stats([r["ready"] for r in runs]),first=stats(first) if first else None,firsts=len(first),under=sum(t<=100 for t in first),
                tick=stats([b-a for r in runs for a,b,_ in r["frames"]]),frames=len(tasks),counts=counts)
        dif=[r["native"]["first"]-r["python"]["first"] for r in values if all(r[k]["first"] is not None for k in ("native","python"))]
        rng=random.Random(47311);resampled=sorted(statistics.mean(rng.choices(dif,k=len(dif))) for _ in range(5000)) if dif else []
        selected[name]={**measures,"paired":len(dif),"faster":sum(d<0 for d in dif),"delta":[round(x,2) for x in [statistics.mean(dif),resampled[124],resampled[4874]]] if dif else []}
    return selected
def execute(record):
    files=[base/"FixedViews.cs",base/"VISUAL.zh.md",base/"cold.py",*[vis/n for n in ("scene_bank.py","view_bank.py","live_follow.py","fluid_patch.py")]]
    sources={p.name:digest(p.read_bytes()) for p in files};results=[];checks=[]
    if not record:
        stored=load("visual");assert sources==stored["sources"];build=stored["build"];checks=stored["gap"]
    with tempfile.TemporaryDirectory(prefix="pulse47-cold-") as tmp:
        bin=Path(tmp)/"views.exe"
        if record:
            csc=Path(os.environ["SystemRoot"])/"Microsoft.NET/Framework64/v4.0.30319/csc.exe";t=time.perf_counter()
            subprocess.run([str(csc),"/nologo","/optimize+","/platform:x64","/r:System.Drawing.dll","/out:"+str(bin),str(base/"FixedViews.cs")],cwd=tmp,check=True,timeout=15);build=round((time.perf_counter()-t)*1000,3)
        for i,(meta,views,r) in enumerate(jobs()):
            row=dict(**meta,order=["python","native"] if i%2 else ["native","python"])
            for arm in row["order"]:
                run=process(bin,views,r,arm=="native") if record else stored["rows"][i][arm]
                row[arm]={**run,**evaluate(r,run)}
                if record and i in (0,12,24,35):checks.append(dict(file=meta["file"],arm=arm,**process(bin,views,r,arm=="native",True)))
            assert row["native"]["timeline"] and [q[0] for q in row["native"]["timeline"]]==[q[0] for q in row["python"]["timeline"]]
            results.append(row)
            if record:print(i+1,row["file"],*[row[a]["first"] for a in ("python","native")],flush=True)
    assert len(results)==36 and len(checks)==8 and all(c["frames"][-1][2]==[] for c in checks)
    report=summarize(results);out=dict(sources=sources,build=build,gap=checks,report=report,rows=results)
    if record:assert not (base/"visual.json").exists()
    write("visual",out);print(report["cold"],report["stress"])
if __name__=="__main__":execute(sys.argv[1:]==["record"])
