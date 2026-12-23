from pathlib import Path
import tempfile,subprocess,json,sys,os,statistics,collections
base=Path(__file__).resolve().parent;fixture=base/"Samples.cs";dst=base/"samples.json"
with tempfile.TemporaryDirectory(prefix="pulse32-sample-") as tmp:
    exe=Path(tmp)/"samples.exe";csc=Path(os.environ["WINDIR"])/"Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    # The final partial class only routes a user command; keep the matcher source identical.
    original=(base.parents[1]/"dsh-pulse/native/Exemplar.cs").read_text(encoding="utf8")
    matcher=Path(tmp)/"Exemplar.cs";matcher.write_text(original.split("sealed partial class Studio {")[0],encoding="utf8")
    subprocess.run([str(csc),"/nologo","/optimize+","/codepage:65001","/platform:x64","/r:System.Web.Extensions.dll","/out:"+str(exe),str(fixture),str(matcher)],timeout=20,check=True)
    data=json.loads(subprocess.check_output([str(exe)],timeout=35))
rows=data["all"];assert len(rows)==8*5*24 and all(t["state"]=="present" for t in rows if t["style"]==0 and t["shift"]==0)
for r in [0,2,4,6,8]:
    subset=[v for v in rows if v["radius"]==r]
    print(r,"present by shift",[sum(v["state"]=="present" and v["shift"]==s and v["style"]==0 for v in subset) for s in range(13)],"styles",[sum(v["state"]=="present" and v["style"]==s for v in subset) for s in range(1,12)])
if "record" in sys.argv:
    with dst.open("x") as f:json.dump(data,f,indent=1)
else:
    previous=json.loads(dst.read_bytes());assert previous["icons"]==data["icons"]
    assert all({**a,"us":0}=={**b,"us":0} for a,b in zip(rows,previous["all"],strict=True))
