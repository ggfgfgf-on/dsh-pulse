from policy import *
from retention import external_same_format,combine
import sys
torch.set_num_threads(1)
lock=read("locked.json");key=lock["best"];extra=read("output/retention.json");allrows=[]
for f,h in {**lock["hashes"],**read("retention-lock.json")}.items():assert sha(f)==h
assert extra["pathsSha"]==sha("output/second.npz") and extra["dataSha"]==sha("second.gz")
def checkset(rows,obs,scores,tag):
    y=truth(rows);views=np.array([r["view"] for r in rows]);out={};summary={}
    # Mask bars without using any annotation: all areas above and below center indicator are hidden.
    # These bands contain some irrelevant clutter too. Keep the original truth for all conditions.
    for kind in ["native","hide-progress","hide-indicator","both"]:
        a={"age":obs["age"].copy(),"rgb":obs["rgb"].copy()};pix=a["rgb"]
        if kind in ("hide-progress","both"):pix[:,:,:14,:,:]=32;pix[:,:,23:,:,:]=32
        if kind in ("hide-indicator","both"):pix[:,:,14:23,14:36,:]=32
        samples=[];misses=[]
        for j,rec in enumerate(lock["seedChoices"][key]):
            model=Vision(key);model.load_state_dict(torch.load(rec["file"],weights_only=True,map_location="cpu"));model.eval()
            if tag=="batch2":
                path,chosen=combine(a,model)
                if kind=="native":
                    assert np.array_equal(path,scores[f"hybrid{j}"]);assert np.array_equal(chosen,scores[f"switch{j}"])
            else:
                path=route(a,model)
                if kind=="native":assert np.array_equal(path,scores[f"{key}_{j}_path"])
            d,m=measure(path,y);samples.append(d);misses.append(m)
        out[kind]={}
        for v in [*P["views"],"all"]:
            keep=views[y[0]]==v if v!="all" else y[1]>=0
            out[kind][v]=dict(cost=float(np.asarray(samples)[:,keep].mean()),pct=float(100*np.asarray(misses)[:,keep].mean()))
    if tag=="batch2":
        for name in extra["report"]:
            for v in [*P["views"],"all"]:
                vals=[];err=[];keep=views[y[0]]==v if v!="all" else y[1]>=0
                for j in range(3):
                    d,m=measure(scores[f"{name}{j}"].astype(int),y);vals.append(d[keep]);err.append(m[keep])
                assert abs(np.mean(vals)-extra["report"][name][v]["cost"])<1e-6 and abs(np.mean(err)*100-extra["report"][name][v]["missPct"])<1e-6
    return out
results={}
for tag,(rows,frames),path in [("batch1",external(),"external"),("batch2",external_same_format(),"second")]:
    results[tag]=checkset(rows,sensor_data(rows),np.load("output/"+path+".npz"),tag)
    print(tag,{k:{a:round(b,3) for a,b in v["all"].items()} for k,v in results[tag].items()})
dump("output/ablate.json",results)
