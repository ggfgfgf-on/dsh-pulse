"""Compile and record only the program-owned window after lock.json is frozen."""
from pathlib import Path
import os,sys,tempfile,subprocess,json
P=json.loads(Path("protocol.json").read_text())
smoke="--smoke" in sys.argv
if not smoke:assert Path("lock.json").is_file() and not Path("external.gz").exists()
with tempfile.TemporaryDirectory(prefix="filter-capture-") as tmp:
    exe=Path(tmp)/"Filter.exe";dest=Path("debug-smoke.gz") if smoke else Path("external.gz")
    csc=Path(os.environ["SystemRoot"])/"Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    subprocess.run([str(csc),"/nologo","/platform:x64","/optimize+","/codepage:65001","/r:System.Drawing.dll","/r:System.Windows.Forms.dll","/out:"+str(exe),"FilterForm.cs"],check=True,timeout=20)
    count=2 if smoke else P["externalGroups"];seed=917631 if smoke else P["externalSeed"]
    subprocess.run([str(exe),str(dest),str(count),str(seed)],check=True,timeout=180)
    assert dest.is_file() and dest.stat().st_size>1000;print(dest.name,dest.stat().st_size,flush=True)
    if smoke:
        from external_data import read_capture
        groups,frames=read_capture(dest);assert len(groups)==count and frames>=38*count;print("Smoke decoder",len(groups),frames,"first events",len(groups[0][0]["events"]))
