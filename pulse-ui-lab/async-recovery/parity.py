"""Offline paired cost and output parity, with v43 code in a short-lived module directory."""
from pathlib import Path
import sys,json,time,gzip,hashlib,numpy as np,tempfile,importlib,statistics,os
base=Path(__file__).resolve().parent;root=base.parents[1];prev=base.parent/"application-proof";core=root/"dsh-pulse/visual"
sys.path.insert(0,str(core))
def read(d,n):return json.loads((d/(n+".json")).read_bytes())
def sha(b):return hashlib.sha256(b).hexdigest()
def save(n,record):
    p=base/(n+".json")
    if p.exists():assert read(base,n)==record
    else:
        with p.open("x") as f:json.dump(record,f,indent=1,allow_nan=False)
def pcts(a):return np.percentile(a,[50,95,100]).round(5).tolist()
old=read(base,"previous");v=read(prev,"release");expected=read(base,"plan")["source"];assert expected==sha((prev/"release.json").read_bytes())
with tempfile.TemporaryDirectory(prefix="pulse44-parity-") as directory:
    dest=Path(directory);sys.path.insert(0,directory)
    for name in ("scene_bank.py","view_bank.py"):
        key="visual/"+name;data=("\n".join(old[key])+"\n").encode();assert sha(data)==v["files"][key];(dest/name).write_bytes(data)
    frozen=importlib.import_module("scene_bank");sys.modules.pop("scene_bank");sys.modules.pop("view_bank");sys.path.insert(0,str(core))
    live=importlib.import_module("scene_bank");assert Path(live.__file__).parent==core
    live.cv2.setNumThreads(1);live.cv2.ocl.setUseOpenCL(False)
    pairs=[];counts=[0,0];nextTimes=[[],[]];variants=[frozen,live]
    for collection,tag in [(prev,"confirm"),(base.parent/"visual-scene","extra")]:
        training=read(collection,tag+"-training")["views"];groups=None if tag=="confirm" else read(collection,"final-plan")["groups"]
        for j,m in enumerate(read(collection,tag+"-capture")):
            if tag=="confirm" and m["arm"]!="ready":continue
            b=(collection/m["file"]).read_bytes();assert sha(b)==m["hash"];r=json.loads(gzip.decompress(b));g=[[0],[1]] if groups is None else groups[m["index"]]
            values=[training[k] for arm in g for k in arm];banks=[mod.SceneBank(values,list(map(len,g))) for mod in variants]
            flags=[];costs=[[],[]];initial=[];last=0;used=[0,0]
            for t,o in enumerate(r["out"]):
                n=o["n"];img=live.decode(r["frames"][n-1]);outputs=[None,None]
                for k in ((0,1) if (t+len(pairs))%2 else (1,0)):
                    bank=banks[k];begin=time.perf_counter_ns();z=bank.step(img,o["at"]-r["origin"],None,n!=last+1);cost=(time.perf_counter_ns()-begin)/1e6
                    costs[k].append(cost);outputs[k]=z["targets"];counts[k]+=1
                assert outputs[0]==outputs[1]==o["targets"],(m["file"],n);last=n
                if t==0:initial=[sum(len(v) for a in b.slots for v in a.bank.fine.values()) for b in banks]
            for k in (0,1):nextTimes[k].extend(costs[k][1:]);used[k]=sum(len(v) for a in banks[k].slots for v in a.bank.fine.values())
            pairs.append(dict(input=m["file"],frames=len(r["out"]),first=[round(a[0],5) for a in costs],initial=initial,end=used,rest=[pcts(x[1:]) for x in costs]))
    assert counts[0]==counts[1] and all(t["end"][1]<=t["end"][0] for t in pairs)
    result=dict(windows=len(pairs),frames=counts[0],first=[pcts([w["first"][k] for w in pairs]) for k in (0,1)],steady=[pcts(v) for v in nextTimes],
        initial=[sum(w["initial"][k] for w in pairs) for k in (0,1)],end=[sum(w["end"][k] for w in pairs) for k in (0,1)],details=pairs)
    print({k:v for k,v in result.items() if k!="details"})
    if sys.argv[1:]==["record"]:save("parity",result)
    else:
        rec=read(base,"parity");assert all(rec[k]==result[k] for k in ("frames","windows","initial","end"))
