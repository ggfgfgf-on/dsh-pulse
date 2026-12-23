"""Read the public panel pixels. Simulator facts are never used to infer the symbols."""
from pathlib import Path
import base64,gzip,hashlib,json,sys,io
from PIL import Image
import numpy as np

root=Path(__file__).resolve().parent
def read(n):return json.loads((root/(n+".json")).read_bytes())
plan=read("plan")
colors=[(99,116,133),(241,175,53),(69,146,204),(30,191,161)]
def decode(frame,shift):
    image=Image.open(io.BytesIO(base64.b64decode(frame["png"],validate=True))).convert("RGB")
    assert image.size==(384,300)
    assert image.getpixel((206,12))==(255,255,255)
    bits=lambda x,y,dx,n:sum((1<<i) for i in range(n) if image.getpixel((x+i*dx,y))==(255,255,255))
    assert bits(220,12,11,14)==frame["seq"]
    rows={}
    for j in range(8):
        y=36+j*32;key=bits(62,y+7,5,4)-1
        assert key in range(8) and key not in rows
        fields=[colors.index(image.getpixel((x,y+5))) for x in (103,239)]
        symbol,button=fields[::-1] if shift else fields
        rows[key]=dict(symbol=symbol,ack={0:None,1:"refused",3:"applied"}[button])
    return [rows[i] for i in range(8)]

def run(name):
    assert name in plan["seed"]
    blob=(root/(name+"-views.json.gz")).read_bytes();batch=json.loads(gzip.decompress(blob))
    assert batch["split"]==name and len(batch["output"])==plan["groups"][name]*4
    for key,h in batch["hashes"].items():
        f=(root/key).resolve();assert f.is_relative_to(root.parents[1]) and hashlib.sha256(f.read_bytes()).hexdigest()==h,key
    visible=read(name+"-visible");out=[]
    for i,packet in enumerate(batch["output"]):
        assert i+1==packet["seq"]
        obs=decode(packet,name=="second")
        # Exact check only after decoding. Never patch or discard a mismatch.
        assert obs==visible["records"][i//4][i%4]
        if i%4==0:out.append([[] for _ in range(8)])
        for j,o in enumerate(obs):
            key=f"job-{j+1}";target=f"slot-{j+1}";generation=1
            if name in ("first","second"):
                key="req-"+sha(f"{name}/{i//4}/{key}".encode())[:20]
                generation=1+i//4+(1000 if name=="second" else 0)
            ack=None if not o["ack"] else dict(request=key,target=target,result=o["ack"])
            out[-1][j].append(dict(request=key,target=target,generation=generation,at=plan["ticks"][i%4],
                                   seq=1+i%4,symbol=plan["symbols"][o["symbol"]],receipt=ack))
    stats=dict(grabs=len(batch["output"]),stale=sum(f["attempt"] for f in batch["output"]),
        wallMs=np.percentile([f["ms"] for f in batch["output"]],[50,95,99]).round(4).tolist())
    result=dict(source=hashlib.sha256(blob).hexdigest(),stats=stats,groups=out)
    dst=root/(name+"-inputs.json")
    if dst.exists():assert read(name+"-inputs")==result
    else:
        with dst.open("x") as f:json.dump(result,f,separators=(",",":"))
    print(name,stats)

if __name__=="__main__":
    for name in sys.argv[1:]:run(name)
