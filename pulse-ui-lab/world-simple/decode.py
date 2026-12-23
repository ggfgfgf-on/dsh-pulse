"""Convert only visible prefix and bound observations to evidence. Truth is kept separate."""
import base64,gzip,hashlib,json,sys
from pathlib import Path
import cv2
import numpy as np

root=Path(__file__).resolve().parent
sys.path.insert(0,str(root.parents[1]/"dsh-pulse/visual"))
from story_track import trace

plan=json.loads((root/"plan.json").read_bytes())
def sha(raw):return hashlib.sha256(raw).hexdigest()
def store(path,payload):
    if path.exists():assert json.loads(path.read_bytes())==payload,path
    else:
        with path.open("x") as f:json.dump(payload,f,allow_nan=False,separators=(",",":"))

def lanes(packet):
    img=cv2.imdecode(np.frombuffer(base64.b64decode(packet["png"],validate=True),np.uint8),cv2.IMREAD_COLOR)
    assert img.shape==(380,352,3)
    data=[]
    for j in range(4):
        strip=img[j*84:j*84+84]
        bits=lambda n,x,step:sum(1<<k for k in range(n) if strip[8,x+step*k,2]>200)
        assert strip[8,172,2]>200 and bits(15,186,10)==packet["mark"]
        data.append((bits(16,10,9),strip))
    return data

def observe(row):
    first=None;frames=[]
    for packet in row["prefix"]:
        view=lanes(packet);key,strip=view[0]
        if first is None:first=key
        assert all(k==first and np.array_equal(strip,s) for k,s in view)
        pixels=strip.copy();pixels[:15]=0
        valid,jpg=cv2.imencode(".jpg",pixels,[cv2.IMWRITE_JPEG_QUALITY,94]);assert valid
        frames.append(dict(atMs=packet["t"],jpeg=base64.b64encode(jpg).decode()))
    x,y=row["seedX"],row["seedY"]
    rect=[round(1000*z/m) for z,m in zip((x-16,y-16,x+16,y+16),(352,84,352,84))]
    tracked=trace(frames,(352,84),rect)
    assert frames[0]["atMs"]==0 and frames[-1]["atMs"]==200
    return dict(times=[v["atMs"] for v in frames],**tracked),first

def position(strip):
    chan=strip[15:72]
    b,g,r=chan.transpose(2,0,1)
    _,xs=np.where((g>=190)&(r<90)&(b>=155))
    if len(xs)<120 or xs.max()-xs.min()!=25:return None
    return int(xs.min()+13)

def decode(name):
    assert name in plan["seed"]
    raw=(root/(name+".json.gz")).read_bytes();batch=json.loads(gzip.decompress(raw))
    for k,h in batch["hashes"].items():
        if name in ("smoke","pilot") and k=="LaneBoard.cs":k="LanePilot.cs"
        p=(root/k).resolve();assert p.is_relative_to(root.parents[1]) and sha(p.read_bytes())==h,k
    assert len(batch["rows"])==plan["groups"][name] and batch["split"]==name
    if name in ("first","second"):assert batch["seal"]==sha((root/"seal.json").read_bytes())
    signals=[];labels=[];late=0
    for i,r in enumerate(batch["rows"]):
        assert r["seed"]==plan["seed"][name]+i*plan["stride"]
        history,key=observe(r)
        assert key==r["oracle"]["token"] and len(r["frames"])==3
        assert sorted(s["action"] for s in r["signals"])==sorted(plan["actions"])
        def binding(token,j):return f"{name}:{i}:{token}:{j}"
        actual=[];entries=[];observations=[lanes(f) for f in r["frames"]]
        for j,a in enumerate(r["signals"]):
            request=binding(key,j);action=a["action"];events=[]
            for k,f in enumerate(r["frames"][:2]):
                token,strip=observations[k][j];observed=position(strip)
                events.append(dict(key=binding(token,j),atMs=f["at"],readyMs=f["ready"],x=observed))
            assert a.get("requestKey",request)==request
            receipt=None if a["report"] is None else dict(key=a.get("replyKey",request),receivedMs=a["ready"],value=a["report"])
            entries.append(dict(key=request,action=action,frames=events,receipt=receipt))
            end=r["frames"][-1];token,strip=observations[-1][j];x=position(strip)
            assert x is not None and abs(x-end["positions"][j])<=.50001 and token==key
            actual.append(dict(action=action,x=x,applied=0<=a["effect"]<=end["at"],
                               receipt=a["report"],arrival=a["ready"],sent=a["sent"],effect=a["effect"]))
        late+=sum(int(f["ready"]>cut) for f,cut in zip(r["frames"],(100,200)))
        assert r["frames"][-1]["at"]>=300
        signals.append(dict(history=history,entries=entries))
        labels.append(dict(outcomes=actual,condition=r["oracle"]["condition"],end=end["at"]))
    store(root/(name+"-events.json"),signals);store(root/(name+"-truth.json"),labels)
    t=batch["timing"];ms=[r["end"]-300 for r in labels]
    stats=dict(n=len(labels),raw=sha(raw),stale=t["stale"],late=late,elapsedMs=t["elapsed"],peak=t["peak"],cpuMs=t["cpu"],
               grab=np.percentile(t["costs"],[50,95,99]).round(3).tolist(),
               skew=np.percentile(ms,[50,95,99,100]).round(3).tolist(),
               valid=sum(r["history"]["reason"]=="end" for r in signals))
    store(root/(name+"-summary.json"),stats);print(name,json.dumps(stats))

if __name__=="__main__":
    for name in sys.argv[1:]:decode(name)
