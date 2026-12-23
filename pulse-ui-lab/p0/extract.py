"""Frozen embedding extraction. Contains no training or selection against evaluation data."""
import sys,json,zipfile,io
from pathlib import Path
import numpy as np
from concurrent.futures import ThreadPoolExecutor

base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from corpus import ROOT,entries,download,sha,CLASSES
sys.path.insert(0,str(ROOT/"dsh-pulse/authoring/sense"))
from audio_model import root,asset,verify,digest
from acoustic_profile import acoustic,apply
sys.path.insert(0,str(root))
from ai_edge_litert.interpreter import Interpreter,OpResolverType

def reader():
    data=verify(asset.read_bytes())
    names=zipfile.ZipFile(io.BytesIO(data)).read("yamnet_label_list.txt").decode("utf-8-sig").splitlines()
    engine=Interpreter(model_content=data,num_threads=1,experimental_preserve_all_tensors=True,
                       experimental_op_resolver_type=OpResolverType.BUILTIN_WITHOUT_DEFAULT_DELEGATES)
    engine.allocate_tensors()
    input_,=engine.get_input_details();output,=engine.get_output_details()
    feature,=[f for f in engine.get_tensor_details() if f["name"].endswith("layer28/reduce_mean")]
    assert np.prod(feature["shape"])==1024
    scale,zero=feature["quantization"]
    def extract(pcm):
        x=np.frombuffer(pcm,dtype="<i2").astype(np.float32)/32768
        hidden=[];scores=[]
        for end in sorted({len(x),*range(15600,len(x),7800)}):
            segment=x[max(0,end-15600):end]
            wave=np.pad(segment,(0,15600-len(segment)))
            engine.set_tensor(input_["index"],wave.reshape(input_["shape"]));engine.invoke()
            hidden.append((engine.get_tensor(feature["index"]).astype(np.float32).ravel()-zero)*scale)
            scores.append(engine.get_tensor(output["index"]).ravel().copy())
        probs=np.max(scores,axis=0);quiet=names.index("Silence")
        probs[quiet]=min(row[quiet] for row in scores)
        top=[dict(label=names[i],score=round(float(probs[i]),5)) for i in np.argsort(-probs)[:5]]
        def norm(y):return y/max(1e-8,np.linalg.norm(y))
        v=np.r_[norm(np.mean(hidden,axis=0)),norm(np.max(hidden,axis=0)),norm(probs),acoustic(pcm,top)*.4]
        assert np.isfinite(v).all()
        return v.astype(np.float32),top
    return extract

def encode(x):return np.rint(np.clip(x*32768,-32768,32767)).astype("<i2").tobytes()

def process(split):
    if split=="eval":
        lock=json.loads((base/"sound-lock.json").read_text())
        assert lock["weights"]==sha((base/"sound04.npz").read_bytes())
    samples=entries(split);fn=reader()
    original=(root/"profile.json").read_bytes()
    if sha(original)!=json.loads((base.parent/"multimodal/profile03.json").read_text())["weights"]:raise ValueError("wrong lab03 profile")
    previous=json.loads(original)
    target=base/(split+"-features.npz");folder=base/(".cache-"+split);folder.mkdir(exist_ok=True)
    assert not target.exists()
    def local(key):return folder/(key+".npz")
    codehash=sha(Path(__file__).read_bytes()+(base/"corpus.py").read_bytes())
    pending=[t for t in samples if not local(t[0]).exists()]
    print("requests",len(pending),flush=True)
    with ThreadPoolExecutor(max_workers=6) as pool:
        jobs=[pool.submit(download,item) for item in pending]
        errors=[]
        for i,f in enumerate(jobs):
            try:key,label,source,offset,x=f.result()
            except Exception as e:
                errors.append((pending[i][0],str(e)[:110]));continue
            pcm=encode(x);v,top=fn(pcm)
            rng=np.random.default_rng(41713+int(key));rms=float(np.sqrt(np.mean(x*x)))
            noisy=encode(x+rng.normal(0.,max(1e-5,rms)*10**(-12/20),len(x)))
            vn,tn=fn(noisy)
            meta=dict(key=key,label=label,source=source,offset=offset,sha=sha(pcm),frames=len(x),
                 baseline=apply(pcm,top,previous)["label"],baselineNoise=apply(noisy,tn,previous)["label"],
                 top=top[0],code=codehash)
            with local(key).open("xb") as dest:np.savez_compressed(dest,v=v,vn=vn,meta=json.dumps(meta))
            if (i+1)%50==0:print("processed",i+1,"errors",len(errors),flush=True)
        if errors:raise RuntimeError((len(errors),errors[:3]))
    matrix=[];metadata=[]
    for key,label,_ in samples:
        with np.load(local(key),allow_pickle=False) as item:
            row=json.loads(str(item["meta"]))
            assert row["key"]==key and row["label"]==label and row["code"]==codehash
            matrix.append([item["v"],item["vn"]]);metadata.append(row)
    with target.open("xb") as f:np.savez_compressed(f,x=np.array(matrix),meta=json.dumps(metadata),model=digest)
    with np.load(target,allow_pickle=False) as check:assert np.array_equal(check["x"],matrix)
    for key,_,_ in samples:local(key).unlink()
    folder.rmdir();print(split,len(matrix),sha(target.read_bytes()))

if __name__=="__main__":
    assert sys.argv[1] in ("dev","eval")
    process(sys.argv[1])
