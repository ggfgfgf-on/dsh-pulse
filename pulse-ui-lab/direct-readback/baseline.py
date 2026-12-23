from pathlib import Path
import gzip,json,hashlib,sys
import numpy as np
base=Path(__file__).resolve().parent;prior=base.parent/"event-wake"
def percentile(a):return np.percentile(a,[50,95,100],axis=0).round(5).tolist()
result={}
for key in ("event","60","auto"):
    samples=[]
    for group in ("first","second"):
        for entry in json.loads((prior/(group+"-capture.json")).read_bytes()):
            if entry["method"]!=key:continue
            raw=(prior/entry["file"]).read_bytes();assert hashlib.sha256(raw).hexdigest()==entry["hash"]
            r=json.loads(gzip.decompress(raw))["rows"][0];o=r["origin"];truth={x["serial"]:x for x in r["reference"]["truth"]}
            ids={q["at"]:q["serial"] for q in r["samples"]};sent={s["ordinal"]:s["at"] for s in r["feedback"]}
            for t in r["events"]:
                if not t["edge"]:continue
                a=truth[ids[t["acquired"]]];m=[o+a["start"],t["acquired"],t["ready"],t["sent"],sent[t["ordinal"]]]
                samples.append([a["span"],*np.diff(m),m[-1]-m[0]])
    mat=np.array(samples);result[key]=dict(n=len(mat),all=percentile(mat[:,1:]),short=percentile(mat[mat[:,0]<=16,1:]))
file=base/"baseline.json"
if file.exists():assert json.loads(file.read_bytes())==result
else:
    with file.open("x") as f:json.dump(result,f,indent=1)
print({k:v["all"][0] for k,v in result.items()})
