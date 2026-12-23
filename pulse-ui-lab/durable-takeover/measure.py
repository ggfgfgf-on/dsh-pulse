import sys,os,subprocess,time,statistics,pathlib,json,random
from pathlib import Path
folder=Path("../../dsh-pulse/visual").resolve();watched=(folder/"scene_bank.py").resolve()
modes={"default":["-I","-B","-u"],"minimal":["-I","-B","-u","-S"],"trim":["-I","-B","-u","-X","no_debug_ranges"],"lean":["-I","-B","-u","-S","-X","no_debug_ranges"]}
for k in modes:assert sys.platform=="win32"
init="import sys;sys.path.insert(0,"+repr(str(folder))+");import scene_bank as bank;bank.cv2.setNumThreads(1);bank.cv2.ocl.setUseOpenCL(False);print(bank.cv2.__version__,bank.np.__version__,flush=True);sys.stdin.readline()"
unsited="import sys,os;sys.path.append(os.path.join(sys.prefix,'Lib','site-packages'));"
lines={k:[] for k in modes}
rng=random.Random(45039)
for _ in range(12):
    order=list(modes);rng.shuffle(order)
    for k in order:
        begin=time.perf_counter_ns()
        with subprocess.Popen([sys.executable,*modes[k],"-c",(unsited if "-S" in modes[k] else "")+init],stdout=subprocess.PIPE,stdin=subprocess.PIPE,text=True,creationflags=subprocess.CREATE_NO_WINDOW) as p:
            try:
                s=p.stdout.readline().strip();lines[k].append(round((time.perf_counter_ns()-begin)/1e6,4));assert s=="4.10.0 1.26.4",s
            finally:p.communicate("end\n",timeout=6)
            assert p.returncode==0
print({k:[statistics.median(rows),min(rows),max(rows)] for k,rows in lines.items()})
with open("import-cost.json","x") as f:json.dump(lines,f,indent=1)
