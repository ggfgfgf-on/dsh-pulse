"""Decode the archived lab frames, using only the learned views for pixel predictions."""
from pathlib import Path
import hashlib,sys,math,gzip,json,collections,copy,statistics,itertools
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base.parents[1]/"dsh-pulse-github/visual"))
from scene_bank import SceneBank,decode,cv2
cv2.setNumThreads(1);cv2.ocl.setUseOpenCL(False)
def digest(b):return hashlib.sha256(b).hexdigest()
def load(n):return json.loads((base/(n+".json")).read_bytes())
def save(n,data):
    path=base/(n+".json")
    if path.exists():assert load(n)==data,n
    else:
        with path.open("x",encoding="utf8",newline="\n") as f:json.dump(data,f,ensure_ascii=False,indent=1,allow_nan=False);f.write("\n")
def pins(obj):
    # Capture pins describe the original build. Release files are independently checked against the ZIP.
    captured=load("captured-sources")
    for p,h in obj.items():
        data=(base/p).read_bytes()
        if digest(data)!=h and p in captured:data=captured[p].encode("utf8")
        assert digest(data)==h,p
def stats(times):
    a=sorted(times);return [round(statistics.median(a),3),round(a[math.ceil(.95*len(a))-1],3),round(a[-1],3)] if a else [None,None,None]
config=load("plan")
def readtrial(info):
    name=info["file"];raw=(base/name).read_bytes();assert digest(raw)==info["sha256"] and name.endswith(".json.gz")
    return json.loads(gzip.decompress(raw))
def reference():
    source=load("prior");pins({"../"+n:h for n,h in source.items()})
    raw=(base.parent/"temporal-events/extra-15-0.json.gz").read_bytes();r=json.loads(gzip.decompress(raw))
    assert r["index"]==15 and not r["reference"]["inputs"] and not r["audit"]["uia"]
    training=load("../temporal-events/extra-training")["views"];return r,training
def frame_truth(r,frame):
    serial=dict(r["paints"])[frame["acquired"]];assert serial>=0
    mark=r["reference"]["marks"][serial];assert mark["serial"]==serial;return mark
def project(r,views,old=False):
    predictor=SceneBank(views,[1,1]);ret=[];last=0;feed={v["n" if old else "ordinal"]:v for v in r["out"]};records={} if old else {v["ordinal"]:v for v in r["records"]}
    for f in r["frames"]:
        n=f["ordinal"];stamp=f["acquired"]-r["origin"];assert f["box"] is None and f["state"]=="visual" and f["acquired"]<=f["ready"]<=f["sent"] and 0<=stamp<4000
        if n not in feed and n not in records:continue
        assert n>last;current=predictor.step(decode(f),stamp,None,n!=last+1);last=n;assert current["status"]!="stopped"
        seen=current["targets"];emitted=feed.get(n);ref=frame_truth(r,f);original=all(it["original"] for it in ref["actors"]);partial=any(it["partial"] for it in ref["actors"])
        if emitted and (old or r["mode"]=="swap" and not r["records"] or emitted.get("recordState")=="matched"):assert seen==emitted["targets"],(r["seed"],n)
        if old:
            items=[]
            for actor in ref["actors"]:
                x,y=actor["x"],actor["y"];a=actor["slot"]==1;ok=actor["original"];items.append(dict(key="itemA" if a else "itemB",instance=("card1" if a else "card2") if ok else "substitute",container="canvas",generation=1,box=[round((x-40)/.64),round((y-40)/.384),round((x+40)/.64),round((y+40)/.384)]))
            rec=dict(serial=ref["serial"],reason="simulated",read=stamp+30);at=stamp
        elif n in records:
            rec=records[n];assert abs(rec["at"]-stamp)<1e-5 and rec["read"]>=stamp;prior=rec["serial"];latest=rec["newest"]
            if prior is None or latest is None:items=[];at=stamp
            else:
                source=r["ledgers"][prior];assert source["serial"]==prior<=latest and source["at"]<=stamp and source["at"]<=r["ledgers"][latest]["at"]<=rec["read"]+.25
                items=source["rows"];at=source["at"]
        else:rec=None;items=[];at=stamp
        ret.append(dict(n=n,stamp=stamp,ready=f["ready"]-r["origin"],state=seen,actual=emitted.get("recordState","visual") if emitted else None,
            original=original,partial=partial,serial=ref["serial"],ledger=items,low=at,read=rec["read"] if rec else 0,issue=rec["reason"] if rec else "visual",revision=rec["serial"] if rec else None))
    return ret
def collect(group):
    if group=="legacy":
        r,views=reference();return [dict(seed=r["seed"],mode="legacy",frames=project(r,views,True))]
    meta=load(group+"-capture");pins(meta["hashes"]);data=[]
    for item in meta["pairs"]:
        raw=readtrial(item);data.append(dict(seed=raw["seed"],mode=raw["mode"],frames=project(raw,meta["views"])))
    return data
if __name__=="__main__":
    for group in sys.argv[1:]:
        data=collect(group);save("pixels-"+group,data);print(group,len(data),sum(len(r["frames"]) for r in data))
