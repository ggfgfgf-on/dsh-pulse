from pathlib import Path
import json,gzip,hashlib,sys,tempfile,shutil,subprocess
base=Path(__file__).resolve().parent
def read(n):return json.loads((base/(n+".json")).read_bytes())
def sha(raw):return hashlib.sha256(raw).hexdigest()
archive=read("capture-version");log={}
for lock in ("live-lock","check-lock"):
    for name,h in read(lock).items():
        b=("\n".join(archive[name])+"\n").encode() if lock=="live-lock" and name in archive else (base/name).read_bytes()
        assert sha(b)==h,(lock,name)
with tempfile.TemporaryDirectory(prefix="pulse29-verify-") as tmp:
    root=Path(tmp)
    for n in ("plan.json","score.py","paired.py","check-lock.json","live-lock.json"):shutil.copy2(base/n,root)
    for group in ("pair","first","second","guard","check"):
        shutil.copy2(base/(group+"-capture.json"),root);feedback=late=dup=0;files=0;pixels=0;dropped=0;samples=0
        for rec in read(group+"-capture"):
            f=base/rec["file"];assert f.parent==base and f.suffix==".gz" and f.name.startswith(group+"-")
            raw=f.read_bytes();assert sha(raw)==rec["hash"];shutil.copy2(f,root);files+=1
            for r in json.loads(gzip.decompress(raw))["rows"]:
                ref={m["serial"]:m for m in r["reference"]["truth"]};seq={s["at"]:s for s in r["samples"]};sent={m["ordinal"]:m["at"] for m in r["feedback"]}
                assert not (r["audit"]["uia"] or r["late"] or r["foreign"]);prev=None;seen=set()
                for u in r["events"]:
                    samples+=1;stamp=seq[u["acquired"]]["serial"];expected=prev=="absent" and u["state"]=="present";prev=u["state"]
                    assert u["edge"]==expected and u["acquired"]<=u["ready"]<=u["sent"]
                    if expected and u["ordinal"] in sent:
                        target=ref[stamp];assert target["kind"]==1 or r["variant"]==10
                        assert r["variant"] not in (2,3,8,9,11);feedback+=1;dup+=int(stamp in seen);seen.add(stamp)
                        late+=int(sent[u["ordinal"]]>=r["origin"]+target["end"])
                for item in r["pairs"]:
                    assert not item["bad"] and not item["mismatches"];pixels+=item["count"]
                if r["events"]:dropped+=r["events"][-1]["skip"]
                assert not r["final"].get("region") and not r["final"].get("actionable")
        assert dup==0;log[group]=dict(files=files,frames=samples,reported=feedback,late=late,duplicate=dup,skips=dropped,bytes=pixels)
    for cmd in [["score.py"],["score.py","check"],["paired.py"]]:subprocess.run([sys.executable,"-I","-B",*cmd],cwd=root,timeout=25,check=True,stdout=subprocess.DEVNULL)
    for n in ["summary","results","check-results","paired"]:assert read(n)==json.loads((root/(n+".json")).read_bytes()),n
assert read("race")[0]["started"]==0 and read("race")[1]["hidden"]==0
dest=base/"replay.json"
if dest.exists():assert read("replay")==log
else:
    with dest.open("x") as f:json.dump(log,f,indent=1)
print(log)
