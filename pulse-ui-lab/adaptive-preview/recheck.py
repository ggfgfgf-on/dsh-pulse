"""Verify immutable acquisition inputs and recompute the measurements without opening any window."""
from pathlib import Path
import gzip,hashlib,json,sys,tempfile,subprocess,shutil
import numpy as np
base=Path(__file__).resolve().parent
def read(n):return json.loads((base/(n+".json")).read_bytes())
def digest(b):return hashlib.sha256(b).hexdigest()
inputs=read("capture-version");lock=read("live-lock")
for name,expected in lock.items():
    original=("\n".join(inputs[name])+"\n").encode() if name in inputs else (base/name).read_bytes()
    assert digest(original)==expected,name
checks={}
with tempfile.TemporaryDirectory(prefix="pulse27-replay-") as folder:
    root=Path(folder)
    for name in ("score.py","plan.json","live-lock.json"):shutil.copy2(base/name,root/name)
    for group in ("first","second","guard","long"):
        count=positions=withdrawn=0;checks[group]={}
        shutil.copy2(base/(group+"-capture.json"),root)
        for index in read(group+"-capture"):
            file=base/index["file"];assert file.parent==base and file.name.startswith(group+"-") and file.suffix==".gz"
            data=file.read_bytes();assert digest(data)==index["hash"];shutil.copy2(file,root)
            r=json.loads(gzip.decompress(data));recorded=dict(r["paints"])
            assert not any("jpeg" in f or "memory" in f["result"] for f in r["frames"])
            assert len(r["updates"])<=r["hz"]*r["seconds"] and len(r["out"])<=len(r["updates"])
            assert all(x<y for x,y in zip(r["updates"],r["updates"][1:]))
            for feedback in r["out"]:
                frame=r["frames"][feedback["n"]-1];count+=1
                assert 0<=recorded[feedback["at"]]<=len(r["reference"]["marks"])
                assert frame["acquired"]==feedback["at"] and frame["result"]["targets"]==feedback["targets"]
                for t in feedback["targets"]:
                    assert bool(t["region"])==(t["state"] in ("following","candidate"))
                    if t["region"]:positions+=1
                    else:withdrawn+=1
        checks[group]=dict(feedback=count,positions=positions,withheld=withdrawn)
    subprocess.run([sys.executable,"-I","-B","score.py"],cwd=root,check=True,timeout=35,stdout=subprocess.DEVNULL)
    for name in ("results","summary"):assert json.loads((root/(name+".json")).read_bytes())==read(name),name
for filename,checksum in read("verify-lock").items():assert digest((base/filename).read_bytes())==checksum,filename
with tempfile.TemporaryDirectory(prefix="pulse27-final-") as verify:
    directory=Path(verify);shutil.copy2(base/"score.py",directory);shutil.copy2(base/"plan.json",directory);shutil.copy2(base/"verify-lock.json",directory/"live-lock.json")
    for e in read("verify-capture"):
        src=base/e["file"];assert src.parent==base and src.suffix==".gz";shutil.copy2(src,directory)
    sys.path.insert(0,str(directory));import score as scoring
    proof=[scoring.score("verify",e) for e in read("verify-capture")]
    assert len(proof)==4 and all(q["passed"] for q in proof)
    checks["verify"]=[{k:q[k] for k in ("index","starts","feedback","paused","late","wrong","load","reason","passed")} for q in proof]
api=read("capture-api");assert api["source"]==digest((base/"capture-api.cpp").read_bytes()) and len(api["cases"])==24
for result in api["cases"]:
    q=result["summary"];rows=result["frames"][1:];valid=[p for p in rows if p["ok"]]
    assert q["attempts"]==len(rows) and q["valid"]==len(valid)
    expected=next(row["frames"] for row in api["cases"] if row["summary"]["method"]=="ClientOnly" and row["summary"]["width"]==q["width"] and row["summary"]["source"]==q["source"])
    for p in valid:assert p["expected"]==p["actual"] and p["checksum"]==expected[p["n"]]["checksum"]>0
    for key in ["read","draw","total"]:
        a=[p[key] for p in valid];assert q[key]==(np.percentile(a,[50,95,100]).round(5).tolist() if a else [])
checks["api"]=dict(planned=24*24,attempts=sum(q["summary"]["attempts"] for q in api["cases"]),valid=sum(q["summary"]["valid"] for q in api["cases"]))
dest=base/"replay.json"
if dest.exists():assert checks==read("replay")
else:
    with dest.open("x") as f:json.dump(checks,f,indent=1)
print(checks)
