from pathlib import Path
import os,json,tempfile,subprocess,sys
plan=json.loads(Path("protocol.json").read_text(encoding="utf8"));smoke="--smoke" in sys.argv
with tempfile.TemporaryDirectory(prefix="pulse-raster-") as tmp:
    exe=Path(tmp)/"Fixture.exe"; csc=Path(os.environ["SystemRoot"])/"Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    subprocess.run([str(csc),"/nologo","/platform:x64","/codepage:65001","/optimize+","/r:System.Drawing.dll","/r:System.Windows.Forms.dll","/out:"+str(exe),"Memory.cs"],check=True,timeout=15)
    output=Path(tmp)/"sample.gz" if smoke else Path("external.gz")
    assert not output.exists()
    subprocess.run([str(exe),str(output),str(2 if smoke else plan["external"]["groups"]),str(801 if smoke else plan["external"]["seed"])],check=True,timeout=130)
    print(output.name,output.stat().st_size,flush=True)
