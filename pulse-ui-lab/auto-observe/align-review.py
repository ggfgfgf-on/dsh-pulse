"""Re-evaluate from actual selected observation instants with the original equal count."""
import hashlib,json
from pathlib import Path
import numpy as np
base=Path(__file__).resolve().parent
def read(n):return json.loads((base/n).read_bytes())
cfg=read("plan.json");arms=("fixed","event","initial","restore","aim","auto")
for file,h in read("align-lock.json")["files"].items():assert hashlib.sha256((base/file).read_bytes()).hexdigest()==h
def stats(rows,arm):
    delays=[];calls=0;boost=0;used=0
    for row in rows:
        path=row["paths"][arm];assert len(path)==13 and path[0][0]==0 and path[-1][0]==960
        assert all(32<=b[0]-a[0]<=160 for a,b in zip(path,path[1:]))
        assert all(i+1<=3+t[0]//80 for i,t in enumerate(path))
        credit=3.;previous=0
        for t,work,seen,interval,route,why,trigger in path:
            credit=min(3.,credit+(t-previous)/80)-1;previous=t;assert credit>=-1e-7
            if arm in ("auto","initial","restore","aim") and route=="event":
                assert any(received<=t and 0<=t-at<=108 and source!="mix" for at,received,source in row["inputs"])
            assert seen==any(a<=t<b for a,b in row["events"])
            calls+=1;boost+=trigger;used+=route=="event"
        delays.append([min([t+w-a for t,w,hit,*_ in path if hit and a<=t and t+w<b]+[300]) for a,b in row["events"]])
    d=np.array(delays)
    return dict(events=d.size,timely=int((d<=50).sum()),hit=int((d<300).sum()),cost=round(float(d.mean()),6),reads=calls,boost=boost,event=used),d
def compare(a,b,index):
    wins=((a<=50)&(b>50));loss=((a>50)&(b<=50));diff=wins.astype(int)-loss.astype(int)
    def summary(x):return [round(float(x.mean()),6),*np.percentile(x.mean(1)[index].mean(1),[2.5,97.5]).round(6).tolist()]
    return dict(gain=int(wins.sum()),loss=int(loss.sum()),by50pp=summary(diff*100),cost=summary(a-b))
for part in ("first","second"):
    records=read(part+"-align.json");assert len(records)==read("alignment.json")["n"]
    rows={};vals={};rng=np.random.default_rng(cfg["seed"])
    for k in arms:rows[k],vals[k]=stats(records,k)
    by={};indexes=[]
    for kind in cfg["timing"]["groups"]:
        members=[i for i,row in enumerate(records) if row["kind"]==kind]
        assert len(members)==80
        indexes.append(rng.choice(members,size=(cfg["bootstrap"],len(members))))
        by[kind]={k:stats([records[i] for i in members],k)[0] for k in arms}
    take=np.hstack(indexes)
    details={k:compare(vals["auto"],vals[k],take) for k in arms[:-1]}
    gate=all(details[k]["by50pp"][1]>0 and rows["auto"]["hit"]>=rows[k]["hit"] for k in ("fixed","initial"))
    result=dict(split=part,groups=by,arms=rows,compared=details,gate=gate)
    dest=base/(part+"-align-score.json")
    if dest.exists():assert read(dest)==result
    else:
        with dest.open("x") as f:json.dump(result,f,indent=2)
    print(part,rows,details)
