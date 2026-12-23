from pathlib import Path
import json,hashlib,subprocess,sys,os,tempfile,statistics
base=Path(__file__).resolve().parent;target=base/"filter.json";src=base.parents[1]/"dsh-pulse/native/FastColors.cs"
prior="\n".join(json.loads((base/"previous.json").read_bytes())["native/FastColors.cs"])+"\n"
assert hashlib.sha256(prior.encode()).hexdigest()==json.loads((base.parent/"event-wake/release.json").read_bytes())["files"]["native/FastColors.cs"]
with tempfile.TemporaryDirectory(prefix="pulse29-filter-") as temp:
    root=Path(temp);old=root/"Previous.cs";old.write_bytes(prior.replace("FastColors","PreviousColors").encode())
    exe=root/"test.exe";compiler=Path(os.environ["WINDIR"])/"Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    subprocess.run([str(compiler),"/nologo","/codepage:65001","/platform:x64","/optimize+","/out:"+str(exe),"/r:System.Drawing.dll","/r:System.Web.Extensions.dll",str(src),str(old),str(base/"RecheckColor.cs")],timeout=20,check=True)
    rows=json.loads(subprocess.check_output([str(exe)],timeout=40))
assert len(rows)==480
for k in range(6):
    g=[r for r in rows if r["kind"]==k];print(k,len(g),sum(x["screened"] for x in g),sum(x["actual"]!=x["expected"] for x in g),[round(statistics.median(x[key] for x in g),3) for key in ("old","current")])
if "record" in sys.argv:
    with target.open("x") as f:json.dump(rows,f,indent=1)
else:
    saved=json.loads(target.read_bytes());assert all(all(r[k]==s[k] for k in ("kind","seed","color","expected","actual","screened")) for r,s in zip(rows,saved,strict=True))
