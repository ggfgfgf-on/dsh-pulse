"""Rebuild all measurements from frozen event and paint logs. No application access."""
import sys,json,hashlib,subprocess,tempfile,shutil,gzip,statistics
from pathlib import Path
base=Path(__file__).resolve().parent
def read(name):return json.loads((base/(name+".json")).read_bytes())
def sha(body):return hashlib.sha256(body).hexdigest()
def write(name,value):
    file=base/(name+".json")
    if file.exists():assert read(name)==value,name
    else:
        with file.open("x") as f:json.dump(value,f,indent=1,allow_nan=False)
orig=read("capture-version");summary={}
for lock in ["live-lock","check-lock"]:
    for file,digest in read(lock).items():
        b=("\n".join(orig[file])+"\n").encode() if lock=="live-lock" and file in orig else (base/file).read_bytes()
        assert sha(b)==digest,(lock,file)
with tempfile.TemporaryDirectory(prefix="pulse28-replay-") as tmp:
    folder=Path(tmp)
    for n in ("plan.json","score.py","live-lock.json","check-lock.json"):shutil.copy2(base/n,folder)
    for g in ("first","second","guard","repeat","check"):
        shutil.copy2(base/(g+"-capture.json"),folder);frames=hits=blocks=alerts=0;starts=[];ends=[]
        for rec in read(g+"-capture"):
            path=base/rec["file"];assert path.parent==base and path.name.startswith(g+"-") and path.suffix==".gz"
            assert sha(path.read_bytes())==rec["hash"];shutil.copy2(path,folder)
            raw=json.loads(gzip.decompress(path.read_bytes()))
            for j,row in enumerate(raw["rows"]):
                assert j==row["pass"]==row["reference"]["pass"]
                assert not row["initial"]["appearances"] and not row["initial"].get("region")
                stamps={s["at"]:s for s in row["samples"]};delivered={s["ordinal"]:s["at"] for s in row["feedback"]}
                frames+=len(row["events"]);blocks+=1;starts.append(row["origin"]);ends.append(row["stop"]["at"])
                seen=None;last=-1;registry={p["serial"]:p for p in row["reference"]["truth"]}
                for event in row["events"]:
                    sample=stamps[event["acquired"]];key=sample["serial"];assert key>=last;last=key
                    assert (seen=="absent" and event["state"]=="present")==event["edge"];seen=event["state"]
                    if event["edge"] and event["ordinal"] in delivered:
                        alerts+=1;assert key in registry and registry[key]["kind"]==1
                        p=registry[key];t=delivered[event["ordinal"]]-row["origin"]
                        hits+=int(p["start"]<=t<p["end"])
                assert not row["late"] and not row["foreign"] and not row["audit"]["uia"]
        summary[g]=dict(segments=blocks,frames=frames,appearances=alerts,timely=hits)
        if g=="repeat":
            assert len(starts)==10 and all(t>w for t,w in zip(starts[1:],ends))
            summary[g]["spanMs"]=round(ends[-1]-starts[0],3)
            summary[g]["activeMs"]=round(sum(b-a for a,b in zip(starts,ends)),3)
    for args in [[],["check"]]:subprocess.run([sys.executable,"-I","-B","score.py",*args],cwd=folder,check=True,timeout=40,stdout=subprocess.DEVNULL)
    for name in ("results","summary","check-results"):assert json.loads((folder/(name+".json")).read_bytes())==read(name),name
acts=read("actions")["rows"];assert len(acts)==20
for r in acts:
    final=r["final"];events=final["events"];n=len(events);k=r["kind"];assert n<=1 and n==final["marked"]
    if n:assert all(events[0][x] for x in ("accept","trusted","within"))
    if k in ("normal","moved","lateAck"):
        assert n==len(final["ledger"])==1 and r["status"]=="verified" and r["outputs"][-1]["read"]["green"]>0
        if k=="lateAck":assert len(r["outputs"])==2 and not r["outputs"][0]["record"]["ledger"]
        if k=="moved":assert r["a"]["start"]["xy"]!=r["b"]["xy"]==r["c"]["read"]["xy"]
    elif k in ("noAck","frozen"):assert n==1 and r["status"]=="pending" and bool(final["ledger"])!=bool(r["outputs"][-1]["read"]["green"])
    else:
        assert n==0 and not r["outputs"]
        if k=="lateGone":assert r["b"]["xy"] and not r["c"]["read"]["xy"]
summary["actions"]=dict(n=len(acts),clicked=sum(x["final"]["marked"] for x in acts),verified=sum(x["status"]=="verified" for x in acts),pending=sum(x["status"]=="pending" for x in acts))
assert read("race")[0]["started"]==0 and read("race")[1]["hidden"]==0
write("replay",summary);print(summary)
