from pathlib import Path
import os,json,sys,subprocess,tempfile,statistics,hashlib
import numpy as np
base=Path(__file__).resolve().parent
prefix=Path(os.environ["ProgramFiles(x86)"])/"Microsoft Visual Studio/2022/BuildTools/VC/Auxiliary/Build/vcvars64.bat"
plan=json.loads((base/"plan.json").read_bytes())
def pct(a):return np.percentile(a,[50,95,100]).round(5).tolist() if a else []
pilot="record" not in sys.argv
results=[]
with tempfile.TemporaryDirectory(prefix="pulse27-api-") as work:
    cmd=["cmd.exe","/d","/c",'call "'+str(prefix)+'" >nul && cl /nologo /EHsc /std:c++17 /O2 /DUNICODE /D_UNICODE /utf-8 /Fe:measure.exe "'+str(base/"capture-api.cpp")+'" /link d3d11.lib windowsapp.lib user32.lib gdi32.lib']
    subprocess.run("cmd.exe /d /c "+cmd[-1],cwd=work,timeout=50,check=True)
    pairs=[(w,h,False) for w,h in plan["sizes"]]+[(w,h,True) for w,h in plan["sizes"]]
    for i,(width,height,layered) in enumerate(pairs[-1:] if pilot else pairs):
        for index in ([0,1,2] if i%2==0 else [2,1,0]):
            args=[str(Path(work)/"measure.exe"),str(width),"4" if pilot else "24",str(index),str(int(layered))]
            p=subprocess.run(args,capture_output=True,text=True,timeout=22,cwd=work)
            if pilot:print(p.stdout,p.stderr,flush=True)
            rows=[];setup=None
            for line in p.stdout.splitlines():
                a=line.split()
                if a[0]=="setup":setup=float(a[1]);continue
                assert a[0]=="frame";v=list(map(float,a[1:]))
                rows.append(dict(n=int(v[0]),ok=bool(v[1]),expected=int(v[2]),actual=int(v[3]),draw=v[4],read=v[5],reduce=v[6],total=v[7],old=int(v[8]),checksum=int(v[9])))
            valid=[r for r in rows[1:] if r["ok"]];assert all(r["actual"]==r["expected"] for r in valid)
            summary=dict(method=["PrintWindow","WGC","ClientOnly"][index],width=width,height=height,setup=setup,code=p.returncode,error=p.stderr[:140],
                         source="composed" if layered else "gdi",attempts=len(rows[1:]),valid=len(valid),old=sum(r["old"] for r in rows[1:]),
                         draw=pct([r["draw"] for r in valid]),read=pct([r["read"] for r in valid]),total=pct([r["total"] for r in valid]))
            print(summary,flush=True);results.append(dict(summary=summary,frames=rows))
if not pilot:
    with (base/"capture-api.json").open("x") as f:json.dump(dict(source=hashlib.sha256((base/"capture-api.cpp").read_bytes()).hexdigest(),cases=results),f,indent=1)
