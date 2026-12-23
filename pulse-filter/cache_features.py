"""Encode clean and stripe/black blackout variants with a frozen Vision-08 encoder."""
import json,hashlib,sys,time
from pathlib import Path
import numpy as np,torch
from vision import Vision
P=json.loads(Path("protocol.json").read_text());device="cuda" if torch.cuda.is_available() else "cpu"
weights={17:"d5772cbcbcf2e249a04312c723c885e91dc3201863792c044b79abf9042330f1",73:"7bfccb2f5aaaf7a3830da47ec58de466ce691a271f5aebd9b1cdd0f6ac825a8e",211:"c508ad9ccf781f5d261cbcaa44f8fdc1fea427f2e179a2f590203be3fb0e2a4c"}
digest=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
def encode(seed,split):
    rows=torch.load(f"raw/{split}.pt",map_location="cpu",weights_only=False);out={k:np.stack([x[k] for x in rows]) for k in ["age","phase","omega","cue","contrast","mode","style","seed","change","period0","period1","y","x","w","h"]}
    model=Vision("resnet-ltc-gdn");path=Path(f"weights/encoder-{seed}.pt");assert digest(path)==weights[seed]
    model.load_state_dict(torch.load(path,map_location="cpu",weights_only=True));model.eval().to(device)
    streams=[]
    for variant in ["rgb","stripe","black"]:
        imgs=np.stack([r[variant] for r in rows]).reshape(-1,32,48,3);feat=[]
        with torch.inference_mode():
            for part in np.array_split(imgs,max(1,len(imgs)//384)):
                z=model.encode(torch.from_numpy(part).to(device)[:,None])[:,0].cpu().numpy();feat.append(z.astype(np.float16))
        streams.append(np.concatenate(feat).reshape(len(rows),64,48))
        print(seed,split,variant,"encoded",flush=True)
    out.update(zclean=streams[0],zstripe=streams[1],zblack=streams[2],sourceHash=digest(path))
    dest=Path("cache")/f"{split}-{seed}.npz";dest.parent.mkdir(exist_ok=True)
    if dest.exists() and "--refresh" not in sys.argv:raise FileExistsError(dest)
    tmp=dest.with_suffix(".new.npz");np.savez_compressed(tmp,**out);tmp.replace(dest)
    return dict(seed=seed,split=split,episodes=len(rows),events=sum(len(r["events"]) for r in rows),hash=digest(dest),encoder=digest(path))
if __name__=="__main__":
    print(json.dumps([encode(seed,split) for split in ["train","validation"] for seed in P["seeds"]]))
