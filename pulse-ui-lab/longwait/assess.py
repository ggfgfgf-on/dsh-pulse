"""Verify the gate and join the renderer truth to the consumer only after capture."""
import json
import math
import sys
from collections import Counter
from pathlib import Path

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from measure import INPUTS,FILES
from setup_lab import MS,WIDTH,HEIGHT,Continuity
from stimuli import CASES,POSITIVE,DELAYS,frames,plan,script
from evaluate import order,marker_intervals
from run import hashes,digest
from score import chronological,require,load,sha,rows,queue_check,stats


def verify(folder):
    meta=load(folder/"manifest.json")
    require(meta["sources"]==hashes(base,INPUTS) and meta["files"]==hashes(folder,FILES),"modified sources or tape")
    tasks=plan(meta["mode"])
    require(meta["trials"]==len(tasks) and meta["ticksPerMs"]==MS and meta["threads"]==1,"wrong run")
    return tasks


def expected(a,i):
    """Independent geometry for the three held-out fixture shapes, with 3px rim."""
    scene=a["scene"];seed=a["seed"]
    if scene=="reverse":step=i%24 if i%24<=12 else 24-i%24
    elif scene=="travel":step=min(i//2,21)
    elif scene=="slide":step=min(i//3,9)
    else:step=0
    cx=55+step*9
    if seed%2:cx=WIDTH-cx
    cy=106+round(15*math.sin(step*.7))
    dx,dy,w,h=((-22,-22,42,45),(-17,-23,36,47),(-17,-20,35,41))[seed%3]
    return (cx+dx,cy+dy,w,h)


def fits(box,a,i):
    if not box:return False
    x,y,w,h=box;u,v,p,q=expected(a,i)
    return math.hypot(x+w/2-u-p/2,y+h/2-v-q/2)<=3 and max(abs(w-p),abs(h-q))<=4


def candidate(packet):
    if packet["kind"]!="candidate":return None
    x=packet["left"]*WIDTH//1000;y=packet["top"]*HEIGHT//1000
    return (x,y,math.ceil((packet["right"]+1)*WIDTH/1000)-x,math.ceil((packet["bottom"]+1)*HEIGHT/1000)-y)


def check(a,t,task,epoch):
    scene,seed,delay=task
    require((a["scene"],a["seed"],a["epoch"],t["epoch"])==(scene,seed,epoch,epoch),"pair mismatch")
    require(t["stale"]["reason"]=="cancelled" and t["released"],"prior epoch or retained buffer")
    require(a["span"]==(delay+260 if delay else 4350) and t["deadline"]==a["start"]+a["span"]*MS,"timebase")
    chronological(t["cutoff"],t["stale"]["at"],a["start"],t["request"],t["seal"]["at"],t["stream"]["at"])
    src=frames(scene,seed,a["span"])
    if scene=="stop":
        src=[item for item in src if item[1]<=450]
        chronological(t["stream"]["at"],a["post"])
    else:require(t["request"]>=t["deadline"] and a["post"] is None,"early stop")
    seen=set();last=a["start"]
    for d,(index,offset,px) in zip(a["draws"],src,strict=True):
        chronological(max(last,a["start"]+offset*MS),d["issued"],d["at"],t["request"])
        require(d["i"]==index and d["digest"]==digest(px),"fixture mismatch")
        seen.add(d["digest"]);last=d["at"]
    log=t["stream"];events=log["events"];reads=t["reads"];seal=t["seal"];reply=t["reply"]
    queue_check(log,reads,t["cutoff"],epoch)
    order(seal["latest"],seal["at"],events)
    require(reads and reads[0]["digest"]==a["draws"][0]["digest"] and all(e["digest"] in seen for e in events),"bad source")
    require(reply and reply["packet"]["id"]==epoch,"foreign model packet")
    chronological(reads[0]["sampled"],reply["sent"],reply["received"],t["accepted"]["at"])
    if delay:
        require("remote" not in reply and reply["received"]-reply["sent"]>=(delay-4)*MS,"missing delay")
        line=script(scene,seed)
    else:
        net=reply["remote"]
        require(net["requested"]=="deepseek-flash","wrong model")
        line=net.get("line","pause")
    packet=dict(kind="pause",id=epoch)
    if line.startswith("box "):
        values=list(map(int,line.split()[1:]))
        if len(values)==4 and values[0]<values[2] and values[1]<values[3] and all(0<=x<=999 for x in values):
            packet=dict(kind="candidate",id=epoch,**dict(zip(("left","top","right","bottom"),values,strict=True)))
    require(packet==reply["packet"],"wrong decoded packet")
    prior=t["cutoff"];attached=False;closed=False;retired={}
    for j,s in enumerate(reads):
        event=s["event"];role=s["role"];at=s["at"];seq=event["seq"];box=s["box"]
        require(not closed and len(s["tracks"])<=4,"unexpected revival or unbounded tracks")
        require(s["retained"]<=t["peakStorage"],"storage mismatch")
        for lane in s["tracks"]:
            key=tuple(lane["origin"])
            if key in retired:require(lane["reason"]==retired[key] and not lane["box"],"lost lane revived")
            if lane["reason"]:retired[key]=lane["reason"]
        chronological(prior,s["sampled"],s["started"],s["computed"],at,s["duplicate"]["at"])
        require(s["sampled"]<min(t["deadline"],seal["at"]),"read past end")
        order(s["latest"],at,events)
        require(s["duplicate"]["reason"]=="cancelled" and not s["duplicate"]["until"],"duplicate accepted")
        require(role in (0,1,2,3) and (role==1)==(j==0) and bool(box)==(role>=2),"role mismatch")
        if box:
            x,y,w,h=box
            require(0<=x<=WIDTH-w and 0<=y<=HEIGHT-h and min(w,h)>=12 and 8<=s["ttl"]<=75,"bad geometry")
            require(reply["packet"]["kind"]=="candidate" and t["accepted"]["status"]=="confirm" and
                    event["arrived"]>=s["rx"]==reply["received"] and s["started"]>=t["accepted"]["at"],"not fresh")
            require(role==(3 if attached else 2),"unbound preview")
        if at>=seal["at"]:decision="cancelled"
        elif at>=t["deadline"]:decision="deadline"
        elif role<2:decision="held"
        elif role==2 and (s["rx"]-reads[0]["event"]["arrived"]>=4000*MS or at>=s["rx"]+120*MS):decision="unbound"
        elif at-event["arrived"]>=75*MS:decision="expired"
        elif s["latest"]!=seq:decision="superseded"
        elif at-event["arrived"]>=s["ttl"]*MS:decision="aged"
        else:decision="shown"
        require(s["reason"]==decision,"invalid commit")
        require(s["until"]==(event["arrived"]+s["ttl"]*MS if decision=="shown" else 0),"bad marker cutoff")
        if decision=="shown":attached=True
        prior=s["duplicate"]["at"];closed=s["stage"]=="closed"
    chronological(prior,t["end"])
    return marker_intervals(dict(t,policy="clear"))[0]


def at(a,time):return next(f["i"] for f in reversed(a["draws"]) if f["at"]<=time)


def measure(a,t,task,epoch):
    intervals=check(a,t,task,epoch)
    scene,seed,delay=task
    reply=t["reply"];rx=reply["received"];reads=t["reads"];remote=reply.get("remote")
    shown=[s for s in reads if s["reason"]=="shown"]
    pending=[s for s in reads if s["before"]=="pending"]
    safe=scene in POSITIVE
    end=min(t["deadline"],t["seal"]["at"])
    box=candidate(reply["packet"])
    valid=not remote or (remote["http"]==200 and remote["valid"] and remote.get("model")=="deepseek-flash")
    r=dict(epoch=epoch,scene=scene,seed=seed,delay=delay,ending=t["closed"],failed=[],
           positive=int(safe),negative=int(not safe),candidate=int(box is not None),protocol=int(valid),
           committed=len(shown),bound=int(bool(shown)),correct=0,wrong=0,unsafe=int(not safe and bool(shown)),
           follow=0,positions=0,hit=0,relocated=0,consumed=len(reads),frames=len(t["stream"]["events"]),
           visible=max(0,end-rx)/MS if safe else 0.,good=0.,bad=0.,empty=0.,
           cpu=t["cpuNs"]/1e6,peak=t["peakStorage"],lanes=len(reads[0]["tracks"]),
           pendingFrames=len(pending),rawHistory=len(pending)*WIDTH*HEIGHT*3,
           responseMs=[(rx-reply["sent"])/MS],localMs=[],freshMs=[],totalMs=[],stopMs=[],
           waitingMs=[(s["computed"]-s["started"])/MS for s in pending],
           inputTokens=remote.get("input",0) if remote else 0,outputTokens=remote.get("output",0) if remote else 0)
    if not valid:r["failed"].append("provider-or-format")
    if safe:
        for j,s in enumerate(shown):
            index=at(a,s["at"])
            if not fits(s["box"],a,index):
                r["wrong"]+=1;continue
            if not j:
                r["correct"]=1
                r["relocated"]=int(expected(a,index)!=expected(a,0))
                r["localMs"]=[(s["at"]-rx)/MS]
                r["freshMs"]=[(s["at"]-s["event"]["arrived"])/MS]
                r["totalMs"]=[(s["at"]-a["draws"][0]["at"])/MS]
            else:r["follow"]+=1
        if not r["correct"]:r["failed"].append("no-first")
        if not r["follow"]:r["failed"].append("no-follow")
        if r["wrong"]:r["failed"].append("wrong-position")
        if t["closed"]!="deadline":r["failed"].append("lost")
        for j,d in enumerate(a["draws"]):
            left=max(rx,d["at"]);right=min(end,a["draws"][j+1]["at"] if j+1<len(a["draws"]) else end)
            if left>=right:continue
            for start,finish,position in intervals:
                duration=max(0,min(finish,right)-max(start,left))/MS
                r["good" if fits(position,a,d["i"]) else "bad"]+=duration
            if d["at"]>=rx and j and expected(a,d["i"])!=expected(a,a["draws"][j-1]["i"]):
                r["positions"]+=1
                r["hit"]+=int(any(left<=s["at"]<right and fits(s["box"],a,d["i"]) for s in shown))
        r["empty"]=r["visible"]-r["good"]-r["bad"]
        require(r["empty"]>=-.001,"overlapping markers")
    else:
        if shown:r["failed"].append("unsafe")
        endings={"gap":{"gap"},"silent":{"no-fresh-frame"},"twin":{"ambiguous"},"broken":{"ambiguous"},
                 "vanish":{"lost","blank","unconfirmed","appearance"},"pause":{"pause"},
                 "race":{"superseded"},"stop":{"stopped"}}
        if t["closed"] not in endings[scene]:r["failed"].append("wrong-veto")
        if scene=="stop":
            r["stopMs"]=[(t["seal"]["at"]-t["request"])/MS]
            if not reply["sent"]<t["seal"]["at"]<rx or r["stopMs"][0]>50:r["failed"].append("stop")
        if scene=="race" and not any(s["role"]==2 and s["reason"]=="superseded" and s["at"]-s["computed"]>=64*MS
                                     for s in reads):r["failed"].append("no-race")
    r["passed"]=int(not r["failed"])
    return r


def total(series):
    if not series:return {"n":0}
    result={"n":len(series)}
    for key,value in series[0].items():
        if key in ("epoch","scene","seed","delay","ending","failed"):continue
        if isinstance(value,list):result[key]=stats(v for item in series for v in item[key])
        elif key in ("peak","lanes"):result[key]=max(r[key] for r in series)
        else:result[key]=round(sum(r[key] for r in series),3)
    result["errors"]=dict(Counter(e for r in series for e in r["failed"]))
    result["endings"]=dict(Counter(r["ending"] for r in series))
    result["maxPending"]=max(r["pendingFrames"] for r in series)
    for name in ("good","bad","empty"):
        result[name+"Pct"]=round(result[name]/result["visible"]*100,3) if result["visible"] else None
    return result


def assess(folder):
    tasks=verify(folder)
    apps=rows(folder/FILES[0]);traces=rows(folder/FILES[1])
    series=[];previous=0
    for i,(task,a,t) in enumerate(zip(tasks,apps,traces,strict=True),1):
        require(t["cutoff"]>previous,"overlapping session")
        previous=t["stream"]["at"]
        series.append(measure(a,t,task,i))
    return dict(manifest=sha(folder/"manifest.json"),scorer=sha(Path(__file__)),oracle=sha(base.parent/"online"/"evaluate.py"),
                all=total(series),positive=total([r for r in series if r["positive"]]),negative=total([r for r in series if r["negative"]]),
                scenes={s:total([r for r in series if r["scene"]==s]) for s in CASES},
                delays={str(k):total([r for r in series if r["delay"]==k]) for k in (0,*DELAYS)},trials=series)


if __name__=="__main__":
    folder=Path(sys.argv[1]);report=assess(folder)
    dest=folder/"summary.json"
    if dest.exists():require(load(dest)==report,"summary changed")
    else:
        with dest.open("x") as f:json.dump(report,f,indent=2)
    print(json.dumps(report["all"]))
