"""Collect only the existing four-lane WinForms fixture; no speech, external UI or input dispatch."""
import sys,os,subprocess,random,tempfile,base64,gzip,json
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from metrics import base,root,cfg,sha,verify
plan=cfg["window"];source=root/"pulse-dynamics/Dynamics.cs"

def schedule(name):
    rng=random.Random(plan["seeds"][name]);rows=[]
    for i in range(plan["pilot"] if name=="pilot" else plan["groups"]):
        modes=list(range(4));rng.shuffle(modes);group=[]
        for mode in modes:
            a,b=rng.randint(124,150),rng.randint(209,246)
            if name=="second":a,b=rng.randint(115,144),rng.randint(221,263)
            if rng.randrange(2):a,b=b,a
            if not mode:a=b=rng.randint(140,225)
            width=rng.randint(34,68) if name=="second" else rng.randint(42,78)
            group.append([mode,a,b,rng.randint(380,600),width,rng.randint(0,925),rng.randint(1,2000000)])
        rows.append(group)
    return rows

def collect(name,exe):
    assert name in plan["seeds"]
    path=base/(name+"-window.json.gz");assert not path.exists()
    seal=verify("window") if name!="pilot" else None
    inputs=schedule(name);commands=["go "+str(i)+" "+" ".join(str(v) for row in group for v in row) for i,group in enumerate(inputs)]
    p=subprocess.run([str(exe)],input="\n".join(commands+["quit",""]),stdout=subprocess.PIPE,
                     check=True,timeout=90,text=True,encoding="utf-8-sig")
    data=[];active=False;clock=0.
    for line in p.stdout.splitlines():
        parts=line.split();tag=parts[0]
        if tag=="READY":continue
        if tag=="T":
            assert not active and int(parts[1])==len(data);clock=float(parts[2]);active=True
            x={"frames":[],"events":[[] for _ in range(4)]};data.append(x)
        elif tag=="F":
            start,end=[round(float(a)-clock,3) for a in parts[1:3]]
            assert active and 0<=start<=end and len(base64.b64decode(parts[3],validate=True))==68
            x["frames"].append([start,end,parts[3]])
        elif tag in ("B","E"):
            lane=int(parts[1]);at=round(float(parts[2])-clock,3);events=x["events"][lane]
            if tag=="B":events.append([at,1050.])
            else:events[-1][1]=at
        elif tag=="DONE":
            assert active and len(x["frames"])>32 and min(map(len,x["events"]))>=3;active=False
        else:raise ValueError("unexpected frame protocol")
    assert not active and len(data)==len(inputs)
    record=dict(split=name,seal=seal,source=sha(source),inputs=inputs,groups=data)
    with path.open("xb") as f:f.write(gzip.compress(json.dumps(record,separators=(",",":")).encode(),mtime=0))
    print(name,len(data),sum(len(g["frames"]) for g in data),"captures",flush=True)

if __name__=="__main__":
    with tempfile.TemporaryDirectory(prefix="pulse17-raster-") as tmp:
        exe=Path(tmp)/"Series.exe";csc=Path(os.environ["SystemRoot"])/"Microsoft.NET/Framework64/v4.0.30319/csc.exe"
        subprocess.run([str(csc),"/nologo","/platform:x64","/codepage:65001","/optimize+","/r:System.Drawing.dll","/r:System.Windows.Forms.dll","/out:"+str(exe),str(source)],check=True,timeout=20)
        for name in sys.argv[1:]:collect(name,exe)
