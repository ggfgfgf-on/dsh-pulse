"""Separate short-frame detector for an explicit mono replay. No recognition or device IO."""
from pathlib import Path
import json

def activity(pcm,mode):
    import webrtcvad
    if not 2<=len(pcm)<=96000 or len(pcm)%2 or mode not in (1,2,3):raise ValueError("invalid activity input")
    vad=webrtcvad.Vad(mode);out=[]
    for i in range(0,len(pcm)-639,640):
        out.append(int(vad.is_speech(pcm[i:i+640],16000)))
    return out

def spans(bits,minimum):
    start=None;ranges=[]
    for k,value in enumerate([*bits,0]):
        if value and start is None:start=k
        if not value and start is not None:
            if k-start>=minimum:ranges.append((20*start,20*k))
            start=None
    return ranges

def agree(ranges,values,minimum):
    return [(a,b) for a,b in ranges if any(p>=minimum and min(b,e/16)-max(a,s/16)>=40 for s,e,p in values)]

def inspect_activity(pcm,scores):
    params=json.loads(Path(__file__).with_name("vad-policy.json").read_bytes())
    try:bits=activity(pcm,params["mode"])
    except ImportError:return dict(available=False,reason="missing-webrtcvad",command=False,verified=False)
    intervals=spans(bits,params["run"]);supported=agree(intervals,scores,params["weak"])
    return dict(available=True,frameMs=20,frames=len(bits),minimumFrames=params["run"],
       sufficient=len(bits)>=params["run"],segments=[dict(startMs=a,endMs=b,localSupport=(a,b) in supported) for a,b in intervals],
       command=False,verified=False,scope="clip")
