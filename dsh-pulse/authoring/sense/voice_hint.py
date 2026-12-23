"""Explicit replay only. A speech candidate is acoustic evidence, never a command."""
import io,sys,json,hashlib,struct,zipfile
from pathlib import Path
import numpy as np
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from audio_model import root,verify,asset,load
from acoustic_profile import acoustic,apply
from temporal import temporal
from activity import detect
from edges import refine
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

def load_head():
    data=(base/"voice-head.npz").read_bytes()
    if hashlib.sha256(data).hexdigest()!="949e8a9e73c7907d389cc0d37e3d36c7c33d1d202f8ecaaa0e8a38dc71f845df":raise ValueError("Unexpected classifier revision")
    with np.load(io.BytesIO(data),allow_pickle=False) as blob:return {k:blob[k] for k in blob.files}

def hint(head,pooled,level,order):
    x=np.concatenate([pooled,level,order]).astype(float)
    logits=pooled.astype(float)@head["labels"].T+head["offset"]
    p=np.exp(logits-logits.max());p/=p.sum();k=int(p.argmax())
    abstained=k==4 or p[k]<head["thresholds"][k]
    speech=float(1/(1+np.exp(-np.clip(x@head["voice"]+head["bias"],-100,100))))
    return dict(eligible=bool(abstained),candidate=bool(abstained and speech>=head["cut"]),
                score=round(speech,6),scope="clip",command=False)

if __name__=="__main__":
    if sys.argv[1:] not in (["serve"],["serve","enhance"],["serve","vad"],["serve","enhance","vad"],["serve","vad","steady"],["serve","enhance","vad","steady"]):raise SystemExit("serve only")
    predict=load();model=reader();head=load_head();config=root/"profile.json"
    profile=json.loads(config.read_bytes()) if config.is_file() else None
    print("ready",flush=True)
    header=sys.stdin.buffer.read(4)
    if len(header)!=4:raise SystemExit("missing length")
    size=struct.unpack("<I",header)[0]
    if not 2<=size<=96000 or size%2:raise SystemExit("invalid PCM")
    clip=sys.stdin.buffer.read(size)
    if len(clip)!=size:raise SystemExit("incomplete PCM")
    # Always use the production interpreter for labels. The additional interpreter
    # retains intermediate layers and may select a different execution backend.
    top=predict(clip)
    basic,_=model(clip);level,order=temporal(clip)
    record={"candidates":top,"voiceHint":hint(head,basic,level,order)}
    config=(base/"activity-policy.json").read_bytes()
    if hashlib.sha256(config).hexdigest()!="2bf2183c5f9f23ee811ea5627ccbc8bf526215e5481acb1a44044f2c1243d867":raise ValueError("Unexpected local activity policy")
    values=[]
    def inspect_score(segment):
        from activity import LABELS
        scores=predict(segment)
        values.append(max([item["score"] for item in scores if item["label"] in LABELS]+[0.]))
        return scores
    local=detect(clip,inspect_score if sys.argv[2:] else predict,json.loads(config))
    local_values=values;values=[]
    local["refined"]=refine(clip,local["segments"])
    record["voiceHint"]["activity"]=local
    if "vad" in sys.argv[2:]:
        from frame_activity import inspect_activity
        from activity import windows
        if hashlib.sha256((base/"vad-policy.json").read_bytes()).hexdigest()!="d89bb027a7897f490d16562dc7bf648154e00f5a47c31820cde2ad0866d1c4ba":raise ValueError("Unknown activity profile")
        indexed=[(s,e,v) for (s,e),v in zip(windows(7680,len(clip)//2),local_values,strict=True)]
        from supported_activity import bound_support
        branch=inspect_activity(clip,indexed)
        if branch["available"]:
            weak=json.loads((base/"vad-policy.json").read_bytes())["weak"]
            branch["localized"]=bound_support(clip,branch["segments"],indexed,weak)
        record["voiceHint"]["vad"]=branch
        if "steady" in sys.argv[2:]:
            from steady_review import check_steady
            record["voiceHint"]["steady"]=check_steady(clip,indexed)
    if "enhance" in sys.argv[2:]:
        from enhance import proposal
        extra=(base/"enhance-policy.json").read_bytes()
        if hashlib.sha256(extra).hexdigest()!="6768621f7c7df6e3695ced6c9e0a740fac83d8f55041ee9f2e140b1c9d1dd443":raise ValueError("Changed enhancement policy")
        from noise_review import review
        # Reuse the original YAMNet passes. Only scores, not spectra or audio, reach the review.
        enhanced=proposal(clip,inspect_score,json.loads(extra))
        enhanced["review"]=review(clip,local_values,values)
        record["voiceHint"]["enhanced"]=enhanced
    if profile:record["local"]=apply(clip,top,profile)
    print(json.dumps(record,allow_nan=False),flush=True)
