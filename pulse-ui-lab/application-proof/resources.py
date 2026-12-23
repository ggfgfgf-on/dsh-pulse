"""Separate resource run; process counters are not pooled with the paired timing experiment."""
import sys,os,time,threading,tempfile,statistics,psutil,collections,json
from pathlib import Path
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from office_io import office,load,write,apps,identity
from exercise import Broker,lock
from audit_office import grade,pct
def sample(p):
    with p.oneshot():
        cpu=p.cpu_times();return [round(1000*(cpu.user+cpu.system),4),round(p.memory_info().rss/1048576,3)]
def processes():
    names={"EXCEL.EXE":"excel","WINWORD.EXE":"word"};found={}
    for proc in psutil.process_iter(["name"]):
        label=names.get(str(proc.info["name"]).upper())
        if label:
            assert label not in found;found[label]=proc
    return found
def measure():
    assert not processes() and lock()==load("office-lock");runs=[];created=time.time()
    with office() as worker:
        owned=processes();assert set(owned)==set(apps) and all(p.create_time()>=created-1 for p in owned.values())
        for j in range(12):
            kind=("normal","reordered","lostAck","restartAfter")[j%4];seed=43510+j
            with tempfile.TemporaryDirectory(prefix="pulse43-app-") as d:
                b=Broker(Path(d),worker,seed,kind);begin={k:sample(p) for k,p in owned.items()};high={k:v[1] for k,v in begin.items()};stop=threading.Event()
                def poll():
                    while not stop.wait(.025):
                        for k,p in owned.items():high[k]=max(high[k],p.memory_info().rss/1048576)
                t=threading.Thread(target=poll);t.start()
                try:r=b.run()
                finally:stop.set();t.join();b.close()
                end={k:sample(p) for k,p in owned.items()};proof=grade(r);assert proof["published"]==2 and proof["status"]=="done"
                runs.append(dict(seed=seed,case=kind,task=r["duration"],cpu={k:round(end[k][0]-begin[k][0],4) for k in owned},
                    rss={k:round(max(high[k],end[k][1]),3) for k in owned}))
    return dict(count=len(runs),cases=runs,totals={app:{k:pct([r[k][app] for r in runs]) for k in ("cpu","rss")} for app in apps})
if __name__=="__main__":
    if sys.argv[1:]==["record"]:
        assert not (base/"resources.json").exists();result=measure();write("resources",result)
    else:result=load("resources")
    assert result["count"]==len(result["cases"])==12
    for a in apps:
        for k in ("cpu","rss"):assert result["totals"][a][k]==pct([v[k][a] for v in result["cases"]])
    print(result["totals"])
