"""Profile one real CPU model in a tight loop, not an endurance run or live frame rate."""
from pathlib import Path
import argparse, gc, hashlib, json, math, os, sys, tempfile, time
if not __debug__ or os.name!="nt":raise SystemExit("Windows with assertions required")
ap=argparse.ArgumentParser();ap.add_argument("pack",type=Path);ap.add_argument("--record",action="store_true")
ap.add_argument("--natural",action="store_true",help="Keep the post-warmup allocation state instead of forcing a collection")
ap.add_argument("--baseline-root",type=Path,help="Path to the unmodified preview.12 package for the baseline only")
ap.add_argument("--variant",choices=("baseline","reused"),required=True);args=ap.parse_args()
root=Path(__file__).resolve().parents[2]
if args.variant=="baseline" and not args.baseline_root:ap.error("--baseline-root is required for baseline")
if args.variant=="reused" and args.baseline_root:ap.error("--baseline-root is only for baseline")
runtime=(args.baseline_root.resolve() if args.baseline_root else root)/"authoring"/"runtime"
if args.baseline_root:
    assert hashlib.sha256((runtime/"worker.py").read_bytes()).hexdigest()=="6ded5db832fd9b38ef69a8ff9c46188c330b31d34767642ad42944c752e5615f"
    for name in ("automatic.py","engine.py","catalog.json"):
        assert (runtime/name).read_bytes()==(root/"authoring"/"runtime"/name).read_bytes(),name
sys.path.insert(0,str(runtime))
os.environ.update(OMP_NUM_THREADS="1",MKL_NUM_THREADS="1",OPENBLAS_NUM_THREADS="1",CUDA_VISIBLE_DEVICES="-1")
import worker
from engine import torch,np
from automatic import sampling_model
torch.set_num_threads(1);torch.set_num_interop_threads(1)
pack=args.pack.resolve();catalog=json.loads((runtime/"catalog.json").read_bytes())
assert hashlib.sha256(pack.read_bytes()).hexdigest()==catalog["sha256"]
assert hasattr(worker,"Counters")== (args.variant=="reused")
stats={"variant":args.variant,"source":hashlib.sha256((runtime/"worker.py").read_bytes()).hexdigest(),
       "mode":"accelerated: CPU auto; 80ms logical frames; no IPC or duration claim",
       "python":sys.version.split()[0],"model":catalog["sha256"],"frames":16000,"budgetMs":40}
def evaluate(model):
    model.warm();model.reset()
    if not args.natural:gc.collect()
    else:stats["initialState"]="as warmed, no forced collection"
    pauses=[];marks={};latency=[];memory=[];over=[];peak=0;chosen=0
    def collect(phase,info):
        level=info["generation"]
        if phase=="start":marks[level]=time.perf_counter_ns()
        else:pauses.append((i,level,(time.perf_counter_ns()-marks[level])/1e6,info["collected"]))
    i=0;gc.callbacks.append(collect)
    try:
        for i in range(1,stats["frames"]+1):
            grid=[.3+.09*math.sin((i+3*j)*.23)+(.17 if i%12==j else 0) for j in range(16)]
            begin=time.perf_counter_ns();reply=model.step(i*80,1,grid=grid)
            model.report_cost((time.perf_counter_ns()-begin)/1e6);chosen+=int(reply["reason"]=="ok")
            reading=time.perf_counter_ns();rss=worker.rss_mib();end=time.perf_counter_ns()
            assert 0<rss<=1536;peak=max(peak,rss);ms=(end-begin)/1e6
            latency.append(ms);memory.append((end-reading)/1e6)
            if ms>40:over.append([i,round(ms,3),round(memory[-1],3)])
    finally:gc.callbacks.remove(collect)
    return dict(used=chosen,over40=over,peakMiB=peak,maxMs=round(max(latency),3),p95Ms=round(float(np.percentile(latency,95)),3),
                rssMaxMs=round(max(memory),3),rssMedianUs=round(1000*float(np.median(memory)),3),
                automaticCollections=[sum(1 for _,gen,_,_ in pauses if gen==level) for level in (0,1,2)],
                fullPauses=[[n,round(ms,3),count] for n,gen,ms,count in pauses if gen==2])
with tempfile.TemporaryDirectory(prefix="pulse-runtime-") as temp:
    with sampling_model(pack,"auto",Path(temp),"cpu") as model:stats.update(evaluate(model))
print(json.dumps(stats),flush=True)
if args.record:
    dest=root/"results"/"field-63"/("worker-"+("natural-" if args.natural else "")+args.variant+".json");dest.parent.mkdir(parents=True,exist_ok=True)
    with dest.open("x",encoding="utf8",newline=chr(10)) as f:json.dump(stats,f,indent=2);f.write(chr(10))
