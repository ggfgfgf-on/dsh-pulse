"""Derive order-sensitive speech features from 32 ms frames, with a 16 ms hop."""
import numpy as np

def temporal(pcm):
    x=np.frombuffer(pcm,dtype="<i2").astype(np.float64)/32768.
    if not len(x) or len(x)>48000:raise ValueError("Expected at most 3 seconds of mono PCM")
    x=np.pad(x,(0,max(0,512-len(x))))
    frames=np.lib.stride_tricks.sliding_window_view(x,512)[::256]
    frames=frames-frames.mean(1,keepdims=True)
    y=frames*np.hanning(512)
    power=abs(np.fft.rfft(y))**2+1e-12;frequency=np.fft.rfftfreq(512,1/16000)
    share=power/power.sum(1,keepdims=True)
    rms=np.sqrt((frames**2).mean(1)+1e-12);env=rms/max(rms.max(),1e-6)
    edges=[0,100,200,350,500,750,1000,1500,2000,2500,3000,4000,5500,6800,8100]
    bands=np.stack([share[:,(frequency>=a)&(frequency<b)].sum(1) for a,b in zip(edges,edges[1:])],1)
    autocorr=np.fft.irfft(abs(np.fft.rfft(y,n=1024))**2,n=1024)[:,:245]
    normalized=autocorr/(autocorr[:,0:1]+1e-9)
    peak=normalized[:,40:212].max(1);pitch=40+normalized[:,40:212].argmax(1)
    loud=env>=.1;voiced=(peak>.32)&loud
    series=np.column_stack((env,peak,voiced,voiced*40/pitch,loud,bands,
                (share*frequency).sum(1)/8000,-(share*np.log(share)).sum(1)/6,
                share.max(1),np.mean((frames[:,1:]>0)!=(frames[:,:-1]>0),axis=1)))
    static=np.r_[series.mean(0),series.std(0),np.quantile(series,[.2,.8],axis=0).ravel()]
    motion=[]
    for lag in (1,4,12):
        diff=series[lag:]-series[:-lag] if len(series)>lag else np.zeros_like(series[:1])
        motion.extend([np.abs(diff).mean(0),np.sqrt(np.mean(diff*diff,axis=0))])
    centered=series-series.mean(0);mod=np.abs(np.fft.rfft(centered,n=256,axis=0))**2
    hz=np.fft.rfftfreq(256,.016);total=mod.sum(0)+1e-8
    for lo,hi in [(1,3),(3,8),(8,15)]:motion.append(mod[(hz>=lo)&(hz<hi)].sum(0)/total)
    return static.astype(np.float32),np.concatenate(motion).astype(np.float32)

