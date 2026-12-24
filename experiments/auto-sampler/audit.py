"""Independent audit: python -I -B experiments/auto-sampler/audit.py. Standard library only."""
from collections import Counter
from pathlib import Path
from math import ceil
from statistics import mean
import argparse, copy, json, random

if not __debug__:raise SystemExit("Assertions required")
BASE=Path(__file__).resolve().parents[2]/"results/auto-sampler-dev"
POLICIES=("fixed","sync","value","filter","auto","auto-rgb")
GROUPS=("progress","decoy","low","stress")
LIVE=("fixed","auto","auto-rgb")
REASONS={"sync":{"lighter","wide","hold"},"value":{"local","hold"},"filter":{"strip","hold"},
         "fixed":{"start","still","scene","load","cooldown","numeric"}}

def read(name):return json.loads((BASE/(name+".json")).read_bytes())
def pct(xs,p):return sorted(xs)[ceil(p*len(xs))-1] if xs else None
def permits(policy,chosen):
    if policy=="fixed":return chosen=="fixed"
    if policy in LIVE:return chosen in REASONS and (chosen!="filter" or policy=="auto-rgb")
    return chosen==policy

def schedule(seed,category):
    gen=random.Random(seed)
    step=gen.randint(10,21);a=gen.randint(6,step);size=gen.randint(2,4);events=[]
    while a+size<=63:
        events.append([a,a+size]);a+=step+gen.randint(-2,2)
    for lo,hi in ((2,24),(13,21),(0,11)):gen.randint(lo,hi)
    if category=="stress":work=[4]*14+[25]*8+[4]*14+[13]*11+[4]*17
    else:work=[gen.randint(2,7) for _ in range(64)]
    return events,work

def trace(row,seed,policy,events,work):
    ident,path,log,delays=row
    assert ident==seed and len(path)==13 and path[0]==0 and path[-1]==63
    assert all(type(t) is int for t in path) and all(2<=b-a<=8 for a,b in zip(path,path[1:]))
    if policy=="fixed":
        assert not log and path==[round(i*5.25) for i in range(13)]
    else:
        assert len(log)==12
        for i,(route,basis,weak,depth,interval,cost) in enumerate(log):
            t=path[i];left=11-i
            assert type(weak) is bool and type(depth) is int and 0<=depth<=i+1
            assert cost==work[t] and permits(policy,route) and interval in range(32,129,16)
            if policy in LIVE:
                assert basis in REASONS[route] and (i>0 or basis=="start")
                if cost>=22:assert basis=="load"
                if route=="fixed":assert weak and depth==0 and interval==80
                else:assert depth>0
            else:assert basis=="manual" and depth>0
            lo=max(t+2,63-left*8);hi=min(t+8,63-left*2)
            expected=t+(5 if weak else interval//16)
            assert path[i+1]==min(hi,max(lo,expected))
    actual=[]
    for start,stop in events:
        hits=[(t-start)*16 for t in path if start<=t<stop]
        actual.append(min(hits,default=None))
    assert actual==delays
    return actual

def resample(pairs):
    # Pair by seed within each of the four categories; do not treat events as independent.
    rng=random.Random(60296);draws=[]
    for _ in range(4000):
        n=d=0
        for base in range(0,96,24):
            for i in rng.choices(range(base,base+24),k=24):
                add,size=pairs[i];n+=add;d+=size
        draws.append(n*100/d)
    return [round(pct(draws,p),2) for p in (.025,.975)]

def score(delays):
    good=[x for x in delays if x is not None]
    return dict(hits=len(good),miss=len(delays)-len(good),events=len(delays),
                rate=round(100*len(good)/len(delays),2),costMs=round(mean(x if x is not None else 300 for x in delays),3),
                hitP95Ms=pct(good,.95),hitMaxMs=max(good,default=None))

def synthetic(data,first):
    rows=data["rows"];scenes=data["scenes"]
    assert set(rows)==set(POLICIES) and len(scenes)==96 and data["prefixChecks"]==192
    truth=[]
    for i,(seed,category,events) in enumerate(scenes):
        assert seed==first+i and category==GROUPS[i//24]
        ev,work=schedule(seed,category);assert ev==events;truth.append((ev,work))
    summary={}
    for policy in POLICIES:
        trials=rows[policy];assert len(trials)==96
        actual=[];per=[];counts=Counter();basis=Counter();weak=0;wins=losses=0
        for i,row in enumerate(trials):
            delays=trace(row,first+i,policy,*truth[i]);actual+=delays
            a=b=0
            for x,y in zip(delays,rows["fixed"][i][3],strict=True):
                a+=x is not None and y is None;b+=x is None and y is not None
            wins+=a;losses+=b;per.append((a-b,len(delays)))
            for choice,why,w,*_ in row[2]:
                counts[choice]+=1;basis[why]+=1;weak+=int(w)
        groups={g:score([x for r in trials[24*j:24*j+24] for x in r[3]]) for j,g in enumerate(GROUPS)}
        summary[policy]=dict(**score(actual),reads=sum(len(r[1]) for r in trials),groups=groups,
            choices=dict(counts),reasons=dict(basis),weak=weak,extra=wins,lost=losses,
            net=wins-losses,seedCI=resample(per) if policy!="fixed" else [0,0])
    return dict(first=first,last=first+95,scenes=96,loggedPrefixChecks=data["prefixChecks"],policies=summary)

def window(row,expected):
    policy=row["policy"];device=row["device"];marks=row["marks"];frames=row["frames"];acks=row["decisions"]
    assert (row["seed"],policy,device)==expected
    assert len(marks)%2==0 and len(marks)>10 and 30<len(frames)==len(acks)
    assert all(0<m[1]<7250 and (i==0 or m[1]>marks[i-1][1]) for i,m in enumerate(marks))
    assert all([v,k]==[1-i%2,1+i//2] for i,(v,at,k) in enumerate(marks))
    used=changed=0;routes=Counter();last=0
    for i,((seq,a,b,light),(ref,ms,route)) in enumerate(zip(frames,acks,strict=True),1):
        assert seq==ref==i and last<a<=b<=7300 and 0<=light<=1
        assert permits(policy,route) and type(ms) is int and 32<=ms<=160
        if route=="fixed":assert ms==80
        used+=route!="fixed";changed+=ms!=80;routes[route]+=1;last=b
    times=row["timing"];counts=row["counts"]
    assert used==row["approved"] and (used>0)==(policy!="fixed")
    assert len(times)==sum(counts.values())<=len(frames) and all(0<=v<40 for v in times)
    assert set(counts)<=set.union(*REASONS.values()) and all(type(n) is int and n>0 for n in counts.values())
    assert row["thumbs"]==(len(times) if policy=="auto-rgb" else 0)
    assert (policy=="fixed")== (len(times)==0) and used<=len(times)
    assert 0<=row["rss"]<=1536 and 0<=row["gpu"]<=256 and 0<=row["startup"]<3500
    assert (device=="cuda")== (row["gpu"]>0) and (row["startup"]>0)==(row["rss"]>0)==(policy!="fixed")
    events={}
    for i in range(0,len(marks),2):
        _,start,k=marks[i];end=marks[i+1][1]
        if 3500<=start<6800:
            events[k]=min((round(b-start,3) for _,a,b,v in frames if a>=start and b<=end and v>=.4),default=None)
    assert len(events)>5
    return events,dict(seed=row["seed"],policy=policy,device=device,frames=len(frames),
        inWindow=sum(3500<=f[1]<6800 for f in frames),approved=used,changed=changed,acks=len(acks),
        routes=dict(routes),thumbs=row["thumbs"],p95Ms=pct(times,.95),maxMs=max(times,default=None),
        startup=row["startup"],rss=row["rss"],gpu=row["gpu"],rawEvents=len(events),rawHits=sum(t is not None for t in events.values()))

def live(data):
    expected=[(6011+i,LIVE[(i+j)%3],"cpu") for i in range(4) for j in range(3)]
    expected.extend((6011,p,"cuda") for p in LIVE[1:])
    assert data["span"]==7200 and len(data["rows"])==14
    raw={};details={};result={}
    for r,key in zip(data["rows"],expected,strict=True):
        raw[key],details[key]=window(r,key)
    for device,policies,seeds in (("cpu",LIVE,range(6011,6015)),("cuda",LIVE[1:],[6011])):
        shared={s:sorted(set.intersection(*(set(raw[s,p,device]) for p in policies))) for s in seeds}
        assert all(shared.values());block={}
        for p in policies:
            ds=[];latencies=[];times=[];counts=Counter()
            for s in seeds:
                key=(s,p,device);d=details[key];ts=raw[key]
                common=[ts[k] for k in shared[s]];latencies+=common
                d.update(common=len(common),hits=sum(t is not None for t in common),hitIDs=[k for k in shared[s] if ts[k] is not None])
                ds.append(d);counts.update(d["routes"])
                times+=data["rows"][expected.index(key)]["timing"]
            sums={k:sum(d[k] for d in ds) for k in ("rawEvents","rawHits","frames","inWindow","approved","changed","acks","thumbs")}
            peaks={k:max(d[k] for d in ds) for k in ("rss","gpu","startup")}
            block[p]=dict(**sums,**peaks,**score(latencies),p95Ms=pct(times,.95),maxMs=max(times,default=None),routes=dict(counts),runs=ds)
        result[device]=dict(common=shared,policies=block)
    return result

def reject_changes(batch,panels):
    tested=0
    def check(fn,item,changes):
        nonlocal tested
        for path,bad in changes:
            obj=copy.deepcopy(item);loc=obj
            for k in path[:-1]:loc=loc[k]
            assert loc[path[-1]]!=bad;loc[path[-1]]=bad
            try:fn(obj)
            except AssertionError:tested+=1
            else:raise RuntimeError("Accepted mutation: "+str(path))
    sample=batch["rows"]["auto"][0];s=batch["scenes"][0]
    check(lambda row:trace(row,s[0],"auto",*schedule(s[0],s[1])),sample,[
        ((0,),60000),((1,0),1),((1,1),0),((1,4),63),((1,12),62),((2,),[]),((2,0,1),"wide"),
        ((2,0,2),False),((2,0,3),2),((2,0,4),100),((2,0,5),31),((2,1,0),"filter"),((3,0),-1)])
    check(lambda obj:window(obj,(6011,"auto","cpu")),panels["rows"][1],[
        (("seed",),6013),(("policy",),"fixed"),(("marks",0,0),0),(("marks",1,2),9),(("marks",2,1),0),
        (("frames",0,0),11),(("frames",0,2),1),(("frames",1,3),1.1),(("decisions",0,2),"filter"),
        (("decisions",0,1),127),(("decisions",1,0),1),(("thumbs",),1),(("approved",),0),
        (("timing",0),90),(("rss",),2000),(("gpu",),2),(("startup",),0)])
    return tested

def main():
    parser=argparse.ArgumentParser();parser.add_argument("--record",action="store_true");args=parser.parse_args()
    out={};cases=read("policy")
    assert len(cases["frames"])==20 and cases["invalid"]==3 and cases["heads"]=={"value":4,"sync":5}
    assert Counter(x[1] for x in cases["frames"])==Counter(fixed=11,value=4,sync=5)
    for tag,seed in (("paired",60001),("confirm",60201)):out[tag]=synthetic(read(tag),seed)
    for tag in ("windows","accepted"):out[tag]=live(read(tag))
    out["rejected"]=reject_changes(read("confirm"),read("accepted"))
    text=json.dumps(out,indent=1,allow_nan=False)+"\n"
    if args.record:
        with (BASE/"audit.json").open("x",encoding="utf8",newline="\n") as f:f.write(text)
    else:assert json.loads(text)==read("audit"),"Audit mismatch"
    for key in ("paired","confirm","windows","accepted"):
        section=out[key] if key in ("paired","confirm") else out[key]["cpu"]
        print(key,{name:(d["hits"],d["events"]) for name,d in section["policies"].items()})
    print("rejected",out["rejected"])

if __name__=="__main__":main()
