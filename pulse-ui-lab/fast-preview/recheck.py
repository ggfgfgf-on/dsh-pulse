"""Reconcile the captured editions, native observations and original published states."""
from pathlib import Path
import json,gzip,hashlib,sys,subprocess,collections,statistics,tempfile,shutil
base=Path(__file__).resolve().parent
def get(n):return json.loads((base/(n+".json")).read_bytes())
def sha(b):return hashlib.sha256(b).hexdigest()
prior=get("capture-version");locked=get("live-lock");cfg=get("plan");replay={}
for name,h in locked.items():
    data=("\n".join(prior[name])+"\n").encode() if name in prior else (base/name).read_bytes()
    assert sha(data)==h,name
with tempfile.TemporaryDirectory(prefix="pulse26-proof-") as owned:
    temp=Path(owned);(temp/"score.py").write_bytes(("\n".join(prior["score.py"])+"\n").encode())
    for n in ("live-lock.json","plan.json"):shutil.copy2(base/n,temp)
    for group in ("first","second","guard"):
        shutil.copy2(base/(group+"-capture.json"),temp);observations=held=packets=feedback=0
        for item in get(group+"-capture"):
            file=base/item["file"];assert file.parent==base and file.suffix==".gz" and file.name.startswith(group+"-")
            shutil.copy2(file,temp);raw=file.read_bytes();assert sha(raw)==item["hash"]
            row=json.loads(gzip.decompress(raw));frames=row["frames"];out=row["out"];fast=row["method"].startswith("fast")
            latest=row["updates"];assert all(b>a for a,b in zip(latest,latest[1:]))
            assert not fast or not row["final"].get("canRecheck")
            # Only the old JPEG baseline sends previews to the worker. Native decisions
            # can be checked against the observed boxes and independent reference log.
            if not fast:
                red=dict(color="red",shape="circle");blue=dict(color="blue",shape="square");green=dict(color="green",shape="circle")
                terms=[[red,blue,green],[blue,red],[red,green]][row["index"]]
                packet=[dict(queries=terms)]+[dict(jpeg=p["jpeg"],width=p["width"],height=p["height"],at=p["acquired"]-row["origin"]) for p in frames]
                proc=subprocess.check_output([sys.executable,"-I","-u","-B",str(base.parents[1]/"dsh-pulse/visual/find_targets.py")],input="".join(json.dumps(d)+"\n" for d in packet).encode(),timeout=12)
                baseline=proc.splitlines();assert baseline[0]==b"ready"
            packets+=len(frames);feedback+=len(out)
            for s in out:
                f=frames[s["ordinal"]-1];assert s["acquired"] in latest and f["acquired"]==s["acquired"]
                candidate=f["result"] if fast else json.loads(baseline[s["ordinal"]])
                assert candidate["targets"]==s["targets"]
                for t in s["targets"]:
                    if t["region"] is None:held+=1
                    else:observations+=1
            assert row["afterStop"]==0 and all(not q.get("region") and not q.get("identityVerified") and not q.get("actionable") for q in row["checks"])
        replay[group]=dict(observations=observations,withheld=held,inputs=packets,published=feedback)
    subprocess.run([sys.executable,"-I","-B","score.py"],check=True,timeout=40,cwd=temp,stdout=subprocess.DEVNULL)
    for n in ("results.json","summary.json"):assert json.loads((temp/n).read_bytes())==get(n[:-5]),n
finish=get("finish-version")
for name,h in get("finish-lock").items():
    data=("\n".join(finish[name])+"\n").encode() if name in finish else (base/name).read_bytes()
    assert sha(data)==h,name
subprocess.run([sys.executable,"-I","-B","score.py","finish"],check=True,cwd=base,timeout=20,stdout=subprocess.DEVNULL)
if (base/"replay.json").exists():assert get("replay")==replay
else:
    with (base/"replay.json").open("x") as f:json.dump(replay,f,indent=1)
print(replay)
