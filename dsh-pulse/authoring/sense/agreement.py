"""A local agreement check, deliberately independent of clip-level command interpretation."""
def overlap_support(quality,original,filtered,parameters):
    if len(original)!=len(filtered) or not original:raise ValueError("window alignment")
    if quality["kind"] in ("short","quiet"):return False
    need=parameters["count"]+int(quality["kind"]=="bursty" or quality["risk"]>.68)
    floor=parameters["minimum"]*(1+quality["risk"]*.5)
    run=0
    for i,score in enumerate(filtered):
        run=run+1 if score>=.34 else 0
        if run>=need and max(original[i+1-run:i+1])>=floor:return True
    return False
