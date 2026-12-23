"""Paired proposal timing only. All arms decode the same isolated test images before timing."""
import sys,time,collections
from pathlib import Path
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from score import cv2,ViewBank,read,save,fetch,decode,pct,np

def coarse(gray,needles,mode):
    gpu=mode!="cpu";small=cv2.resize(gray,(144,86),interpolation=cv2.INTER_AREA)
    if gpu:small=cv2.UMat(small)
    result=[]
    for w,h,template in needles:
        scores=cv2.matchTemplate(small,template,cv2.TM_CCOEFF_NORMED)
        if mode=="batch":scores=cv2.copyMakeBorder(scores,0,h-1,0,w-1,cv2.BORDER_CONSTANT,value=-1)
        elif gpu:scores=scores.get()
        result.append(scores)
    if mode=="batch":
        together=cv2.vconcat(result);assert isinstance(together,cv2.UMat)
        result=np.split(together.get(),len(needles),axis=0)
    peaks=[]
    for scores in result:
        _,value,_,center=cv2.minMaxLoc(scores);peaks.append(center if value>=.53 else None)
    if gpu:cv2.ocl.finish()
    return peaks

def measure():
    views=read("check-training")["views"];samples=[]
    for m in read("check-capture"):
        r=fetch("check",m)
        for i in [4,18,32]:samples.append(cv2.cvtColor(decode(r["frames"][i]),cv2.COLOR_BGR2GRAY))
    cv2.ocl.setUseOpenCL(True);available=bool(cv2.ocl.haveOpenCL() and cv2.ocl.useOpenCL())
    device=cv2.ocl.Device_getDefault().name() if available else None
    record=dict(available=available,device=device,opencv=cv2.__version__,rows=[])
    for subset in [[0,2],[0,1,2,3,5]]:
        units=[ViewBank([views[k]]) for k in subset];prepared=[]
        for bank in units:
            bank.prepare(640,384);prepared.extend((q[5].shape[1],q[5].shape[0],q[5]) for q in bank.templates)
        baseline=[]
        for mode in (["cpu","sync","batch"] if available else ["cpu"]):
            cv2.ocl.setUseOpenCL(mode!="cpu");templates=[(w,h,t if mode=="cpu" else cv2.UMat(t)) for w,h,t in prepared]
            values=[];equal=0;matches=0
            tick=time.perf_counter_ns();coarse(samples[0],templates,mode);first=(time.perf_counter_ns()-tick)/1e6
            for k,frame in enumerate(samples):
                for j in range(2):
                    tick=time.perf_counter_ns();peaks=coarse(frame,templates,mode);values.append((time.perf_counter_ns()-tick)/1e6)
                if mode=="cpu":baseline.append(peaks)
                equal+=int(baseline[k]==peaks);matches+=sum(a==b for a,b in zip(baseline[k],peaks))
            record["rows"].append(dict(views=len(subset),mode=mode,templates=len(prepared),frames=len(samples),runs=len(values),first=round(first,4),warm=pct(values),agree=equal,peakMatch=matches))
    return record
if __name__=="__main__":
    if sys.argv[1:]==["record"]:v=measure();save("compute",v)
    else:v=read("compute")
    assert all(t["frames"]==36 and t["runs"]==72 and t["templates"]==25*t["views"] and 0<t["warm"][0]<=t["warm"][1]<=t["warm"][2] for t in v["rows"])
    print(v)
