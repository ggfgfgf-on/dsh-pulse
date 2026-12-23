"""Re-score the isolated preview stream; drawing labels only enter after each tracker returns."""
from pathlib import Path
import hashlib,sys,json,gzip,collections,math,base64
import numpy as np
base=Path(__file__).resolve().parent;plugin=base.parents[1]/"dsh-pulse"
sys.path.insert(0,str(plugin/"visual"))
from view_bank import ViewBank,decode,cv2
from pixel_follow import PixelFollow
cv2.ocl.setUseOpenCL(False);cv2.setNumThreads(1)
def read(name):return json.loads((base/(name+".json")).read_bytes())
def save(name,result):
    dest=base/(name+".json")
    if dest.exists():assert result==read(name),name
    else:
        with dest.open("x",encoding="utf8") as f:json.dump(result,f,ensure_ascii=False,allow_nan=False,separators=(",",":"))
def pct(xs):return np.percentile(xs,[50,95,100]).round(5).tolist() if xs else [None]*3
def sha(b):return hashlib.sha256(b).hexdigest()
cfg=read("plan");methods=cfg["methods"]
def fetch(group,meta):
    f=base/meta["file"];assert f.parent==base and f.name.startswith(group+"-") and f.suffix==".gz"
    raw=f.read_bytes();assert sha(raw)==meta["hash"];r=json.loads(gzip.decompress(raw))
    assert r["index"]==meta["index"] and r["seed"]==meta["seed"] and r["shift"]==(group in ("check","confirm"))
    assert r["seed"]==(40400 if group=="confirm" else cfg["seeds"][group])+meta["size"]
    if group!="pilot":assert r["lock"]==sha((base/("confirm-lock.json" if group=="confirm" else "guard-lock.json" if group=="guard" and r["index"]!=7 else "live-lock.json")).read_bytes())
    return r
def bounds(a):
    angle=math.radians(a["angle"]);side=80*a["ratio"]*(abs(math.cos(angle))+abs(math.sin(angle)))
    return (a["x"]-side/2,a["y"]-side/2,a["x"]+side/2,a["y"]+side/2)
def judge(actors,box):
    if not actors:return "blank" if box is None else "phantom"
    if len(actors)>1:return "ambiguous" if box is None else "twin"
    actor=actors[0]
    if not actor["original"]:return "withheld" if box is None else "impostor"
    if box is None:return "missing"
    x,y,r,b=[t*k for t,k in zip(box,(.64,.384,.64,.384))];l,u,z,v=bounds(actor)
    common=max(0,min(z,r)-max(l,x))*max(0,min(b,v)-max(u,y));iou=common/((r-x)*(b-y)+(z-l)*(v-u)-common)
    err=math.hypot((x+r)*.5-actor["x"],(y+b)*.5-actor["y"])
    return "correct" if err<=20*actor["ratio"] and iou>=.5 else "offset"
def stats(rows,m):
    c=collections.Counter(f["pred"][m][0] for f in rows)
    d={k:c[k] for k in ("correct","missing","offset","phantom","twin","impostor","blank","ambiguous","withheld")}
    d.update(eligible=c["correct"]+c["missing"]+c["offset"],empty=c["blank"]+c["phantom"],competition=c["ambiguous"]+c["twin"],replaced=c["withheld"]+c["impostor"])
    assert sum(d[k] for k in ("eligible","empty","competition","replaced"))==len(rows)
    return d
def summarize(windows):
    data=[f for r in windows for f in r["rows"]]
    summary={k:sum(w[k] for w in windows) for k in ("frames","sent","received","drawn","invalid","ignored","skipped","taken","updates","cpu")}
    summary.update(windows=len(windows),latency=pct([q["delay"] for q in data]),accept=pct([q["accept"] for q in data if q["accept"] is not None]),
        render=pct([q["render"] for q in data if q["render"] is not None]),counts=[stats(data,i) for i in range(len(methods))],
        after=[stats([q for q in data if q["phase"]],i) for i in range(len(methods))],memory=pct([r["memory"] for r in windows]),
        found=sum(r["recovery"] is not None for r in windows),recovery=pct([r["recovery"] for r in windows if r["recovery"] is not None]))
    return summary
def evaluate(group,meta):
    r=fetch(group,meta);i=r["index"];origin=r["origin"];truth=r["reference"];frames=r["frames"];sent={v["n"]:v for v in r["out"]};training=read(group+"-training")
    assert training["weakRejected"] and len(training["views"])==2 and cfg["sizes"][meta["size"]]==[truth["width"],truth["height"]]
    assert not any((truth["controls"],truth["inputs"],r["audit"]["uia"],r["afterStop"]))
    assert len(frames)<=cfg["seconds"]*12 and not r["final"].get("region") and len(sent)==len(r["out"])
    assert all(not any(t.get(k) for k in ("identityVerified","actionable","uia","canRecheck")) for t in r["readouts"]+[r["final"]])
    assert not any(k in json.dumps(r["readouts"]) for k in ("shade","jpeg","chroma","bits","fixture","serial"))
    receipt={t["acquired"]:t for t in r["receipts"]};renders={t["acquired"]:t for t in r["rendered"]};known=dict(r["paints"])
    assert len(receipt)==len(r["receipts"]) and len(renders)==len(r["rendered"])
    rows=[];invalid=0;prior=-1;checked=0;recovery=None;actualStart=None
    refs=training["views"];strategies=[PixelFollow(refs[0]["box"])]+[ViewBank(refs,mode) for mode in methods[1:]]
    for ordinal,f in enumerate(frames,1):
        stamp=f["acquired"];at=stamp-origin;assert f["ordinal"]==ordinal and stamp>prior and stamp in r["updates"] and f["box"] is None and f["state"]=="visual"
        assert stamp<=f["ready"]<=f["sent"]<=f["arrival"]+.15;prior=stamp;image=decode(f)
        replies=[strategy.step(image,at,None) for strategy in strategies]
        raw=sent.get(ordinal)
        if not raw:continue
        assert raw["at"]==stamp and f["arrival"]<=raw["sent"]<=r["last"]["at"]+.15 and 0<=raw["sent"]-stamp<120
        if group!="pilot":
            actual=replies[-1]
            assert all(actual[k]==raw[k] for k in ("region","view","angle","ratio","status","reason","segment")) and actual["updates"]==raw["calibration"],(group,meta["file"],ordinal,actual,raw)
            checked+=1
        seq=known[stamp]
        if seq<0:invalid+=1;continue
        draw=truth["marks"][seq];assert draw["serial"]==seq and draw["at"]<=raw["sent"]-origin+2
        actors=draw["actors"];out=[]
        for ans in replies:
            out.append([judge(actors,ans["region"]),ans["region"],ans["reason"],ans["segment"],ans.get("view"),ans.get("angle"),ans.get("ratio"),ans["status"]])
        seen=receipt.get(stamp);paint=renders.get(stamp);admitted=seen and seen["status"]=="accepted"
        if paint:assert admitted and raw["region"] and paint["count"]==1 and paint["at"]>=seen["at"]
        if admitted:assert seen["at"]>=raw["sent"]-.1
        phase=(i==0 and draw["at"]>=780 or i==1 and actors and (abs(actors[0]["ratio"]-1)>.10 or abs(actors[0]["angle"])>10) or i==2 and actors and actors[0]["pose"]==1 or i==3 and actors and draw["at"]>=2000 or i==4 and len(actors)>1 or i in (5,6) and actors and not actors[0]["original"])
        if i==3 and phase and actualStart is None:actualStart=draw["at"]
        if i==3 and phase and recovery is None and out[-1][0]=="correct":recovery=round(raw["sent"]-origin-actualStart,4)
        rows.append(dict(n=ordinal,t=round(at,4),serial=seq,ms=round(draw["at"],3),phase=bool(phase),
            actors=[[round(a["x"],3),round(a["y"],3),a["pose"],a["original"],round(a["angle"],3),round(a["ratio"],5),round(a["bend"],3)] for a in actors],pred=out,
            panel=seen["status"] if seen else "unacknowledged",delay=round(raw["sent"]-stamp,4),accept=round(seen["at"]-stamp,4) if admitted else None,
            render=round(paint["at"]-stamp,4) if paint else None,calibration=raw["calibration"]))
    assert len(rows)+invalid==len(sent);assert group=="pilot" or checked==len(sent)
    assert all(not rows[0]["pred"][k][1] for k in range(1,len(methods)))
    if i in (8,9):assert r["final"]["status"]=="inactive" and len(rows)==4
    if i==10:assert r["last"]["reason"]=="scene"
    if i in (5,7):assert r["last"]["reason"]=="timeout",(group,i,r["last"])
    if i in (0,1,2,3,4,6):assert r["last"]["reason"]=="end",(i,r["last"])
    return dict(group=group,seed=r["seed"],index=i,size=meta["size"],frames=len(frames),sent=len(sent),invalid=invalid,rows=rows,
        received=sum(t["status"]=="accepted" for t in r["receipts"]),drawn=len(renders),taken=sum(bool(t["region"]) for t in sent.values()),
        ignored=sum(t["status"]!="accepted" for t in r["receipts"]),skipped=len(frames)-len(sent),recovery=recovery,reason=r["last"]["reason"],
        cpu=r["audit"]["panelCpu"],memory=round(r["audit"]["workingDelta"]/1048576,4),updates=r["out"][-1]["calibration"],
        counts=[stats(rows,j) for j in range(5)],after=[stats([q for q in rows if q["phase"]],j) for j in range(5)])
if __name__=="__main__":
    selected=sys.argv[1:] or ["main","check","guard"]
    for group in selected:
        batch=[evaluate(group,m) for m in read(group+"-capture")]
        assert len(batch)=={"pilot":5,"main":21,"check":12,"guard":4,"confirm":11}[group]
        print(group,[(v["index"],v["size"],v["sent"],v["taken"],v["drawn"],v["invalid"],v["counts"][-1]["correct"],v["reason"]) for v in batch])
        if group!="pilot":save(group+"-scores",batch)
    if not sys.argv[1:]:
        runs={g:read(g+"-scores") for g in selected};report={g:summarize(v) for g,v in runs.items()}
        for g in ("main","check"):report[g]["scenes"]={str(i):summarize([w for w in runs[g] if w["index"]==i]) for i in sorted(set(w["index"] for w in runs[g]))}
        save("summary",report);print(report["main"]["counts"])
