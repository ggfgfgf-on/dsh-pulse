from pathlib import Path
import tempfile,subprocess,json,sys,os,statistics,collections
base=Path(__file__).resolve().parent;fixture=base/"TextureSamples.cs";dst=base/"texture.json"
with tempfile.TemporaryDirectory(prefix="pulse31-guard-") as tmp:
    exe=Path(tmp)/"texture.exe";csc=Path(os.environ["WINDIR"])/"Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    subprocess.run([str(csc),"/nologo","/optimize+","/codepage:65001","/platform:x64","/r:System.Drawing.dll","/r:System.Web.Extensions.dll","/out:"+str(exe),str(fixture),str(base.parents[1]/"dsh-pulse/native/TextureGuard.cs")],timeout=20,check=True)
    data=json.loads(subprocess.check_output([str(exe)],timeout=30))
assert len(data)==288
for k in range(9):
    rows=[r for r in data if r["variant"]==k];print(k,dict(collections.Counter(r["result"] for r in rows)),round(statistics.median(r["us"] for r in rows),3))
if "record" in sys.argv:
    with dst.open("x") as f:json.dump(data,f,indent=1)
else:
    assert all((a["seed"],a["variant"],a["result"])==(b["seed"],b["variant"],b["result"]) for a,b in zip(data,json.loads(dst.read_bytes()),strict=True))
