import sys,json,gzip,hashlib
from pathlib import Path
import numpy as np
base=Path(__file__).resolve().parent;cfg=json.loads((base/"plan.json").read_bytes());p=cfg["adapt"]
def measure(trial,method):
    frames=trial["schedules"][method];cues=trial["cues"];tag=trial["style"]
    assert len(frames)<=3+p["span"]//80 and frames[0][0]==0
    tracked=wrong=misled=rechecked=failures=0;acquisition=None;move=None
    last=0;credit=3;focus=trial["cell"]
    for t,end,grid,gap,chosen,count,why,missed in frames:
        credit=min(3.,credit+(t-last)/80)-1;assert credit>=-1e-8 and t<=end<t+32 and 32<=gap<=160
        last=t;rechecked+=int(count==3);failures+=int(why=="cooldown")
        if not chosen:continue
        tracked+=1;assert 1<=chosen<=16
        target=next((q[2] for q in reversed(cues) if q[0]<=t),focus)
        wrong+=int(target!=chosen-1);misled+=int(tag in ("irrelevant","blank","rival"))
        if tag=="switch" and target!=focus and chosen-1==target and move is None:
            move=t-next(q[0] for q in cues if q[2]!=focus)
        if chosen-1==target and acquisition is None:acquisition=t
    delays=[]
    for a,b,index in cues:
        d=[end-a for t,end,g,*_ in frames if a<=t and end<min(b,p["span"]) and g[index]>.40]
        delays.append(min(d,default=300))
    return dict(reads=len(frames),tracked=tracked,wrong=wrong,misled=misled,checked=rechecked,paused=failures,
        acquired=int(acquisition is not None),moved=int(move is not None),events=len(cues),timely=sum(t<=50 for t in delays),
        hits=sum(t<300 for t in delays),total=sum(delays),delays=delays)
def summarize(rows):
    sums={k:sum(s[k] for s in rows) for k in rows[0] if k!="delays"}
    sums["n"]=len(rows);sums["cost"]=round(sums["total"]/sums["events"],5) if sums["events"] else None;return sums
def compare(trial,ref,take):
    per=np.array([t["timely"]-r["timely"] for t,r in zip(trial,ref)])
    n=np.array([r["events"] for r in trial]);a=np.concatenate([r["delays"] for r in trial]);b=np.concatenate([r["delays"] for r in ref])
    return dict(gain=int(((a<=50)&(b>50)).sum()),loss=int(((b<=50)&(a>50)).sum()),difference=round(float(100*per.sum()/n.sum()),6),
      ci=np.percentile(100*per[take].sum(1)/n[take].sum(1),[2.5,97.5]).round(6).tolist())
for name,want in json.loads((base/"move-lock.json").read_bytes()).items():assert hashlib.sha256((base/name).read_bytes()).hexdigest()==want
for k in ("first","second"):
    subjects=json.loads(gzip.decompress((base/(k+"-move.json.gz")).read_bytes()));assert len(subjects)==300
    scores={arm:[measure(s,arm) for s in subjects] for arm in subjects[0]["schedules"]}
    types={};parts=[];rng=np.random.default_rng(cfg["seed"])
    for style in p["styles"]:
        ix=[i for i,s in enumerate(subjects) if s["style"]==style];parts.append(rng.choice(ix,size=(cfg["draws"],len(ix))))
        types[style]={arm:summarize([row[i] for i in ix]) for arm,row in scores.items()}
    take=np.hstack(parts);tables={a:summarize(v) for a,v in scores.items()}
    differences={a:compare(v,scores["feedback"],take) for a,v in scores.items() if a!="feedback"}
    transfers={}
    for arm in scores:
        latencies=[];n=0;wrong=0
        for s in subjects:
            if s["style"]!="switch":continue
            t=next(r[0] for r in s["cues"] if r[2]!=s["cell"])
            entries=s["schedules"][arm]
            if not any(r[0]<t and r[4]==s["cell"]+1 for r in entries):continue
            n+=1
            wrong+=sum(r[4]==s["cell"]+1 and r[0]>=t for r in entries)
            seen=next((r[0]-t for r in entries if r[4]==s["other"]+1 and r[0]>=t),None)
            if seen is not None:latencies.append(seen)
        transfers[arm]=dict(previous=n,returned=len(latencies),wrong=wrong,medianMs=float(np.median(latencies)) if latencies else None)
    ok=types["switch"]["both"]["wrong"]<types["switch"]["feedback"]["wrong"] and differences["both"]["ci"][0]>-1 and tables["both"]["misled"]<=tables["feedback"]["misled"]
    report=dict(part=k,totals=tables,by=types,contrasts=differences,transfers=transfers,passed=ok)
    path=base/(k+"-transfer.json")
    if path.exists():assert json.loads(path.read_bytes())==report
    else:
        with path.open("x") as f:json.dump(report,f,indent=2)
    print(k,transfers,differences["both"],ok)
