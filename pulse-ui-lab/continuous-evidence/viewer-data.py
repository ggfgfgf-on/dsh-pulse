"""Show a bounded set of actual JPEGs and measured series, no generated trajectory points."""
from pathlib import Path
import base64,json,gzip,hashlib
base=Path(__file__).resolve().parent
def read(s):return json.loads((base/(s+".json")).read_bytes())
panels=[];total=0;hand=[]
for tag in ["first","second","third","fourth"]:
    rows=read(tag+"-result")["records"]
    for row,s in zip(read(tag+"-capture"),rows,strict=True):
        raw=(base/row["file"]).read_bytes();assert hashlib.sha256(raw).hexdigest()==row["hash"]
        run=json.loads(gzip.decompress(raw));frames=run["frames"];series=run["truth"]["samples"]
        assert run["seed"]==s["seed"];total+=len(frames)
        n=len(frames);item=dict(split=tag,seed=s["seed"],kind=s["kind"],n=n,changed=s["uiaChanged"],
          transition=round(s["transition"],3),held=s.get("held",0),records=[],snapshots=[],
          reasons=[s[k]["reason"] for k in ["standard","visual","fused"]],ends=[s[k]["n"] for k in ["standard","visual","fused"]])
        j=0;breakAt=item["ends"][-1];anchor=min(n-1,breakAt)
        for i,f in enumerate(frames):
            while j+1<len(series) and series[j+1]["at"]<=f["readyMs"]:j+=1
            current=series[j]
            item["records"].append([f["atMs"],f["readyMs"],current["box"],
              *[run[k]["boxes"][i] if i<run[k]["matched"] else None for k in ("standard","visual","fused")],
              round(current["angle"],1),round(current["scale"],3),current["instance"]])
        for k in sorted(set([0,s["view"]["frame"],anchor,n-1])):
            encoded=frames[k]["jpeg"];b=base64.b64decode(encoded,validate=True);assert b[:2]==b"\xff\xd8"
            item["snapshots"].append([k,[encoded[v:v+900] for v in range(0,len(encoded),900)]])
        if run["kind"] in ("clone","hidden","swap"):
            hand.append(dict(seed=run["seed"],kind=run["kind"],held=item["held"],part=tag,n=breakAt,
                firstUnconfirmed=round(frames[breakAt]["readyMs"]-item["transition"],2),
                detected=round(frames[min(n-1,breakAt+item["held"])]["readyMs"]-item["transition"],2)))
        panels.append(item)
for name,doc in [("events",hand),("viewer-data",panels)]:
    path=base/(name+".json")
    if path.exists():assert read(name)==doc
    else:
        with path.open("x") as f:json.dump(doc,f,indent=1,allow_nan=False)
print("complete",len(panels),total,sum(len(p["snapshots"]) for p in panels))
