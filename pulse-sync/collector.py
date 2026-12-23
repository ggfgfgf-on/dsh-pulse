"""One warmed local model, one form, four lanes sharing a monotonic clock and request load."""
from server import *
import math, numpy as np, io, zipfile, wave, gzip, random, concurrent.futures, threading, base64, statistics
plan=json.loads((ROOT/"plan.json").read_text(encoding="utf-8-sig"))
def mel(z,filename):
    with wave.open(io.BytesIO(z.read(filename)),"rb") as w:
        assert (w.getframerate(),w.getsampwidth(),w.getnchannels())==(8000,2,1)
        pcm=np.frombuffer(w.readframes(w.getnframes()),dtype="<i2").astype(np.float64)/32768
    pcm=pcm[:len(pcm)//128*128].reshape(-1,128)
    energy=np.sqrt(np.mean(pcm**2,axis=1))
    x=np.abs(np.fft.rfft(pcm*np.hanning(128),axis=1));edges=[1,4,8,14,21,32,47,65]
    feat=np.column_stack([np.log1p(x[:,l:h].mean(1))/3 for l,h in zip(edges,edges[1:])]+[energy*6]).clip(0,1)
    return feat.round(5).tolist()
def cases(smoke):
    rng=random.Random(338105 if not smoke else 432)
    assert hashfile(ROOT/"fsdd.zip")=="c680098f5d2355ba7cc4bd8b0ca9e0a24c00ebe3b4c552208889a4d28d4fbc2b"
    with zipfile.ZipFile(ROOT/"fsdd.zip") as z:
        batches=[]
        for split,count in plan["splits"].items():
            speakers=cfg["split"][split];groups=[]
            for speaker in speakers:
                rows=[]
                indices=range(5) if split=="test" else range(5,50)
                for i in indices:
                    for d in range(10):rows.append((d,speaker,i))
                rng.shuffle(rows);groups.append(rows)
            if split=="test":
                # Pair two takes of each file within one cluster for the bootstrap.
                sets=[[a,b,a,b] for a,b in zip(groups[0][::2],groups[0][1::2])]
            elif split=="train":sets=[list(a) for a in zip(*groups)][:count//4]
            else:sets=[groups[0][j:j+4] for j in range(0,count,4)]
            assert len(sets)==count//4
            for j,ss in enumerate(sets):
                rng.shuffle(ss);batch=[]
                for k,(d,sp,i) in enumerate(ss):
                    fname=f"{d}_{sp}_{i}.wav";scene=(4*j+k)%3;offset=rng.randrange(1,20)
                    if smoke:fname=f"{d}_jackson_49.wav"
                    frames=mel(z,"free-spoken-digit-dataset-1.0.10/recordings/"+fname)
                    batch.append(dict(split=split,clip=fname,mode=scene,voice=frames[:64-offset],offset=offset,verb=rng.choice(["press","scroll","focus","refresh"]),digit=d,
                              duration=rng.randint(42,126),lag=rng.randint(25,96) if scene==0 else rng.randint(60,188) if scene==1 else rng.randint(160,834),
                              wait=rng.randint(18,68)))
                batches.append(batch)
        if smoke:return batches[:2]
        rng.shuffle(batches);return batches

def compile_ui(tmp):
    exe=Path(tmp)/"TimingForm.exe";csc=Path(os.environ["SystemRoot"])/"Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    subprocess.run([str(csc),"/nologo","/platform:x64","/optimize+","/codepage:65001","/r:System.Drawing.dll","/r:System.Windows.Forms.dll","/out:"+str(exe),str(ROOT/"TimingForm.cs")],check=True,timeout=18)
    return subprocess.Popen([str(exe)],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,encoding="utf-8",bufsize=1)
def record(proc,route,batches,path):
    lock=threading.Lock()
    def send(msg):
        with lock:proc.stdin.write(msg+"\n");proc.stdin.flush()
    def recv():
        v=proc.stdout.readline()
        if not v:raise RuntimeError("capture process exited")
        return v.strip().lstrip("\ufeff").split()
    msg=recv();assert msg[0]=="READY",msg[:1];delta=ms()-float(msg[1]);print("clock offset check ms",round(delta,2),flush=True);assert -.5<=delta<70
    def request(b,i,row,zero):
        # Offline feature replay at 16ms. A causal RMS threshold starts a local text task.
        fired=next((j for j,x in enumerate(row["voice"]) if x[-1]>.018),None)
        if fired is None:raise RuntimeError("no speech above threshold: "+row["clip"])
        row["vad"]=(row["offset"]+1+fired)*16
        time.sleep(max(0,(zero+row["vad"]+row["wait"]-ms())/1000))
        v=stream(route,row["digit"],row["verb"],4*b+i,lambda:send(f"begin {b} {i}"),onaction=lambda:send(f"end {b} {i}"))
        row["action"]=round(v["action"]-zero,3);row["request"]=round(v["start"]-zero,3);row["done"]=round(v["end"]-zero,3)
        row["chunks"]=[[round(t-zero,3),s] for t,s in v["chunks"]]
        assert row["request"]>=row["vad"] and row["done"]>=row["chunks"][-1][0]
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool,gzip.open(path,"xt",encoding="utf8",compresslevel=4) as store:
        for b,batch in enumerate(batches):
            send("go "+str(b)+" "+" ".join(str(row[k]) for row in batch for k in ("mode","duration","lag")))
            msg=recv();assert msg[0]=="T" and int(msg[1])==b;zero=float(msg[2]);frames=[]
            jobs=[pool.submit(request,b,i,r,zero) for i,r in enumerate(batch)]
            while True:
                m=recv()
                if m[0]=="DONE":break
                if m[0]=="F":
                    start,finish=round(float(m[1])-zero,3),round(float(m[2])-zero,3)
                    assert len(base64.b64decode(m[3]))==68;frames.append([start,finish,m[3]])
                else:batch[int(m[1])][m[0]]=round(float(m[2])-zero,3)
            for job in jobs:job.result(timeout=6)
            assert len(frames)>32 and all(t[0]<=t[1] for t in frames)
            for r in batch:
                if r["mode"]!=2 and "B" in r:assert r["B"]>=r["action"]-.5
            store.write(json.dumps(dict(group=b,rows=batch,frames=frames))+"\n");store.flush()
            if b%15==0 or len(batches)<4 or b==len(batches)-1:
                print(b+1,"/",len(batches),"frames",len(frames),"onsets",[r.get("B") for r in batch],"warm TTFT",[int(r["chunks"][0][0]-r["request"]) for r in batch],flush=True)
def main():
    smoke="--smoke" in sys.argv;rows=cases(smoke)
    with tempfile.TemporaryDirectory(prefix="sync-") as tmp,serving(tmp) as route:
        for i in range(4):stream(route,1,"focus",1301+i)
        proc=compile_ui(tmp)
        try:record(proc,route,rows,Path(tmp)/"smoke.gz" if smoke else ROOT/"sync.jsonl.gz")
        finally:
            if proc.poll() is None:
                proc.stdin.close()
                try:proc.wait(3)
                except subprocess.TimeoutExpired:proc.kill();proc.wait()
if __name__=="__main__":main()
