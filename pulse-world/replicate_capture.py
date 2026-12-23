"""A separately seeded native-window replay. Protocol and weights are frozen."""
from pathlib import Path
import subprocess,tempfile,os,json
cfg=json.loads(Path("replication-plan.json").read_text())
assert Path("lock.json").is_file() and not Path("replication.gz").exists()
with tempfile.TemporaryDirectory(prefix="pw-rep-") as tmp:
    exe=Path(tmp)/"Memory.exe";compiler=Path(os.environ["SystemRoot"])/"Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    src=Path("Memory.cs");assert Path("lock.json").read_text(encoding="utf-8").find("Memory.cs")>=0
    subprocess.run([str(compiler),"/nologo","/platform:x64","/codepage:65001","/optimize+","/r:System.Drawing.dll","/r:System.Windows.Forms.dll","/out:"+str(exe),str(src)],check=True,timeout=20)
    subprocess.run([str(exe),"replication.gz",str(cfg["groups"]),str(cfg["seed"])],check=True,timeout=140)
print("new capture ready",Path("replication.gz").stat().st_size)
