from collector import *
import json
assert hashfile(ROOT/"routes.npz")==json.loads((ROOT/"replication.json").read_text())["priorSha"]
config=json.loads((ROOT/"replication.json").read_text())
def jobs():
    source=ROOT/"mini.zip";assert hashfile(source)==plan["corpusSha"]
    rng=random.Random(config["seed"])
    with gzip.open(ROOT/"data/external.jsonl.gz","rt") as f:used={r["speaker"] for line in f for r in json.loads(line)["rows"]}
    assert len(used)==576;out=[];conditions=["early","normal","late"]*40;rng.shuffle(conditions)
    with zipfile.ZipFile(source) as z:
        files=[f for f in z.namelist() if f.startswith("mini_speech_commands/") and f.endswith(".wav")];rng.shuffle(files)
        for i,phase in enumerate(conditions):
            lanes=list(range(4));rng.shuffle(lanes);batch=[]
            for m in lanes:
                while True:
                    f=files.pop();name=f.split("/")[-1];who=name.split("_nohash_")[0]
                    if who in used:continue
                    with wave.open(io.BytesIO(z.read(f)),"rb") as wav:
                        assert wav.getframerate()==16000 and wav.getnchannels()==1
                        pcm=np.frombuffer(wav.readframes(wav.getnframes()),dtype="<i2").astype(float)/32768
                    a=features(pcm[:len(pcm)//2*2].reshape(-1,2).mean(1));k=next((j for j,x in enumerate(a) if x[-1]>.04),None)
                    if k is None:continue
                    a=a[max(0,k-2):];used.add(who);break
                d=["down","go","left","no","right","stop","up","yes"].index(f.split("/")[1]);offset=rng.randint(*{"early":(1,8),"normal":(1,19),"late":(12,24)}[phase])
                batch.append(dict(schedule=phase,clip=name,speaker=who,mode=m,voice=a[:64-offset],offset=offset,verb=rng.choice(["press","scroll","focus","refresh"]),digit=d,duration=rng.randint(42,126),lag=rng.randint(25,96) if m==0 else rng.randint(60,188) if m==1 else rng.randint(160,834),wait=rng.randint(18,68)))
            out.append(batch)
    assert len(used)==1056;return out
if __name__=="__main__":
    tapes=jobs()
    with tempfile.TemporaryDirectory(prefix="pvrep-") as tmp,serving(tmp) as route:
        for i in range(4):stream(route,i,"press",9300+i)
        proc=compile_ui(tmp)
        try:record(proc,route,tapes,ROOT/"data/second.jsonl.gz")
        finally:
            if proc.poll() is None:
                proc.stdin.close()
                try:proc.wait(3)
                except subprocess.TimeoutExpired:proc.kill();proc.wait()
