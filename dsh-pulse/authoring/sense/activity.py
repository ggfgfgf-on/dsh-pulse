"""Localized acoustic evidence for explicit clips only. No text, voice ID or microphone access."""
import sys
from pathlib import Path
import numpy as np
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from audio_model import load
LABELS={"Speech","Child speech, kid speaking","Conversation","Narration, monologue","Speech synthesizer"}
HOP=2560

def windows(size,n):
    # At most one additional shorter tail hop. Never pad with another clip.
    for off in sorted({0,max(0,n-size),*range(0,n-size+1,HOP)}):
        yield off,min(n,off+size)

def local_scores(pcm,predict,ms):
    if len(pcm)<2 or len(pcm)>96000 or len(pcm)%2 or ms not in (480,880):raise ValueError("invalid local clip")
    out=[]
    for start,stop in windows(int(ms*16),len(pcm)//2):
        part=pcm[2*start:2*stop]
        scores=predict(part);prob=max([row["score"] for row in scores if row["label"] in LABELS]+[0.])
        out.append((start,stop,prob))
    return out

def intervals(values,cut,count):
    segments=[];run=[]
    for row in [*values,(0,0,-1)]:
        if row[2]>=cut:run.append(row);continue
        if len(run)>=count:
            a,b=run[0][0],run[-1][1]
            if segments and segments[-1][1]>=a:segments[-1][1]=b
            else:segments.append([a,b])
        run=[]
    return segments

def detect(pcm,predict,settings):
    values=local_scores(pcm,predict,settings["windowMs"])
    raw=intervals(values,settings["cut"],settings["count"])
    return {"scope":"clip","speechCandidate":bool(raw),"command":False,"verified":False,
            "windowMs":settings["windowMs"],"hopMs":HOP//16,"windows":len(values),
            "segments":[{"startMs":a/16,"endMs":b/16} for a,b in raw],
            "maxEvidence":max(v[2] for v in values),"sufficient":len(values)>=settings["count"]}
