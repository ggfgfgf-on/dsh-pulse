"""Paired kernel and entire decoded frame measurements. No desktop access."""
import sys,math,time,subprocess,json,gzip,struct,random,os,hashlib,tempfile
from pathlib import Path
base=Path(__file__).resolve().parent
sys.path.insert(0,str(base.parents[1]/"dsh-pulse/visual"))
from find_targets import Finder,decode,descriptor,cv2,np
import find_targets as core
now=time.perf_counter_ns
def pct(v):return np.percentile(v,[50,95,100]).round(6).tolist()
def prepare():
    packets=[];pairs=[]
    for key in [0,1,11]:
        path=base/("pilotB-"+str(key)+".run.gz")
        r=json.loads(gzip.decompress(path.read_bytes()))["record"][0];packets.append(r)
        for d in r["out"]:
            frame=r["frames"][d["ordinal"]-1];img=decode(frame)
            for v in d["targets"]:
                if not v["region"]:continue
                box=[round(z*s/1000) for z,s in zip(v["region"],(480,288,480,288))]
                p=descriptor(img,box);pairs.append((p,prev if pairs else np.zeros_like(p)));prev=p
    return pairs,packets
def rms(a,b):return cv2.norm(a,b,cv2.NORM_L2)/12
def arrays(a,b):
    d=a.astype(np.float32)-b
    return math.sqrt(float(np.mean(d*d)))
def worker(mode):
    pairs,packets=prepare();p,q=pairs[0];f=arrays if mode=="numpy" else rms
    started=now()
    if mode=="cpu":cv2.ocl.setUseOpenCL(False)
    if mode=="noIPP":cv2.ipp.setUseIPP(False)
    init=now()
    if mode=="probe":
        active=cv2.ocl.useOpenCL();return dict(cold=(now()-init)/1e6,enabled=active)
    check=f(p,q);end=now()
    values=[f(x,y) for x,y in pairs];jit=[]
    for _ in range(7):
        t=now();out=[f(x,y) for x,y in pairs];jit.append((now()-t)/1e3/len(out))
    return dict(setup=(init-started)/1e6,cold=(end-init)/1e6,warm=pct(jit)[0],values=values)
def compiled(target):
    csc=Path(os.environ["WINDIR"])/"Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    subprocess.run([str(csc),"/nologo","/optimize+","/platform:x64","/out:"+str(target),str(base/"RmsCost.cs")],check=True,timeout=15)
def full(runs):
    cv2.ocl.setUseOpenCL(False)
    a=dict(color="red",shape="circle");b=dict(color="blue",shape="square");c=dict(color="green",shape="circle")
    queries=[[a,b,c],[b,a],[dict(**a,extreme="left"),dict(**a,extreme="right")]]
    stats={k:[] for k in ("cpu","numpy")};checks=[]
    for i in range(8):
        order=list(stats)[::(-1 if i%2 else 1)]
        for mode in order:
            core.distance=rms if mode=="cpu" else arrays
            results=[];times=[]
            for query,r in zip(queries,runs):
                engine=Finder(query)
                for s in r["frames"]:
                    t=now();image=decode(s);decoded=now();value=engine.step(image,s["acquired"]-r["origin"]);done=now()
                    results.append(value);times.append([(decoded-t)/1e6,(done-decoded)/1e6,(done-t)/1e6])
            checks.append(hashlib.sha256(json.dumps(results,sort_keys=True).encode()).hexdigest())
            if i:stats[mode].extend(times)
    assert len(set(checks))==1
    return {k:dict(n=len(series),decode=pct([r[0] for r in series]),engine=pct([r[1] for r in series]),total=pct([r[2] for r in series])) for k,series in stats.items()}
def run():
    pairs,runs=prepare();raw=struct.pack("<i",len(pairs))+b"".join(x.tobytes()+y.tobytes() for x,y in pairs)
    modes=["default","noIPP","probe","cpu","numpy","csharp"];rows=[];e=[]
    expected=[math.sqrt(sum((int(x)-int(y))**2 for x,y in zip(p.ravel(),q.ravel()))/144) for p,q in pairs]
    with tempfile.TemporaryDirectory(prefix="pulse25-rms-") as tmp:
        exe=Path(tmp)/"Rms.exe";compiled(exe)
        for round_id in range(8):
            random.Random(254271+round_id).shuffle(modes)
            for k in modes:
                if k=="csharp":
                    data=list(map(float,subprocess.check_output([str(exe)],input=raw,timeout=5).splitlines()))
                    row=dict(cold=data[0]/1e3,warm=pct(data[1+len(pairs):])[0],values=data[1:1+len(pairs)])
                else:row=json.loads(subprocess.check_output([sys.executable,"-I","-B",__file__,k],timeout=8))
                if k!="probe":
                    values=row.pop("values");assert len(values)==len(expected)
                    e.append(max(abs(x-y) for x,y in zip(expected,values)));assert e[-1]<1e-4
                rows.append(dict(round=round_id,mode=k,**row))
    result=dict(frames=full(runs),patches=len(pairs),maxError=max(e),rows=rows,opencv=cv2.__version__,python=sys.version.split()[0])
    result["kernels"]={k:{n:pct([p[n] for p in rows if p["mode"]==k and n in p]) for n in ("cold","warm","setup") if any(n in p for p in rows if p["mode"]==k)} for k in modes}
    print(result["kernels"],result["frames"],len(pairs),max(e))
    if sys.argv[1:]==["record"]:
        with (base/"performance.json").open("x") as f:json.dump(result,f,indent=1,allow_nan=False)
if __name__=="__main__":
    if sys.argv[1:] and sys.argv[1]!="record":print(json.dumps(worker(sys.argv[1])))
    else:run()
