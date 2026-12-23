"""Use the frozen functions without overwriting any primary capture, output or parameter."""
from score import *
from pathlib import Path
import shutil,tempfile,contextlib
from PIL import Image
def raw_events(src):
    rows=[];frames=0
    with gzip.open(src,"rb") as f:
        def get(s):return struct.unpack("<"+s,f.read(struct.calcsize("<"+s)))
        n=get("i")[0];assert n==32
        for g in range(n):
            head=get("11i");assert head[0]==g;seen=[];signals=[]
            while True:
                tag=get("B")[0]
                if tag==0:break
                if tag==1:signals.append([get("d")[0],1040.])
                elif tag==2:signals[-1][1]=get("d")[0]
                else:
                    assert tag==3;t,finish,phase,period=get("4d");frames+=1
                    img=Image.frombytes("RGBA",(96,64),f.read(96*64*4),"raw","BGRA")
                    lamps=[]
                    for k in range(4):
                        x=k%2*48+24;y=k//2*32+19
                        region=[img.getpixel((x+dx,y+dy))[:3] for dx,dy in [(0,0),(1,0),(0,1),(-1,0),(0,-1)]]
                        assert len(set(region))==1;lamps.append(region[0]==(60,179,113))
                    assert len(set(lamps))==1;seen.append((t,finish,lamps[0]))
            grid=[]
            for when in ms:
                frame=next((v for v in reversed(seen) if v[1]<=when),None)
                grid.append(frame[0] if frame and frame[2] else -1)
            rows.extend([([v for v in signals if v[0]<=1008],grid)]*4)
        assert not f.read(1)
    return rows,frames

def validate_replica(root):
    report=read(root/"replication/windows.json");archive=root/"replication/windows.npz";assert sha(archive)==report["archiveSha"]
    truth,n=raw_events(root/"replication.gz");assert report["rawFrames"]==n
    tested=0;scorecount=0
    with np.load(archive) as z:
        for key,rec in report["summary"].items():
            for j,cost in enumerate(rec["seedCosts"]):
                prefix=key+"_"+str(j);p=z[prefix+"_path"].astype(int);assert p.shape==(128,13)
                assert (p[:,0]==0).all() and (p[:,-1]==63).all() and ((np.diff(p)>=2)&(np.diff(p)<=8)).all()
                delays=[next((k*16-a for k in path if grid[k]>=a and k*16<b),300.) for path,(events,grid) in zip(p,truth) for a,b in events]
                assert np.allclose(delays,z[prefix+"_cost"]) and abs(np.mean(delays)-cost)<1e-7
                tested+=len(p);scorecount+=len(delays)
    out=dict(paths=tested,scores=scorecount,frames=n,capture=sha(root/"replication.gz"),protocol=sha(root/"replication-plan.json"),
        evaluator=sha(root/"replicate.py"),selection=sha(root/"lock.json"),weightsChanged=False)
    dump(root/"replication/audit.json",out);print(out,flush=True)

def run():
    cfg=check_lock();plan=read("replication-plan.json");root=Path.cwd();dest=root/"replication"
    assert plan["groups"]==P["external"]["groups"] and plan["seed"]!=P["external"]["seed"]
    assert sha("external.gz")!=sha("replication.gz")
    dest.mkdir(exist_ok=True)
    # The sealed reader uses a fixed relative filename. A disposable evaluation directory
    # supplies the new capture under that name; original lock and both inputs stay intact.
    with tempfile.TemporaryDirectory(prefix="world-test-") as tmp:
        folder=Path(tmp);shutil.copyfile("replication.gz",folder/"external.gz");shutil.copyfile("lock.json",folder/"lock.json")
        files=[v["path"] for entries in cfg["choices"].values() for v in entries]+[f"weights/encoder-{s}.pt" for s in P["seeds"]]
        for name in files:
            p=folder/name;p.parent.mkdir(exist_ok=True,parents=True);shutil.copyfile(name,p);assert sha(p)==cfg["hashes"][name]
        with contextlib.chdir(folder):
            for seed in P["seeds"]:assemble("external",seed)
            evaluate("external",cfg)
            for ext in [".npz",".json"]:shutil.copyfile("output/external"+ext,dest/("windows"+ext))
    validate_replica(root)
if __name__=="__main__":
    if "--verify" in sys.argv:check_lock();validate_replica(Path.cwd())
    else:run()
