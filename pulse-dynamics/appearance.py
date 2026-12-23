"""Post-hoc sensitivity only; do not refit. Keep event and application traces fixed."""
from clock import *
torch.set_num_threads(2)
def alter(a,kind):
    b={k:v.copy() for k,v in a.items()}
    pixels=b["visual"].reshape(-1,64,4,4)
    top=pixels[:,:,0,:]
    if kind=="mask":top[:]=.12
    elif kind=="narrow":
        # Area downsample the bar to 3/4 width, leaving the last cell dark.
        old=top.copy();top[:,:,0]=.75*old[:,:,0]+.25*old[:,:,1]
        top[:,:,1]=.5*old[:,:,1]+.5*old[:,:,2]
        top[:,:,2]=.25*old[:,:,2]+.75*old[:,:,3];top[:,:,3]=100/765
    elif kind=="vertical-offset":pixels[:]=np.roll(pixels,1,axis=2)
    elif kind=="invert":pixels[:]=1-pixels
    elif kind!="native":raise ValueError(kind)
    return b

def main():
    a,ev,_=load("test");rows=[];target=flatten(ev)
    lock=read("locked.json"); ref=read("results.json"); paths=np.load("paths.npz")
    for f,h in lock["hashes"].items():assert sha(f)==h
    for kind in ("native","mask","narrow","vertical-offset","invert"):
        c=alter(a,kind);scores={}
        for policy in P["methods"]:
            allD=[];missRate=[]
            for seed in P["seedList"]:
                m=Forecaster();key="world" if policy=="world" else "residual"
                m.load_state_dict(torch.load(lock["choices"][str(seed)][key],map_location="cpu",weights_only=True));m.eval()
                margin=lock["calibration"]["nominal" if policy=="nominal" else "pll"]["margin"]
                p=route(c,policy,margin,m,seed=seed,baseNet=frozen(seed));d,miss=measure(p["path"],target)
                if kind=="native" or policy=="uniform":assert np.array_equal(paths[f"{policy}_{seed}_path"],p["path"])
                allD.append(float(d.mean()));missRate.append(float(miss.mean()*100))
            scores[policy]=dict(cost=float(np.mean(allD)),missPct=float(np.mean(missRate)))
            if kind=="native":assert abs(scores[policy]["cost"]-ref["summary"][policy]["all"]["cost"])<1e-6
        rows.append(dict(kind=kind,policies=scores))
    out=dict(posthoc=True,samples=len(a["age"]),warning="Only 4x4 inputs changed. Original valid-event labels are fixed; tests scheduler brittleness, NOT detector accuracy. No new independent data or refitting.",results=rows)
    dump("appearance.json",out);print(json.dumps(out))
if __name__=="__main__":main()
