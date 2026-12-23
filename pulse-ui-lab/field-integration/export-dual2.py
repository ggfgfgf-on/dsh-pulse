"""Export the first locked seed for paired CPU/JS reproduction, not a winner."""
from pathlib import Path
import sys, json, hashlib
base=Path(__file__).resolve().parent
study=base.parents[1]/"pulse-duplex"/"study"
sys.path.insert(0,str(study))
from refine import Hier, torch, np
from tapes import synth, contexts, pack, feature, legal, G, NAMES

lock=json.loads((study/"locked.json").read_text())
assert lock["winners"]["extra"]=="dual1"
chosen=lock["selected"]["dual2"][0];assert chosen["seed"]==17
path=study/chosen["path"]
assert hashlib.sha256(path.read_bytes()).hexdigest()==lock["files"][chosen["path"]]
model=Hier(2).eval()
model.load_state_dict(torch.load(path,map_location="cpu",weights_only=True))
data=bytearray();shapes={}
for key,tensor in model.state_dict().items():
    shapes[key]=[len(data)//4,*tensor.shape]
    data.extend(tensor.detach().numpy().astype("<f4").tobytes())
assert len(data)==79208*4
info={"name":"dual2","checkpoint":chosen,"original":lock["files"][chosen["path"]],
      "sha256":hashlib.sha256(data).hexdigest(),"tensors":shapes}
dest=base.parents[1]/"dsh-pulse"/"authoring"/"sense"
files={dest/"dual2.f32":bytes(data),dest/"dual2.json":(json.dumps(info,indent=2)+"\n").encode()}
with torch.inference_mode():
    rows=[synth(70281+i,i,"val") for i,case in enumerate(NAMES)]
    a=contexts(pack(rows));i=np.arange(len(rows));t=np.zeros(len(i),dtype=int);prev=t.copy()
    xs=[];trace=[]
    for j in range(12):
        x=feature(a,i,t,prev,j);xs.append(x)
        q,f,r=model(torch.from_numpy(np.stack(xs,axis=1)))
        logits=q[:,-1].numpy();mask=legal(t,12-j)
        gap=G[np.where(mask,logits,1e6).argmin(1)]
        trace.append(dict(x=x.tolist(),q=logits.tolist(),future=f[:,-1].tolist(),risk=r[:,-1].tolist(),gap=gap.tolist()))
        prev=t;t=prev+gap
    assert (t==63).all()
files[base/"dual2-reference.json"]=(json.dumps(trace,separators=(",",":"))+"\n").encode()
for file,content in files.items():
    if file.exists():
        assert file.read_bytes()==content,file.name
    else:
        with file.open("xb") as out:out.write(content)
print(chosen,len(data)//4,info["sha256"])
