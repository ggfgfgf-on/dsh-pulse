"""Online driver. Only dispatch.txt (arm and model seed) and the live camera feed enter sampling."""
import argparse, base64, ctypes, gzip, json, os, platform, subprocess, sys, tempfile, time
from pathlib import Path
import numpy as np
import torch
from stream import P, Tracker, decode, following, setup, parity, sha


def stamp():
    value = ctypes.c_longlong()
    if not ctypes.windll.kernel32.QueryPerformanceCounter(ctypes.byref(value)):
        raise OSError("QueryPerformanceCounter")
    return value.value * 1000. / FREQ.value


def exchange(process, cmd, expected, paints):
    if cmd:
        process.stdin.write(cmd + "\n")
        process.stdin.flush()
    while True:
        line = process.stdout.readline()
        if not line:
            raise RuntimeError("TargetWindow stopped before " + expected)
        fields = line.split()
        if fields[0] == "F":
            assert int(fields[2]) == len(paints)
            paints.append(float(fields[4]))
            continue
        if fields[0] != expected:
            raise RuntimeError((expected,fields[:4]))
        return fields


def one_trial(proc, index, arm, seed, bank):
    tracker = Tracker(arm,bank[seed])
    paints = []
    start = exchange(proc,"G","B",paints)
    assert int(start[1]) == index
    origin = float(start[3])
    samples = []; target = 0; last_click = -1e12
    budget = 64 if arm=="dense" else 13
    for j in range(budget):
        request = stamp()
        assert 0 <= target <= 63
        fields = exchange(proc,"S "+str(target),"S",paints)
        arrival = stamp()
        assert (int(fields[1]),int(fields[2])) == (index,j)
        tick = int(fields[3]); cap, done = map(float,fields[4:6])
        assert target<=tick<=64 and request<=cap<=done<=arrival and paints[tick]<=cap
        raw = base64.b64decode(fields[6],validate=True) if fields[6]!="-" else b""
        decodeStartNs=time.perf_counter_ns()
        rgb, lamp, contrast = decode(raw)
        decoded=stamp();decodeMs=(time.perf_counter_ns()-decodeStartNs)/1e6
        inferenceStartNs=time.perf_counter_ns()
        prediction=tracker.step(rgb,contrast,cap,paints[tick])
        computed=stamp();inferenceMs=(time.perf_counter_ns()-inferenceStartNs)/1e6
        scheduleStartNs=time.perf_counter_ns()
        nxt=following(arm,j,target,prediction,cap-origin-16*target) if j+1<budget else None
        scheduleMs=(time.perf_counter_ns()-scheduleStartNs)/1e6
        trigger=lamp and cap-last_click>=P["refractoryMs"]
        decision=stamp()
        ack = None
        if trigger:
            a = exchange(proc,"A","A",paints)
            returned = stamp()
            assert (int(a[1]),int(a[2])) == (index,j)
            last_click = float(a[4])
            ack = dict(sampleShot=j,tick=int(a[3]),handler=last_click,paint=float(a[5]),returned=returned,decision=decision)
            assert decision<=last_click<=ack["paint"]<=returned
        samples.append(dict(shot=j,target=target,tick=tick,request=request,cap=cap,done=done,
                            arrival=arrival,decodeMs=decodeMs,decoded=decoded,computed=computed,inferenceMs=inferenceMs,scheduleMs=scheduleMs,decision=decision,
                            raw=fields[6],lamp=lamp,contrast=contrast,prediction=prediction,ack=ack))
        target=nxt
    end=exchange(proc,"E","E",paints)
    assert int(end[1])==index and len(paints)==65
    return dict(trial=index,arm=arm,modelSeed=seed,zero=origin,paints=paints,samples=samples)


def collect(folder,pilot):
    from freeze_sources import verify as verify_run_lock
    assert verify_run_lock(folder)["pilot"] == pilot
    global FREQ
    FREQ=ctypes.c_longlong()
    assert ctypes.windll.kernel32.QueryPerformanceFrequency(ctypes.byref(FREQ))
    assert not any((folder/k).exists() for k in ("ui.csv","camera.jsonl.gz","environment.json"))
    order=[line.split() for line in (folder/"dispatch.txt").read_text().splitlines()]
    count=P["smokeGroups"] if pilot else P["groups"]
    assert len(order)==count*len(P["conditions"])*len(P["arms"])
    bank=setup(); check=parity(bank)
    for seed,nets in bank.items():
        for arm in P["arms"]:
            t=Tracker(arm,nets)
            for j in range(6):
                t.step(None if j==2 else np.zeros((32,48,3),np.uint8),.3,j*80,j*80)
    compiler=Path(os.environ["SystemRoot"])/"Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    with tempfile.TemporaryDirectory(prefix="pulse-fixture-") as work:
        exe=Path(work)/"TargetWindow.exe"
        subprocess.run([str(compiler),"/nologo","/platform:x64","/optimize+","/codepage:65001",
                        "/r:System.Drawing.dll","/r:System.Windows.Forms.dll","/out:"+str(exe),"TargetWindow.cs"],check=True,timeout=30)
        cmd=[str(exe),str(folder.resolve()),"smoke" if pilot else "main"]
        with subprocess.Popen(cmd,stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,encoding="ascii",bufsize=1) as child:
            try:
                ready=exchange(child,None,"READY",[])
                assert int(ready[1])==FREQ.value
                began=stamp(); receipts=0; count_shots=0
                with gzip.open(folder/"camera.jsonl.gz","xt",encoding="ascii",compresslevel=3) as out:
                    for i,(arm,seed) in enumerate(order):
                        t=one_trial(child,i,arm,int(seed),bank)
                        receipts+=sum(o["ack"] is not None for o in t["samples"])
                        count_shots+=len(t["samples"])
                        print(json.dumps(t,separators=(",",":"),allow_nan=False),file=out)
                        if (i+1)%24==0:
                            out.flush();print("Captured",i+1,"/",len(order),"elapsed s",round((stamp()-began)/1000,1),flush=True)
                child.stdin.write("X\n");child.stdin.flush()
                assert child.wait(timeout=8)==0
            finally:
                if child.poll() is None:
                    child.terminate();child.wait(timeout=5)
    env=dict(trials=len(order),samples=count_shots,receipts=receipts,pilot=pilot,parity=check,
             qpcHz=FREQ.value,python=sys.version.split()[0],torch=torch.__version__,numpy=np.__version__,
             system=platform.platform(),device="cpu",threads=torch.get_num_threads(),sourceLock=sha("source-lock.json"))
    (folder/"environment.json").write_text(json.dumps(env,indent=2),encoding="utf-8")
    print(env,flush=True)


if __name__=="__main__":
    ap=argparse.ArgumentParser();ap.add_argument("folder",type=Path);ap.add_argument("--pilot",action="store_true")
    args=ap.parse_args()
    collect(args.folder,args.pilot)
