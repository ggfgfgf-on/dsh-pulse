"""N16: compare frozen controls on a fresh decoupling and layout stress set, no fitting."""
from pathlib import Path
import sys,os,json,hashlib
base=Path(__file__).resolve().parent;root=base.parents[1]/"pulse-vision";sys.path.insert(0,str(root));os.chdir(root)
from policy import *
from retention import combine
torch.set_num_threads(1);lock=read("locked.json");network=lock["best"];assert network=="resnet-ltc-gdn"
models=[]
for q in lock["seedChoices"][network]:
    n=q["file"];assert sha(n)==lock["hashes"][n];m=Vision(network);m.load_state_dict(torch.load(n,map_location="cpu",weights_only=True));models.append(m.eval())
@torch.inference_mode()
def stress(condition):
    rows=[]
    for i in range(128):
        src=oscillator(423000+i,i%4);group=i
        if condition=="decoupled":src["phase"]=oscillator(423300+i,(i+1)%4)["phase"]
        for lane in ("original","mixed"):
            img=paint(src,424000+i,lane)
            rows.append(dict(rgb=img,age=src["age"].copy(),events=src["events"],group=i,view=lane))
    feed=sensor_data(rows);y=truth(rows);groups=y[0]//2;uniform=route(feed,"uniform");costs={};misses={};result={}
    for method in ("uniform","pll","frozen","guarded"):
        paths=[uniform] if method=="uniform" else [route(feed,"pll")] if method=="pll" else [(combine(feed,m)[0] if method=="guarded" else route(feed,m)) for m in models]
        assert all(p.shape==(256,13) and (p[:,0]==0).all() and (p[:,-1]==63).all() for p in paths)
        d=[measure(p,y) for p in paths];costs[method]=np.stack([a[0] for a in d]).mean(0);misses[method]=np.stack([a[1] for a in d]).mean(0)
    rng=np.random.default_rng(42325);ix=rng.integers(0,128,(5000,128))
    for method,c in costs.items():
        gap=c-costs["uniform"];b=np.bincount(groups,weights=gap)[ix].sum(1)/np.bincount(groups)[ix].sum(1)
        result[method]=dict(cost=round(float(c.mean()),5),miss=round(float(misses[method].sum()),4),byLayout=[round(float(c[y[0]%2==j].mean()),4) for j in range(2)],diff=round(float(gap.mean()),5),ci=np.percentile(b,[2.5,97.5]).round(4).tolist())
    print(condition,len(y[0]),result);return dict(episodes=len(rows),groups=128,events=len(y[0]),timings=result)
output={key:stress(key) for key in ("coupled","decoupled")};output["lock"]=sha("locked.json")
dest=base/"vision-shift.json"
if dest.exists():assert json.loads(dest.read_bytes())==output
else:
    with dest.open("x") as f:json.dump(output,f,indent=1,allow_nan=False)
