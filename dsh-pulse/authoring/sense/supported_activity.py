"""Keep activity evidence separate and bound any optional hint by original local support."""
from edges import refine

def bound_support(pcm,segments,scored,weak):
    windows=[]
    for seg in segments:
        for start,stop,value in scored:
            if value<weak:continue
            a=max(start/16,seg["startMs"]);b=min(stop/16,seg["endMs"])
            if b-a<40:continue
            if windows and windows[-1]["endMs"]>=a:windows[-1]["endMs"]=max(windows[-1]["endMs"],b)
            else:windows.append(dict(startMs=a,endMs=b))
    return refine(pcm,windows)
