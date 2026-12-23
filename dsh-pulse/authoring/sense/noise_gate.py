"""Local quality evidence only; no command, transcript, speaker ID, or device input."""
import numpy as np

def background(pcm):
    x=np.frombuffer(pcm,dtype="<i2").astype(float)/32768.
    if len(x)<1600:return {"kind":"short","risk":1.0}
    n=len(x)//320;frames=x[:n*320].reshape(n,320);frames=frames-frames.mean(1,keepdims=True)
    power=abs(np.fft.rfft(frames*np.hanning(320)))[:,2:]**2+1e-12
    levels=np.sqrt((frames**2).mean(1));lo,hi,peak=np.quantile(levels,[.2,.8,.98])
    if peak<.0005:return {"kind":"quiet","risk":1.0}
    floor=power[levels<=np.quantile(levels,.35)].mean(0)
    flat=float(np.exp(np.log(floor).mean())/floor.mean())
    shift=float((hi-lo)/max(.0001,hi));impulse=float(peak/max(.0001,hi))
    kind="bursty" if impulse>3.0 else "steady" if flat>.58 and shift<.60 else "varying"
    risk=min(1.,max(0.,.55*(1-flat)+.30*shift+.15*min(1.,(impulse-1)/2)))
    return {"kind":kind,"risk":round(risk,6)}

def choose(quality,raw,enhanced,options):
    if raw["speechCandidate"]:return "original"
    if not enhanced["sufficient"] or quality["kind"] in ("short","quiet"):return "insufficient"
    if not enhanced["speechCandidate"]:return "none"
    return "enhanced" if supported(quality,enhanced["support"],options) else "uncertain"

def supported(quality,scores,options):
    if quality["kind"] in ("short","quiet"):return False
    cut=options["cut"]+quality["risk"]*options["guard"]
    if quality["kind"]=="bursty":cut+=.06
    n=0
    for value in scores:
        n=n+1 if value>=cut else 0
        if n>=options["votes"]:return True
    return False
