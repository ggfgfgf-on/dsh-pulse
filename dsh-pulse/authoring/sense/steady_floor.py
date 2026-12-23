"""Clip-only steady background suppression for optional acoustic evidence."""
import numpy as np

def suppress(pcm):
    if not 2<=len(pcm)<=96000 or len(pcm)%2:raise ValueError("invalid mono clip")
    x=np.frombuffer(pcm,dtype="<i2").astype(float)/32768
    if len(x)<4800:return pcm
    n=512;hop=160;window=np.sqrt(np.hanning(n))
    padded=np.pad(x,(n,n+(-len(x))%hop),mode="reflect")
    blocks=np.lib.stride_tricks.sliding_window_view(padded,n)[::hop]
    z=np.fft.rfft(blocks*window,axis=1);power=np.abs(z)**2
    # Separate persistent tones by their temporal median and local band energy.
    band=np.pad(power,((0,0),(2,2)),mode="edge")
    band=sum(band[:,i:i+power.shape[1]] for i in range(5))/5
    floor=np.maximum(np.quantile(band,.25,axis=0)*1.6,np.median(power,axis=0)) + 1e-7
    ratio=band/floor
    boost=np.clip((ratio-2.4)/np.maximum(ratio,.01),0,1)**1.6
    boost[:,:3]=0;boost[:,200:]=0
    # Require excess energy in several bands, not one isolated fan harmonic.
    evidence=np.mean(ratio[:,4:124].reshape(len(z),20,6),axis=2)
    active=np.sum(evidence>3.2,axis=1)>=3
    envelope=np.convolve(active.astype(float),[.15,.2,.3,.2,.15],mode="same")
    y=np.fft.irfft(z*boost*envelope[:,None],axis=1)*window
    result=np.zeros_like(padded);weight=np.zeros_like(padded)
    for i,r in enumerate(y):
        j=i*hop;result[j:j+n]+=r;weight[j:j+n]+=window**2
    clean=(result/np.maximum(weight,1e-9))[n:n+len(x)]
    return np.rint(np.clip(clean*32768,-32768,32767)).astype("<i2").tobytes()
