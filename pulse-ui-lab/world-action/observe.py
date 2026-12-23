"""Decode the prefix with the released tracker. Never use the application ledger as features."""
import base64,gzip,hashlib,json,sys
from pathlib import Path
from collections import Counter
import numpy as np
import cv2

root=Path(__file__).resolve().parent
sys.path.insert(0,str(root.parents[1]/"dsh-pulse/visual"))
from story_track import trace

plan=json.loads((root/"plan.json").read_bytes())
def sha(raw):return hashlib.sha256(raw).hexdigest()

def image(text):
    buf=base64.b64decode(text,validate=True)
    img=cv2.imdecode(np.frombuffer(buf,np.uint8),1)
    assert img.shape==(202,352,3)
    return img

def inspect_frame(img):
    stamp=sum(1<<i for i in range(10) if img[11,238+10*i,2]>200)
    token=sum(1<<i for i in range(16) if img[11,10+9*i,2]>210)
    return stamp,token

def center(img):
    # Independent reference for the painted teal rim. Not used for tracking.
    b,g,r=img.transpose(2,0,1)
    ys,xs=np.where((b>=165)&(g>180)&(r<95))
    if len(xs)<100 or xs.max()-xs.min()>28:return None
    return [(int(xs.min())+int(xs.max())+1)/2,(int(ys.min())+int(ys.max())+1)/2]

def observe(prefix,selection):
    stamps=[];tokens=[];frames=[]
    for f in prefix:
        img=image(f["png"]);stamp,token=inspect_frame(img)
        assert stamp==f["t"]
        stamps.append(stamp);tokens.append(token)
        # Remove renderer-only identity/timing and buttons from the matcher.
        img[:24]=0;img[132:]=0
        ok,encoded=cv2.imencode(".jpg",img,[cv2.IMWRITE_JPEG_QUALITY,94]);assert ok
        frames.append({"atMs":stamp,"jpeg":base64.b64encode(encoded).decode()})
    assert stamps[0]==0 and stamps[-1]==200 and all(a<b for a,b in zip(stamps,stamps[1:]))
    region=[round(x*1000/size) for x,size in zip(selection,(352,202,352,202))]
    match=trace(frames,(352,202),region)
    if len(set(tokens))!=1:return {"status":"identity"}
    if match["reason"]!="end":return {"status":match["reason"]}
    assert len(match["boxes"])==len(frames)
    return {"status":"ok","times":stamps,"boxes":match["boxes"]}

def measure(row,guard):
    a=row["audit"];before=image(row["prefix"][-1]["png"])
    # The target belongs only to the ranking evaluation, never to model fitting.
    xs=np.where((before[140,:,2]>240)&(before[140,:,1]<100))[0]
    assert len(xs)==5 and xs.mean()==a["goal"]
    expected=sha(base64.b64decode(row["prefix"][-1]["png"]))
    if guard:
        assert row["paths"]==[];return {"guard":row["stress"]}
    assert inspect_frame(before)==(200,a["token"]) and center(before)[0]==a["x"]
    assert sorted(p["action"] for p in row["paths"])==sorted(plan["actions"])
    paths={};max_error=0
    for p in row["paths"]:
        key=p["action"];active=key!="coast"
        assert p["reset"]==row["stamp"] and p["pixel"]==expected
        assert p["calls"]==int(active) and p["dispatch"]==({"coast":-1,"wait100":100}.get(key,0))
        assert p["request"]==({"coast":None,"wait100":"brake"}.get(key,key))
        ok=active and a["fault"]!="reject"
        assert p["applied"]==int(ok) and p["effect"]==(p["dispatch"]+a["lag"] if ok else -1)
        assert p["receipt"]==({"ok":"applied","reject":"refused","missing":None}[a["fault"]] if active else None)
        assert [s["t"] for s in p["readings"]]==plan["times"]
        seen=[]
        for item in p["readings"]:
            frame=image(item["png"]);pos=center(frame)
            assert inspect_frame(frame)==(item["t"]+200,a["token"]) and pos is not None
            assert item["applied"]==int(ok and item["t"]>p["effect"])
            max_error=max(max_error,abs(pos[0]-item["actual"]));seen.append(pos[0])
        paths[key]=seen
    assert max_error<=.50001
    if a["fault"]=="reject":assert all(x==paths["coast"] for x in paths.values())
    assert paths["wait100"][0]==paths["coast"][0]
    return dict(paths=paths,goal=int(xs.mean()),fault=a["fault"],reset=expected,layout=row["layout"],
                pixelError=round(max_error,6),order=[p["action"] for p in row["paths"]])

def save(path,value):
    if path.exists():assert json.loads(path.read_bytes())==value,path
    else:
        with path.open("x",encoding="utf-8") as f:json.dump(value,f,separators=(",",":"),allow_nan=False)

def process(name):
    assert name in plan["seed"];src=root/(name+".json.gz");batch=json.loads(gzip.decompress(src.read_bytes()))
    assert batch["split"]==name and len(batch["rows"])==plan["groups"][name]
    if name in ("hold","repeat","guard"):assert batch["seal"]==sha((root/"seal.json").read_bytes())
    for k,h in batch["hashes"].items():
        if name in ("smoke","pilot") and k=="BranchBoard.cs":k="PilotBoard.cs"
        p=(root/k).resolve();assert p.is_relative_to(root.parents[1]) and sha(p.read_bytes())==h,k
    public=[];labels=[]
    for i,row in enumerate(batch["rows"]):
        assert row["seed"]==plan["seed"][name]+37*i
        public.append(observe(row["prefix"],row["selection"]))
        labels.append(measure(row,name=="guard"))
    counts=Counter(s["status"] for s in public)
    out=dict(source=sha(src.read_bytes()),counts=dict(counts),poses=public)
    save(root/(name+"-poses.json"),out);save(root/(name+"-truth.json"),labels)
    t=batch["timing"];c=t["costs"]
    timing={"groups":len(labels),"grabs":len(c),"stale":t["stale"],"elapsedMs":t["elapsed"],"cpuMs":t["cpu"],"peak":t["peak"],
            "captureMs":np.percentile(c,[50,95,99]).round(4).tolist()}
    save(root/(name+"-clock.json"),timing)
    print(name,dict(counts),timing)

if __name__=="__main__":
    for name in sys.argv[1:]:process(name)
