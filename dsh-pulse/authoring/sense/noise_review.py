"""Non-authoritative review of two local outputs on the same clip."""
import hashlib,json
from pathlib import Path
from agreement import overlap_support
from noise_gate import background

def review(pcm,plain,filtered):
    if len(plain)!=len(filtered) or not plain:raise ValueError("Unsupported window alignment")
    data=Path(__file__).with_name("agreement.json").read_bytes()
    if hashlib.sha256(data).hexdigest()!="03aa4bc1ed9d3da181afa47296cc1b40d1f826e677b1a0ba3eea99e81f42c255":raise ValueError("Changed noise review")
    params=json.loads(data);quality=background(pcm)
    need=params["count"]+int(quality["kind"]=="bursty" or quality["risk"]>.68)
    if len(plain)<need or quality["kind"] in ("short","quiet"):level="insufficient"
    elif overlap_support(quality,plain,filtered,params):level="overlap"
    else:level="no-support"
    return dict(background=quality["kind"],support=level,required=need,verified=False,command=False)
