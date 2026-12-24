"""Run real OpenCV detection on generated static samples; no user capture."""
import argparse,sys,json,time,math
from pathlib import Path
import numpy as np,cv2
ROOT=Path(__file__).resolve().parents[2];sys.path.insert(0,str(ROOT/"visual"))
from scene_bank import SceneBank
def run(seconds,live=False):
    cv2.setNumThreads(1);samples=seconds*12;size=160
    rng=np.random.default_rng(620714)
    icons=[np.repeat(np.repeat(rng.integers(0,2,(8,8),dtype=np.uint8)*221+17,4,axis=1),4,axis=0) for _ in range(2)]
    views=[dict(box=[0,0,200,200],aspect=10000,shade="".join(format(int(x//17),"x") for x in patch.flat),chroma=[0]*32) for patch in icons]
    tracker=SceneBank(views,[1,1],extended=True);stats={"frames":samples,"visible":0,"found":0,"absent":0,"falseVisible":0,"wrongPosition":0,"segments":[],"ambiguous":0,"duplicateClaims":0};elapsed=[]
    origin=time.perf_counter()
    for i in range(samples):
        if live:time.sleep(max(0,origin+i/12-time.perf_counter()))
        img=np.full((size,size,3),96,np.uint8);phase=i%180;xs=[16+int(80*phase/179),96-int(80*phase/179)]
        missing=30<=phase<84;duplicate=105<=phase<116
        boxes=[]
        for k,(x,y) in enumerate(zip(xs,[24,96])):
            boxes.append((x,y))
            if k==0 and missing:continue
            img[y:y+32,x:x+32,:]=icons[k][:,:,None]
        if duplicate:img[24:56,8:40,:]=icons[0][:,:,None]
        t=time.perf_counter();frame=tracker.step(img,(t-origin)*1000 if live else i*1000/12);elapsed.append(1000*(time.perf_counter()-t))
        assert frame["status"]!="stopped",(i,frame)
        for k,item in enumerate(frame["targets"]):
            if k==0 and missing:
                stats["absent"]+=1;stats["falseVisible"]+=int(item["region"] is not None);continue
            if k==0 and duplicate:
                stats["ambiguous"]+=1;stats["duplicateClaims"]+=int(item["region"] is not None);continue
            stats["visible"]+=1
            if not item["region"]:continue
            x,y=boxes[k];l,u,r,b=item["region"];wrong=math.dist(((l+r)*size/2000,(u+b)*size/2000),(x+16,y+16))>4
            stats["wrongPosition"]+=int(wrong);stats["found"]+=int(not wrong)
            if not k and (not stats["segments"] or stats["segments"][-1][1]!=item["segment"]):stats["segments"].append([i,item["segment"]])
    stats["wallSeconds"]=round(time.perf_counter()-origin,3);stats["paced"]=live
    stats["p95Ms"]=round(float(np.percentile(elapsed,95)),3);stats["streamSeconds"]=seconds
    print(json.dumps(stats),flush=True)
    assert not stats["falseVisible"] and not stats["wrongPosition"] and not stats["duplicateClaims"]
    assert stats["found"]>=.9*stats["visible"] and len(stats["segments"])>=3*(seconds//15)
    return stats
if __name__=="__main__":
    if not __debug__:raise SystemExit("Keep assertions enabled")
    p=argparse.ArgumentParser();p.add_argument("--record",action="store_true");p.add_argument("--smoke",action="store_true");args=p.parse_args()
    assert not (args.smoke and args.record)
    stats=run(15 if args.smoke else 60,not args.smoke)
    if args.record:
        out=ROOT/"results/field-62/scene.json";out.parent.mkdir(parents=True,exist_ok=True)
        with out.open("x",encoding="utf8",newline="\n") as f:json.dump(stats,f,indent=2);f.write("\n")
