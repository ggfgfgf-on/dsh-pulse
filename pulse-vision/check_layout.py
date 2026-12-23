from frames import *
from retention import external_same_format
from collections import Counter
lock=read("locked.json");assert sha("plan.json")==lock["hashes"]["plan.json"]
assert P["views"]==["original","relocated","recolor","occluded"]
out={}
for name,group in [("validation",synth("validation")),("synthetic",synth("test")),("first",external()[0]),("second",external_same_format()[0])]:
    counts=Counter(x["view"] for x in group);assert len(counts)==4 and len(set(counts.values()))==1
    # Check actual pixel polarity in a clean background area, not just view names.
    avg={key:float(np.mean([x["rgb"][1:,30,0].mean() for x in group if x["view"]==key])) for key in P["views"]}
    for i in range(0,len(group),4):
        sample=group[i:i+4];assert [x["view"] for x in sample]==P["views"]
        assert all([e[:2] for e in x["events"]]==[e[:2] for e in sample[0]["events"]] for x in sample)
        assert all(x["rgb"][1:,30,0].mean()>190 if x["view"]=="recolor" else x["rgb"][1:,30,0].mean()<65 for x in sample)
    out[name]=dict(episodes=counts,background=avg)
dump("output/layout-audit.json",out);print(json.dumps(out))
