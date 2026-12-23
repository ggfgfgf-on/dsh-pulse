from pathlib import Path
import json,sys,tempfile,subprocess,os,statistics,hashlib
import numpy as np
base=Path(__file__).resolve().parent;core=base.parents[1]/"dsh-pulse/native/FastColors.cs"
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
source=base/"MarkTrial.cs";dst=base/"actions.json"
versions=[sha(source),sha(core)]
if dst.exists():
    data=json.loads(dst.read_bytes());assert data["versions"]==versions;rows=data["rows"]
else:
    with tempfile.TemporaryDirectory(prefix="pulse27-mark-") as tmp:
        compiler=Path(os.environ["WINDIR"])/"Microsoft.NET/Framework64/v4.0.30319/csc.exe";exe=Path(tmp)/"mark.exe"
        subprocess.run([str(compiler),"/nologo","/codepage:65001","/optimize+","/platform:x64","/out:"+str(exe),"/r:System.Drawing.dll","/r:System.Windows.Forms.dll","/r:System.Web.Extensions.dll",str(source),str(core)],timeout=15,check=True)
        rows=json.loads(subprocess.check_output([str(exe)],timeout=28))
assert len(rows)==120
for r in rows:
    expect="verified" if r["op"] in ("ordinary","moving","repeat","lost-ack") else "pending" if r["op"] in ("frozen","lost-receipt") else "withheld"
    assert r["state"]==expect and r["attempts"]==r["marks"]==int(expect!="withheld"),r
    assert r["inputs"]==r["controls"]==0
    if r["op"]=="moving":assert 10<=r["delta"]<=12
    if r["op"]=="recovered":assert r["phase"]=="candidate"
    if r["op"]=="duplicate":assert r["phase"]=="ambiguous"
    if r["op"]=="repeat":assert r["second"]
    if expect=="pending":assert r["logged"]!=r["pixels"]
issued=[r for r in rows if r["marks"]];counts={k:sum(r["state"]==k for r in rows) for k in ["verified","pending","withheld"]}
timing={k:np.percentile([r[k] for r in issued],[50,95,100]).round(5).tolist() for k in ("observe","apply","readback","total")}
result=dict(versions=versions,rows=rows,counts=counts,issued=len(issued),timing=timing);print(counts,len(issued),timing)
if dst.exists():assert data==result
elif "record" in sys.argv:
    with dst.open("x") as f:json.dump(result,f,indent=1,allow_nan=False)
