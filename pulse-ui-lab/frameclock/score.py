"""Independent replay of renderer truth, frame lineage and consumer decisions."""
import gzip
import hashlib
import json
import math
import random
import sys
from collections import deque
from pathlib import Path

base=Path(__file__).resolve().parent
sys.path.insert(0,str(base))
from fixture import WIDTH,HEIGHT,SPAN,PERIOD,SKIP,SCENES,changes,picture,schedule
from native import MS

PROFILES=("pw","wgc","both")
DYNAMIC=("move","burst","block","cover")
BYTES=WIDTH*HEIGHT*4


def require(value,why):
    if not value:
        raise ValueError(why)


def sha(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f,"sha256").hexdigest()


def load(path):
    return json.loads(path.read_text(encoding="utf8"))


def rows(path):
    return [json.loads(s) for s in path.read_text(encoding="utf8").splitlines()]


def stats(values):
    a=sorted(values)
    def q(p):
        return round(a[math.ceil(p*len(a))-1],3) if a else None
    return dict(n=len(a),p50=q(.5),p95=q(.95),p99=q(.99))


def chronological(*values):
    require(all(isinstance(v,int) and v>0 for v in values) and all(a<=b for a,b in zip(values,values[1:])),"clock order")


def verify_tape(raw,digest):
    record=raw.read(BYTES)
    require(len(record)==BYTES and hashlib.sha256(record).hexdigest()==digest,"pixel digest mismatch")


def application(app, epoch, expected):
    scene,seed=expected
    require((app["epoch"],app["scene"],app["seed"])==(epoch,scene,seed),"lost trial or seed")
    offsets=changes(scene)[:5] if scene=="stop" else changes(scene)
    require(len(app["draws"])==len(offsets),"missing render")
    last=app["start"]
    for i,(due,f) in enumerate(zip(offsets,app["draws"])):
        chronological(last,f["issued"],f["at"])
        require(f["issued"]>=app["start"]+due*MS and f["index"]==i,"invalid render schedule")
        require(f["digest"]==hashlib.sha256(picture(seed,scene,i)).hexdigest(),"fixture mismatch")
        last=f["at"]
    unique=len({f["digest"] for f in app["draws"]})
    require(unique==(1 if scene=="redraw" else len(offsets)),"stimulus not realized")


def queue_check(log,consumers,cutoff,epoch,raw=None):
    """Reconstruct the one-slot state in its native lock order; keep FIFO separate."""
    events=log["events"]
    require(log["inputs"]==0 and log["failure"]==0,"input or capture error")
    last_source=0
    last_arrival=cutoff
    for seq,e in enumerate(events,1):
        require(e["seq"]==seq and e["epoch"]==epoch,"wrong frame generation")
        chronological(cutoff,last_arrival,e["arrived"],e["ready"],log["at"])
        require(e["source"]>last_source and cutoff<=e["source"]<=e["arrived"]+50*MS,"invalid system timestamp")
        last_source=e["source"]
        last_arrival=e["arrived"]
        if raw is not None:
            verify_tape(raw,e["digest"])
    latest=None
    fifo=deque()
    replaced=cursor=delivered=0
    replay=[]
    for r in consumers+[None]:
        sample=log["at"] if r is None else r["sampled"]
        while cursor<len(events) and events[cursor]["ready"]<=sample:
            e=events[cursor]
            if r and e["ready"]==sample and (not r["event"] or e["seq"]>r["event"]["seq"]):
                break  # equal QPC ticks are ordered by the delivered sequence number
            replaced+=int(latest is not None)
            require(e["replaced"]==replaced,"unrecorded replacement")
            latest=e
            fifo.append(e)
            cursor+=1
        if r is None:
            break
        replay.append(fifo.popleft() if fifo else None)
        if latest is None:
            require(r["event"] is None and r["digest"] is None,"repeated empty read")
        else:
            require(r["event"] is not None and {**r["event"],"digest":r["digest"]}==latest,"old slot or wrong image")
            delivered+=1
            latest=None
    require(replaced==log["replaced"] and int(latest is not None)==log["pending"],"slot accounting")
    require(len(events)==delivered+replaced+log["pending"],"frame conservation")
    return replay


def verify_trial(t,app,profile,raw):
    scene=app["scene"]
    require(t["epoch"]==app["epoch"] and t["begin"]==app["start"],"trial mismatch")
    log=t["stream"]
    chronological(t["cutoff"],t["begin"],app["draws"][-1]["at"],t["stop_request"],log["at"])
    if scene=="stop":
        chronological(log["at"],app["post"])
    else:
        require(app["post"] is None and t["stop_request"]>=t["begin"]+SPAN*MS,"closed early")
    modes={"wgc","pw"} if profile=="both" else {profile}
    require(set(t["readers"])==set(t["stops"])==modes,"missing observer")
    require(profile!="pw" or not log["events"],"WGC was not isolated")
    wgc=[r for r in t["readers"].get("wgc",[]) if not r.get("skipped")]
    fifo=queue_check(log,wgc,t["cutoff"],t["epoch"],raw)
    for m,series in t["readers"].items():
        end=t["stops"][m]["at"]
        chronological(t["stop_request"],end,log["at"])
        allowed=[tick for tick in range(8,SPAN,PERIOD) if (scene!="block" or not SKIP[0]<=tick<SKIP[1]) and
                 (scene!="stop" or tick<=152)]
        require([s["tick"] for s in series]==allowed[:len(series)],"poll sequence")
        prev=t["begin"]
        for s in series:
            due=t["begin"]+s["tick"]*MS
            chronological(max(prev,due),s["issued"],end)
            if s.get("skipped"):
                require(s["issued"]>=due+PERIOD*MS and set(s)=={"tick","issued","skipped"},"spurious skip")
                prev=s["issued"]
                continue
            chronological(s["issued"],s["start"],s["end"],s["published"])
            require(s["valid"]==(s["published"]<end and s["digest"] is not None),"late publication")
            if m=="pw":
                require(s["sampled"] is None and s["event"] is None,"fake PW timestamp")
                verify_tape(raw,s["digest"])
            else:
                chronological(s["start"],s["sampled"],s["end"])
            prev=s["published"]
    return fifo


def observations(frames,points,scene,end):
    # Repainting identical content has no independently distinguishable image index.
    if scene=="redraw":
        frames=frames[:1]
    by_hash={f["digest"]:f for f in frames}
    hits={}
    lags=[]
    stale=unknown=early=risk=0
    for at,signature in points:
        target=by_hash.get(signature)
        if target is None:
            unknown+=1
            continue
        if target["at"]>at:
            early+=1
            continue
        lags.append((at-target["at"])/MS)
        current=next((f for f in reversed(frames) if f["at"]<=at),None)
        if target!=current:
            stale+=1
            if scene=="cover" and current["index"]>=4 and target["index"]<4:
                risk+=1
            continue
        if at<=end:
            hits.setdefault(target["index"],(at-target["at"])/MS)
    # In-flight stop specifically stresses the fourth transition. It remains a miss.
    opportunities=len(frames)-1
    latency=[v for i,v in hits.items() if i>0]
    return dict(total=len(points),first=[hits[0]] if 0 in hits else [],unknown=unknown,early=early,
                stale=stale,unsafe=risk,age=lags,opportunities=opportunities,hit=len(latency),
                by50=sum(t<=50 for t in latency),delay=latency,complete=int(len(hits)==len(frames)))


def compute(t,a,mode,replay):
    scene=a["scene"]
    log=t["stream"]
    early_stop=scene=="stop"
    end=t["stop_request"] if early_stop else t["begin"]+SPAN*MS
    is_stream=mode=="ready"
    if is_stream:
        points=[(e["ready"],e["digest"]) for e in log["events"] if e["ready"]<=end]
    else:
        points=[(r["published"],r["digest"]) for r in t["readers"][mode] if r.get("valid")]
    output=observations(a["draws"],points,scene,end)
    output.update(epoch=a["epoch"],seed=a["seed"],scene=scene,mode=mode)
    if is_stream:
        frames=log["events"]
        output.update(delivered=len(frames),replaced=log["replaced"],pending=log["pending"],
                      ignored=log["ignored"],future=log["future"],tooEarly=log["tooEarly"],unordered=log["unordered"],
                      skew=[(e["source"]-e["arrived"])/MS for e in frames],
                      readback=[(e["ready"]-e["arrived"])/MS for e in frames],
                      callbacks=len(frames), repeated=sum(x["digest"]==y["digest"] for x,y in zip(frames,frames[1:])))
        return output
    series=t["readers"][mode]
    samples=[r for r in series if not r.get("skipped")]
    stopped=t["stops"][mode]
    planned=sum(1 for tick in range(8,SPAN,PERIOD) if (not early_stop or tick<=152) and
                (scene!="block" or not SKIP[0]<=tick<SKIP[1]))
    result_times=[(r["published"]-r["issued"])/MS for r in samples
                  if r["valid"] and not (early_stop and r["tick"]==152)]
    output.update(scheduled=planned,attempts=len(samples),skips=planned-len(samples),
                  empty=sum(r["digest"] is None for r in samples),
                  blocked=sum(not r["valid"] and r["digest"] is not None for r in samples),
                  afterCut=sum(r["published"]>=stopped["at"] and r["valid"] for r in samples),
                  cost=result_times,late=any(r["published"]>=end and r["valid"] for r in samples),
                  stopLatency=[],inflight=0,actualDataInFlight=0,
                  ageAfterPause=[],fifoAgeAfterPause=[],versionsBehind=[],fifoVersionsBehind=[],
                  recovery=0,fifoRecovery=0,stoppedBusy=0)
    if early_stop:
        output["stopLatency"]=[(stopped["at"]-t["stop_request"])/MS]
        output["stoppedBusy"]=int(stopped["busy"])
        late=[r for r in samples if r["tick"]==152 and r["issued"]<stopped["at"]<=r["published"] and not r["valid"]]
        output["inflight"]=int(bool(late) and stopped["busy"])
        output["actualDataInFlight"]=int(bool(late) and late[0]["digest"] is not None)
    if scene=="block":
        for i,r in enumerate(samples):
            if r["tick"]<SKIP[1]:
                continue
            available=[f for f in a["draws"] if f["at"]<=r["published"]]
            by_hash={f["digest"]:f for f in available}
            if r["valid"] and r["digest"] in by_hash:
                version=by_hash[r["digest"]]
                output["ageAfterPause"]=[(r["published"]-version["at"])/MS]
                output["versionsBehind"]=[available[-1]["index"]-version["index"]]
                output["recovery"]=int(version==available[-1])
            if mode=="wgc" and replay[i] and replay[i]["digest"] in by_hash:
                version=by_hash[replay[i]["digest"]]
                output["fifoAgeAfterPause"]=[(r["published"]-version["at"])/MS]
                output["fifoVersionsBehind"]=[available[-1]["index"]-version["index"]]
                output["fifoRecovery"]=int(version==available[-1])
            break
    return output


def group(items):
    no_sum={"epoch","seed","scene","mode"}
    result={"trials":len(items)}
    for k,v in items[0].items():
        if k in no_sum:
            continue
        if isinstance(v,list):
            result[k]=stats(x for r in items for x in r[k])
        else:
            result[k]=sum(r[k] for r in items)
    return result


def bootstrap(values):
    rng=random.Random(85494)
    n=len(values)
    means=sorted(sum(rng.choices(values,k=n))/n for _ in range(4000))
    return dict(n=n,mean=round(sum(values)/n,3),ci95=[round(means[99],3),round(means[3899],3)])


def compare(items,other):
    require([r["seed"] for r in items]==[r["seed"] for r in other],"not paired")
    diffs={}
    for scene in DYNAMIC+("corner",):
        pairs=[(r,c) for r,c in zip(items,other) if r["scene"]==scene]
        def delta(metric):
            return bootstrap([100*(r[metric]/r["opportunities"]-c[metric]/c["opportunities"]) for r,c in pairs])
        diffs[scene]=dict(coveragePoints=delta("hit"),by50Points=delta("by50"))
        first=[r["first"][0]-c["first"][0] for r,c in pairs if r["first"] and c["first"]]
        if first:
            diffs[scene]["initialDeltaMs"]=bootstrap(first)
    return diffs


def evaluate(folder):
    idx=load(folder/"index.json")
    require(idx["order"]==list(PROFILES),"profiles missing")
    report={"index":sha(folder/"index.json"),"verifier":sha(Path(__file__)),"profiles":{},"modes":{}}
    conditions={}
    problems=[]
    for profile in PROFILES:
        run=folder/profile
        require(sha(run/"manifest.json")==idx["manifests"][profile],"manifest changed")
        info=load(run/"manifest.json")
        require(info["profile"]==profile and info["ticksPerMs"]==MS and info["repeats"] in (2,30),"invalid profile")
        require(set(info["files"])=={"raw.gz","events.jsonl","app.jsonl"},"missing evidence")
        for paths,parent in [(info["files"],run),(info["sources"],base)]:
            for file,sig in paths.items():
                require(sha(parent/file)==sig,"hash mismatch: "+file)
        report["profiles"][profile]={k:v for k,v in info.items() if k not in ("sources","files")}
        apps=rows(run/"app.jsonl"); trials=rows(run/"events.jsonl")
        plan=schedule(info["repeats"])
        require(len(apps)==len(trials)==len(plan)==info["trials"],"trial coverage")
        with gzip.open(run/"raw.gz","rb") as raw:
            previous=0
            for epoch,(expected,a,t) in enumerate(zip(plan,apps,trials),1):
                application(a,epoch,expected)
                require(t["cutoff"]>previous,"overlapping epochs")
                previous=t["stream"]["at"]
                fifo=verify_trial(t,a,profile,raw)
                for mode in list(t["readers"])+(["ready"] if profile!="pw" else []):
                    obs=compute(t,a,mode,fifo)
                    key=profile+"/"+mode
                    conditions.setdefault(key,[]).append(obs)
                    if obs["unknown"] or obs["early"] or (mode!="ready" and a["scene"]=="stop" and not obs["inflight"]):
                        problems.append(dict(group=key,epoch=epoch,scene=a["scene"],unknown=obs["unknown"],
                                             early=obs["early"],inflight=obs.get("inflight")))
            require(not raw.read(1),"trailing frames")
    for key,items in conditions.items():
        report["modes"][key]={s:group([r for r in items if r["scene"]==s]) for s in SCENES}
        report["modes"][key]["dynamic"]=group([r for r in items if r["scene"] in DYNAMIC])
        report["modes"][key]["all"]=group(items)
    report["warnings"]=problems
    report["paired"]={"isolated":compare(conditions["wgc/wgc"],conditions["pw/pw"]),
                      "concurrent":compare(conditions["both/wgc"],conditions["both/pw"])}
    return report


if __name__=="__main__":
    folder=Path(sys.argv[1])
    data=evaluate(folder)
    dest=folder/"summary.json"
    if dest.exists():
        require(load(dest)==data,"computed summary differs")
    else:
        with dest.open("x") as output:
            json.dump(data,output,indent=2)
    for group_id,groups in data["modes"].items():
        s=groups["dynamic"]
        print(group_id,s["hit"],s["opportunities"],"late",s["stale"],"stop",groups["stop"].get("inflight"))
    print("unmatched/early or failed injections:",len(data["warnings"]))
