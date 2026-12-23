"""Verify immutable inputs, per-event arithmetic and reproducibility without refitting."""
from pathlib import Path
import sys,collections
sys.path.insert(0,str(Path(__file__).resolve().parent))
from metrics import base,cfg,read,sha,save,verify,np,paired,root

def run():
    for k in ("sound","window","duplex"):verify(k)
    for p,h in read("prefix-lock.json")["stamp"].items():assert sha(p)==h,p
    for p,h in read("prefill.json")["source"].items():assert sha(p)==h,p
    for p,h in read("../skill-chains/release.json")["files"].items():assert sha(root/"dsh-pulse"/p)==h,p
    assert read("runtime.json")["first"]["steps"]+read("runtime.json")["second"]["steps"]==13824
    assert sha("clock.f32")==read("clock-model.json")["sha256"]
    for split in ("first","second"):
        r=read(split+"-clock.json");d=read(split+"-duplex.json");a=read(split+"-ablation.json")
        assert r["source"]==sha(split+"-window.json.gz") and r["decisions"]==sha(split+"-decisions.npz")
        assert r["seal"]==verify("window") and d["seal"]==verify("duplex") and d["raw"]==sha(split+"-duplex.npz")
        assert a["prefix"]==432 and a["checked"]==8*r["events"]
        with np.load(base/(split+"-duplex.npz"),allow_pickle=False) as data:
            for k in ["dual1","dual2","tunedSingle"]:
                assert paired(data["tuned"],data[k],data["groups"],data["strata"])==d["contrasts"][k]
            assert len(np.unique(data["groups"]))==512
        assert not set(range(cfg["duplex"]["base"]["dev"],cfg["duplex"]["base"]["dev"]+512))&set(range(cfg["duplex"]["base"][split],cfg["duplex"]["base"][split]+512))
    audio=read("sound-complete.json")
    assert audio["seal"]==verify("sound") and audio["first"]==sha("fresh.npz") and audio["supplement"]==sha("completed-items.npz")
    for batch in (read("sound-old.json"),audio):
        for key in ["clean","noise"]:
            group=batch[key];assert sum(group["anyCorrect"])+group["none"]==batch["n"]
            for candidate,metrics in group["scores"].items():
                matrix=np.asarray(metrics["matrix"]);assert matrix.sum(1).tolist()==batch["counts"] and np.trace(matrix)==metrics["correct"]
                for label,ref in [("vsLab","lab03"),("vs15","v15")]:
                    p=metrics[label];assert p["win"]-p["loss"]==metrics["correct"]-group["scores"][ref]["correct"]
    activity=read("prefill.json")
    assert activity["n"]==len(activity["records"])==144 and activity["writes"]==sum(r[3] for r in activity["records"])==96
    assert len({(r[0],r[1]) for r in activity["records"]})==144
    assert collections.Counter(r[2] for r in activity["records"])==activity["outcomes"]
    for r in read("comparisons.json"):
        assert abs(r["baseMiss"]-r["miss"]-r["net"])<.00001
        assert (r.get("uniqueInSet",0)<=r["win"] and r["loss"]<=r["miss"] and r["win"]<=r["baseMiss"])
    assert len(read("decisions.json"))==28 and len(read("tables.json"))==12
    included=[p for p in base.iterdir() if p.is_file() and p.name not in ("manifest.json","README.zh.md","build-view.py","tables.template.html")]
    manifest={p.name:sha(p) for p in sorted(included)}
    if sys.argv[1:]==["record"]:save("manifest.json",manifest)
    else:
        for p,h in read("manifest.json").items():assert sha(p)==h,p
    print("PASS",len(manifest),"artifacts; prior plugin unchanged; all groups checked")

if __name__=="__main__":run()
