"""Post-lock subgroup reporting from the exact scored signals. Descriptive, no model selection."""
from score import *
from external_data import read_capture
def condition_tables(name,evRows,types,durations,groups):
    z=np.load(f"output/{name}.npz",allow_pickle=False);report={};rows=len(types)
    for policy in P["models"]+["uniform","uniform-cadence","prior08"]:
        c=z[policy];m=z[policy+"_miss"].astype(bool);by={}
        for value in ["clear","stripe","blackout","dropout"]:
            mask=types==value;by[value]=dict(n=int(mask.sum()),cost=float(c[:,mask].mean()),missPct=float(100*m[:,mask].mean()))
        for duration in sorted(set(durations.tolist())):
            mask=durations==duration;by[f"ms-{duration}"]=dict(n=int(mask.sum()),cost=float(c[:,mask].mean()),missPct=float(100*m[:,mask].mean()))
        report[policy]=by
    return dict(title=name,events=rows,groups=len(np.unique(groups)),table=report)

def make_synthetic():
    raw=torch.load("raw/test.pt",map_location="cpu",weights_only=False);data=base_feature(17,"test");cases=make_cases(data,"test");kind=[];duration=[];group=[]
    for row,g in enumerate(cases["group"]):
        events=np.asarray(raw[int(g)]["events"])
        for s,e in events:
            if s<=63:kind.append(["clear","stripe","blackout","dropout"][cases["mechanism"][row]]);duration.append(cases["duration"][row]*16);group.append(int(g))
    out=condition_tables("test",None,np.array(kind),np.array(duration),np.array(group));assert out["events"]==np.load("output/test.npz")["neural-kalman-gdn"].shape[1];return out

def make_external():
    events=json.loads(Path("external_events.json").read_text(encoding="utf-8"));feat=np.load("cache/external-17.npz",allow_pickle=False);types=[];dur=[];groups=[]
    for idx,row in enumerate(events):
        for e in row["events"]:
            if e["startMs"]<=1008:types.append(row["lane"]);dur.append(feat["duration"][idx]);groups.append(row["group"])
    return condition_tables("external",None,np.asarray(types),np.asarray(dur),np.asarray(groups))

result={"synthetic":make_synthetic(),"external":make_external()}
Path("output/subgroups.json").write_text(json.dumps(result,indent=2),encoding="utf-8");print(json.dumps({k:v["table"]["neural-kalman-gdn"] for k,v in result.items()},indent=2))
