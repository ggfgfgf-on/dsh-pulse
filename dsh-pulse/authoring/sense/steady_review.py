"""Optional secondary activity branch. Leave all prior outputs untouched."""
import json,hashlib
from pathlib import Path
from frame_activity import activity,spans,agree
from steady_floor import suppress
from supported_activity import bound_support

def check_steady(pcm,windows):
    data=Path(__file__).with_name("floor-policy.json").read_bytes()
    if hashlib.sha256(data).hexdigest()!="8499a8583f24c04094ae4b3eba5f12a031fb0a10a1eea16b2d3056c0ee26d5c7":raise ValueError("changed activity settings")
    p=json.loads(data);clean=suppress(pcm)
    try:bits=activity(clean,p["mode"])
    except ImportError:return dict(available=False,command=False,verified=False,reason="missing-webrtcvad")
    intervals=spans(bits,p["run"]);supported=agree(intervals,windows,p["weak"])
    rows=[dict(startMs=a,endMs=b,localSupport=(a,b) in supported) for a,b in intervals]
    return dict(available=True,command=False,verified=False,scope="clip",frameMs=20,frames=len(bits),minimumFrames=p["run"],
        sufficient=len(pcm)>=9600,segments=rows if len(pcm)>=9600 else [],
        localized=bound_support(pcm,rows,windows,p["weak"]) if len(pcm)>=9600 else [])
