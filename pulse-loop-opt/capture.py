import json,os,sys,tempfile,subprocess
from pathlib import Path
root=Path(__file__).resolve().parent
plan=json.loads((root/"plan.json").read_text(encoding="utf-8-sig"))["window"]
out=root/"data"/"own-window.csv.gz"
smoke="--smoke" in sys.argv
with tempfile.TemporaryDirectory(prefix="pulse-replay-") as tmp:
    csc=Path(os.environ["SystemRoot"])/"Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    exe=Path(tmp)/"OwnWindow.exe"
    subprocess.run([str(csc),"/nologo","/optimize+","/codepage:65001","/r:System.Drawing.dll","/r:System.Windows.Forms.dll","/out:"+str(exe),str(root/"OwnWindow.cs")],check=True,timeout=18)
    target=Path(tmp)/"test.gz" if smoke else out
    if target.exists(): raise FileExistsError(target)
    subprocess.run([str(exe),str(1 if smoke else plan["count"]),str(2800 if smoke else plan["duration"]),str(991 if smoke else plan["firstSeed"]),str(target)],check=True,timeout=195)
    print("bytes",target.stat().st_size)
