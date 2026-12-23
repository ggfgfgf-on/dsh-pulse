"""Run the same held-out preview frames through CPU and explicitly synchronised OpenCL proposals."""
import sys,time,platform,statistics,hashlib
from pathlib import Path
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from score import read,save,pct,fetch,decode,cv2,ViewBank
def test():
    samples=read("check-training")["views"];selected=[]
    for meta in read("check-capture"):
        r=fetch("check",meta);frames=r["frames"]
        selected.extend([frames[k] for k in (3,15,25,36,48)])
    cv2.ocl.setUseOpenCL(True);available=bool(cv2.ocl.haveOpenCL() and cv2.ocl.useOpenCL())
    device=cv2.ocl.Device_getDefault().name() if available else None
    data=dict(opencv=cv2.__version__,available=available,device=device,cuda=cv2.cuda.getCudaEnabledDeviceCount(),trials=[])
    for mode in (False,True) if available else (False,):
        cv2.ocl.setUseOpenCL(mode);cost=[];proof=[];cold=[];counts=0
        for f in selected:
            image=decode(f);bank=ViewBank(samples,gpu=mode);bank.prepare(f["width"],f["height"])
            gray=cv2.cvtColor(image,cv2.COLOR_BGR2GRAY)
            for i in range(3):
                start=time.perf_counter_ns();sites=bank.propose(gray)
                if mode:cv2.ocl.finish()
                elapsed=(time.perf_counter_ns()-start)/1e6
                if i==0:cold.append(elapsed)
                else:cost.append(elapsed)
            proof.append(sorted((round(v[0][1]),round(v[0][2])) for v in sites) if sites else [])
            counts+=sum(len(group) for group in sites or [])
        data["trials"].append(dict(mode="opencl" if mode else "cpu",frames=len(selected),first=round(cold[0],5),timed=len(cost),warm=pct(cost),proposals=counts,coordinates=proof))
    if available:data["agreement"]=sum(a==b for a,b in zip(*(q["coordinates"] for q in data["trials"])))
    for t in data["trials"]:del t["coordinates"]
    return data
if __name__=="__main__":
    if sys.argv[1:]==["record"]:result=test();save("compute",result)
    else:result=read("compute")
    assert all(t["frames"]==60 and t["timed"]==120 and 0<t["warm"][0]<=t["warm"][1]<=t["warm"][2] for t in result["trials"])
    print(result)
