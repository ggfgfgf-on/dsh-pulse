import json,sys,gzip,struct,tempfile,subprocess,hashlib,os,math,bisect
from pathlib import Path
import cv2,numpy as np
base=Path(__file__).resolve().parent;lab=base.parent/"visual-discovery";vis=base.parents[1]/"dsh-pulse/visual";sys.path.insert(0,str(vis))
from live_follow import decode
def read(p):return json.loads(p.read_bytes())
def pct(a):return np.percentile(a,[50,95,100]).round(6).tolist()
binary=bytearray();sources=[];bench=[];verified=[];runs=[]
for k in range(3):
    item=next(x for x in read(lab/"final-capture.json") if x["index"]==k);data=(lab/item["file"]).read_bytes()
    assert hashlib.sha256(data).hexdigest()==item["hash"];record=json.loads(gzip.decompress(data))["record"][0];sources.append(record)
    binary.extend(struct.pack("<i",len(record["frames"])))
    for fr in record["frames"]:
        img=cv2.cvtColor(decode(fr),cv2.COLOR_BGR2BGRA);binary.extend(struct.pack("<d",fr["acquired"]-record["origin"]));binary.extend(img.tobytes())
with tempfile.TemporaryDirectory(prefix="pulse26-replay-") as t:
    exe=Path(t)/"color.exe";csc=Path(os.environ["WINDIR"])/"Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    subprocess.run([str(csc),"/nologo","/optimize+","/platform:x64","/out:"+str(exe),"/r:System.Drawing.dll","/r:System.Web.Extensions.dll",str(vis.parent/"native/FastColors.cs"),str(base/"ColorBench.cs")],check=True,timeout=15)
    out=subprocess.check_output([str(exe)],input=binary,timeout=30).splitlines()
assert len(out)==3
for k,(source,line) in enumerate(zip(sources,out)):
    scores=json.loads(line);origin=source["origin"];marks=source["reference"]["marks"];clock=[a["at"] for a in marks]
    assert len(scores)==9*48
    for row in scores:
        if row["pass"]:bench.append(row["elapsed"]);assert row["rows"]==scores[row["i"]]["rows"]
    vals={key:dict(boxes=0,wrong=0,withheld=0,new=0,errors=[]) for key in ("managed","opencv")}
    for i,r in enumerate(scores[:48]):
        if "debug" in sys.argv:
            for j,t in enumerate(r["rows"] or []):
                if not t["region"] and source["out"][i]["targets"][j]["region"]:print(k,i,j,t["state"])
        if r["why"]:print("stopped",k,i,r["why"]);raise ValueError("required case failed")
        frame=source["frames"][i];m=marks[max(0,bisect.bisect_right(clock,frame["ready"]-origin)-1)]
        red=(m["x"],m["y"]);blue=(m["x2"],m["y2"]);green=(244,219);centers=[[red,blue,green],[blue,red],[red,green]][k]
        for path,rows in [("managed",r["rows"]),("opencv",source["out"][i]["targets"])]:
            for j,t in enumerate(rows):
                a=vals[path];box=t["region"]
                if box is None:a["withheld"]+=1;continue
                err=math.dist(((box[0]+box[2])*.24,(box[1]+box[3])*.144),centers[j]);a["errors"].append(round(err,4));a["boxes"]+=1
                a["wrong"]+=int(err>9 or (j==1 and k==1 and m["hidden"]) or (j==0 and k==2 and m["duplicate"]))
                a["new"]+=int(t["state"]=="candidate")
    for a in vals.values():a["error"]=pct(a.pop("errors"))
    verified.append(dict(scene=k,metrics=vals,digest=hashlib.sha256(json.dumps([p["rows"] for p in scores[:48]],sort_keys=True).encode()).hexdigest()))
    runs.append([x["elapsed"] for x in scores]);print(k,vals)
print("kernel",pct(bench),"first",runs[0][0])
result=dict(samples=verified,ms=pct(bench),first=runs[0][0],measurements=runs,frames=len(bench))
if sys.argv[1:] in (["record"],["reference"]):
    with (base/("native.json" if sys.argv[1]=="record" else "reference.json")).open("x") as f:json.dump(result,f,indent=1)
elif (base/"native.json").exists():assert verified==read(base/"native.json")["samples"]
