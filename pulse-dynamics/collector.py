"""One warmed local model, one form, four lanes sharing a monotonic clock and request load."""
from server import *
import math, numpy as np, io, zipfile, wave, gzip, random, concurrent.futures, threading, base64, statistics
plan=json.loads((ROOT/"plan.json").read_text(encoding="utf-8-sig"))
def features(pcm):
    pcm=pcm[:len(pcm)//128*128].reshape(-1,128)
    energy=np.sqrt(np.mean(pcm**2,axis=1))
    x=np.abs(np.fft.rfft(pcm*np.hanning(128),axis=1));edges=[1,4,8,14,21,32,47,65]
    feat=np.column_stack([np.log1p(x[:,l:h].mean(1))/3 for l,h in zip(edges,edges[1:])]+[energy*6]).clip(0,1)
    return feat.round(5).tolist()
def cases(smoke):
    rng=random.Random(2561 if smoke else plan["seed"])
    source=Path(os.environ.get("PULSE_MINI",ROOT.parent/"pulse-value"/"mini.zip"));assert hashfile(source)==plan["corpusSha"]
    used=set(json.loads((ROOT/"previous_ids.json").read_text()));assert len(used)==1056
    with zipfile.ZipFile(source) as z:
        items=[f for f in z.namelist() if f.startswith("mini_speech_commands/") and f.endswith(".wav")]
        rng.shuffle(items);batches=[]
        parts=[key for key in ["train","val","test"] for _ in range(plan[key])];rng.shuffle(parts)
        for j,split in enumerate(parts[:3] if smoke else parts):
            modes=list(range(4));rng.shuffle(modes);batch=[]
            for m in modes:
                while items:
                    fname=items.pop();word=fname.split("/")[1];who=fname.split("/")[2].split("_nohash_")[0]
                    if who in used:continue
                    with wave.open(io.BytesIO(z.read(fname)),"rb") as w:
                        assert (w.getframerate(),w.getsampwidth(),w.getnchannels())==(16000,2,1)
                        pcm=np.frombuffer(w.readframes(w.getnframes()),dtype="<i2").astype(float)/32768
                    frames=features(pcm[:len(pcm)//2*2].reshape(-1,2).mean(1));fired=next((i for i,x in enumerate(frames) if x[-1]>.04),None)
                    if fired is None:continue
                    frames=frames[max(0,fired-2):];used.add(who);break
                else:raise RuntimeError("ran out of unique speech IDs")
                offset=rng.randrange(1,20);d=["down","go","left","no","right","stop","up","yes"].index(word)
                pa,pb=rng.randint(124,150),rng.randint(209,246)
                if rng.random()<.5:pa,pb=pb,pa
                if m==0:pa=pb=rng.randint(140,225)
                batch.append(dict(split=split,clip=fname.split("/")[-1],speaker=who,mode=m,voice=frames[:64-offset],offset=offset,verb=rng.choice(["press","scroll","focus","refresh"]),digit=d,
                    pa=pa,pb=pb,change=rng.randint(380,600),duration=rng.randint(42,78),phase0=rng.randint(0,925),noise=rng.randint(1,2000000),wait=rng.randint(18,68),events=[]))
            batches.append(batch)
        return batches
def compile_ui(tmp):
    exe=Path(tmp)/"TimingForm.exe";csc=Path(os.environ["SystemRoot"])/"Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    subprocess.run([str(csc),"/nologo","/platform:x64","/optimize+","/codepage:65001","/r:System.Drawing.dll","/r:System.Windows.Forms.dll","/out:"+str(exe),str(ROOT/"Dynamics.cs")],check=True,timeout=18)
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
        v=stream(route,row["digit"],row["verb"],76000+4*b+i)
        row["action"]=round(v["action"]-zero,3);row["request"]=round(v["start"]-zero,3);row["done"]=round(v["end"]-zero,3)
        row["chunks"]=[[round(t-zero,3),s] for t,s in v["chunks"]]
        assert row["request"]>=row["vad"] and row["done"]>=row["chunks"][-1][0]
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool,gzip.open(path,"xt",encoding="utf8",compresslevel=4) as store:
        for b,batch in enumerate(batches):
            send("go "+str(b)+" "+" ".join(str(row[k]) for row in batch for k in ("mode","pa","pb","change","duration","phase0","noise")))
            msg=recv();assert msg[0]=="T" and int(msg[1])==b;zero=float(msg[2]);frames=[]
            jobs=[pool.submit(request,b,i,r,zero) for i,r in enumerate(batch)]
            while True:
                m=recv()
                if m[0]=="DONE":break
                if m[0]=="F":
                    start,finish=round(float(m[1])-zero,3),round(float(m[2])-zero,3)
                    assert len(base64.b64decode(m[3]))==68;frames.append([start,finish,m[3]])
                else:
                    ev=batch[int(m[1])]["events"];when=round(float(m[2])-zero,3)
                    if m[0]=="B":ev.append([when,1050.])
                    elif m[0]=="E":ev[-1][1]=when
                    else:raise ValueError(m[0])
            for job in jobs:job.result(timeout=6)
            assert len(frames)>32 and all(t[0]<=t[1] for t in frames)
            for r in batch:
                assert len(r["events"])>=3
            store.write(json.dumps(dict(group=b,rows=batch,frames=frames))+"\n");store.flush()
            if b%15==0 or b==len(batches)-1:
                print(b+1,"/",len(batches),"frames",len(frames),"capture complete",flush=True)
def main():
    smoke="--smoke" in sys.argv;rows=cases(smoke)
    with tempfile.TemporaryDirectory(prefix="sync-") as tmp,serving(tmp) as route:
        for i in range(4):stream(route,1,"focus",1301+i)
        proc=compile_ui(tmp)
        try:record(proc,route,rows,Path(tmp)/"smoke.gz" if smoke else ROOT/"data"/"series.gz")
        finally:
            if proc.poll() is None:
                proc.stdin.close()
                try:proc.wait(3)
                except subprocess.TimeoutExpired:proc.kill();proc.wait()
if __name__=="__main__":main()
