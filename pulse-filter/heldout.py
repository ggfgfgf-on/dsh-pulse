"""Generate both heldout splits only after lock, then encode paired external panes."""
import json,hashlib,torch,numpy as np
from pathlib import Path
from make_data import generate
from cache_features import encode as encode_split
from external_data import read_capture
from vision import Vision
P=json.loads(Path("protocol.json").read_text());sha=lambda f:hashlib.sha256(Path(f).read_bytes()).hexdigest()
def encode_external(seed):
    groups,frames=read_capture("external.gz");rows=[lane for group in groups for lane in group]
    model=Vision("resnet-ltc-gdn");model.load_state_dict(torch.load(f"weights/encoder-{seed}.pt",map_location="cpu",weights_only=True));model.eval().cuda()
    images=np.stack([r["rgb"] for r in rows]);shape=images.shape;flat=images.reshape(-1,32,48,3);features=[]
    with torch.inference_mode():
        for batch in np.array_split(flat,max(1,len(flat)//512)):features.append(model.encode(torch.from_numpy(batch).cuda()[:,None])[:,0].cpu().numpy().astype(np.float16))
    z=np.concatenate(features).reshape(shape[0],shape[1],48);fields={k:np.stack([r[k] for r in rows]) for k in ["age","available","phase","omega","contrast","group","mode","style","mechanism","duration","onset","periodA","periodB","transition"]}
    path=Path("cache")/f"external-{seed}.npz";assert not path.exists();np.savez_compressed(path,z=z,**fields)
    return dict(seed=seed,rows=len(rows),frames=frames,sha=sha(path))
def main():
    assert Path("lock.json").is_file();lock=json.loads(Path("lock.json").read_text())
    for f,h in lock["hashes"].items():assert sha(f)==h,f
    generate("test")
    results=[]
    for seed in P["seeds"]:
        out=encode_split(seed,"test");results.append(out);results.append(encode_external(seed))
    Path("heldout.json").write_text(json.dumps(results,indent=2),encoding="utf-8");print(results)
if __name__=="__main__":main()
