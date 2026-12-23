"""Clip-local spectral noise suppression. Only for explicitly supplied replay audio."""
import numpy as np

def enhance(pcm):
    if not 2<=len(pcm)<=96000 or len(pcm)%2:raise ValueError("Expected up to 3 s of mono PCM16")
    x=np.frombuffer(pcm,dtype="<i2").astype(float)/32768
    if len(x)<1024 or np.max(np.abs(x))<1e-4:return pcm
    size=512;hop=128
    padded=np.pad(x,(size,size+(-len(x))%hop),mode="reflect")
    window=np.hanning(size)**.5
    frames=np.lib.stride_tricks.sliding_window_view(padded,size)[::hop]
    z=np.fft.rfft(frames*window,axis=1);power=np.abs(z)**2
    average=(np.roll(power,1,axis=1)+2*power+np.roll(power,-1,axis=1))/4
    # Estimate the floor per frequency bin; retain a residual to limit isolated tonal artifacts.
    noise=np.quantile(average,.23,axis=0)*1.65+1e-10
    smooth=np.pad(average,((1,1),(0,0)),mode="edge")
    ratio=(smooth[:-2]+2*smooth[1:-1]+smooth[2:])/(4*noise)
    gain=np.clip(1-1.35/np.maximum(ratio,.001),.07,1)
    freq=np.fft.rfftfreq(size,1/16000)
    gain[:,freq<65]*=.12;gain[:,freq>6200]*=.4
    cleaned=np.fft.irfft(z*gain,axis=1)*window
    out=np.zeros_like(padded);mass=np.zeros_like(padded)
    for i,frame in enumerate(cleaned):
        j=i*hop;out[j:j+size]+=frame;mass[j:j+size]+=window**2
    y=(out/np.maximum(mass,1e-9))[size:size+len(x)]
    y*=min(3.,.8/max(1e-6,np.max(np.abs(y))))
    return np.rint(np.clip(y*32768,-32768,32767)).astype("<i2").tobytes()

def proposal(pcm,predict,settings):
    from activity import local_scores,intervals
    from edges import refine
    filtered=enhance(pcm)
    values=local_scores(filtered,predict,480)
    spans=intervals(values,settings["cut"],settings["votes"])
    broad=[dict(startMs=a/16,endMs=b/16) for a,b in spans]
    return dict(scope="clip",verified=False,command=False,speechCandidate=bool(spans),
                segments=broad,refined=refine(filtered,broad),windows=len(values),windowMs=480,hopMs=160,
                sufficient=len(values)>=settings["votes"],maxEvidence=max(r[2] for r in values))
