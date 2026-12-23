"""Refine only positive window support with local energy. Never invent outside evidence."""
import numpy as np

def refine(pcm,coarse):
    if not coarse:return []
    samples=np.frombuffer(pcm,dtype="<i2").astype(np.float64)/32768
    bins=np.pad(samples,(0,(-len(samples))%160)).reshape(-1,160)
    level=np.sqrt(np.mean(bins**2,axis=1))
    floor=np.quantile(level,.20);out=[]
    for item in coarse:
        a=int(item["startMs"]//10);b=int(np.ceil(item["endMs"]/10))
        part=level[a:b];high=float(np.max(part))
        active=part>=max(1e-4,floor*1.8,high*.055)
        keep=np.flatnonzero(active & (np.convolve(active.astype(int),[1,1,1],mode="full")[1:-1]>=2))
        if len(keep)<4:continue
        begin=max(item["startMs"],(a+int(keep[0])-1)*10)
        finish=min(item["endMs"],(a+int(keep[-1])+2)*10)
        if finish>begin:out.append(dict(startMs=begin,endMs=finish))
    return out
