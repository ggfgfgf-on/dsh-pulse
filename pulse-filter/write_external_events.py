import json
from external_data import read_capture
groups,frames=read_capture("external.gz")
out=[]
for group in groups:
    reference=[(int(round(s/16)),int(round(e/16))) for s,e,vis in group[0]["events"]]
    for lane in group:
        local=[(int(round(s/16)),int(round(e/16))) for s,e,vis in lane["events"]]
        assert reference==local, (group[0]["group"],lane["mechanism"])
        out.append({"group":lane["group"],"lane":lane["mechanism"],"events":[{"startMs":float(s),"endMs":float(e),"start":int(round(s/16)),"end":int(round(e/16)),"visible":[bool(x) for x in vis]} for s,e,vis in lane["events"]]})
open("external_events.json","w",encoding="utf-8").write(json.dumps(out,indent=2))
print(len(out),frames)
