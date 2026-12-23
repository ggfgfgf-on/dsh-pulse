import sys,hashlib
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from metrics import base,save,read,sha,verify,np
import window as study

assert read("window-dev.json")["methods"]["tuned"]==[14,0,"late"]
def persist(path,data):
    if path.exists():assert path.read_bytes()==data
    else:
        with path.open("xb") as f:f.write(data)

bank={};raw=bytearray()
for seed,net in zip(study.c.P["seedList"],study.nets,strict=True):
    shapes={}
    for key,tensor in net.state_dict().items():
        # Only the first-arrival head is consumed at inference time.
        if key.startswith("forecast.2."):tensor=tensor[:17]
        v=tensor.detach().numpy().astype("<f4");shapes[key]=[len(raw)//4,v.size];raw.extend(v.tobytes())
    bank[str(seed)]=shapes
persist(base/"clock.f32",raw)
save("clock-model.json",dict(source=verify("window"),seeds=bank,size=len(raw)//4,sha256=hashlib.sha256(raw).hexdigest()))
for name in ("first","second"):
    with np.load(base/(name+"-decisions.npz"),allow_pickle=False) as z:
        paths=z["tuned"];assert paths.shape==(3,192,13)
        save(name+"-paths.json",paths.tolist())
print("clock weights",len(raw),"bytes")
