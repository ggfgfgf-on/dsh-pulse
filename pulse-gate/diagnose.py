"""Post-hoc: no model tuning, no selection. Read actual policy histories before cue onset."""
from gate import *
from scipy.stats import rankdata
from pathlib import Path
a=load("test");raw=streams("test");runs=np.load("routes.npz");ids=a["mode"];onsets=a["at"];res=read("results.json")
def auc(y,p):
    q=int(y.sum());return None if q==0 or q==len(y) else float((rankdata(p)[y].sum()-q*(q+1)/2)/(q*(len(y)-q)))
signals=np.arange(320);risk=[];bySeed=[];before=[];change=[]
for rec in read("run/fitted.json")["selected"]:
    seed=rec["seed"];key="gate_"+str(seed);r=runs[key+"_risk"];t=runs[key+"_path"][:,:-1].astype(int)*16
    # Each evaluation uses that policy’s most recent observation by the specified time.
    risk.append(np.stack([r[signals,(t<=at).sum(1)-1] for at in [128,320,512]],1))
    before.append(r[signals,(t<onsets[:,None]).sum(1)-1])
    new=runs[key+"_miss"];old=runs["dual_"+str(seed)+"_miss"]
    change.append(np.stack([new&~old,old&~new,old&new],1))
    experts=nets(seed);net=Gate();net.load_state_dict(torch.load(rec["path"],map_location="cpu",weights_only=True));net.eval()
    # Evaluate a *different route* hard-selecting the largest weight, not a hindsight oracle.
    class Hard(nn.Module):
        def forward(self,x):
            z,w=net(x);return z,F.one_hot(w.argmax(-1),3).float()
    hard=route(a,experts,"gate",Hard());bySeed.append(assess(a,hard)[0])
risk=np.mean(risk,0);check={}
for j,at in enumerate([128,320,512]):
    ahead=onsets>at
    check[str(at)]={}
    for name,label in [("independent",ids>=2),("mismatch",ids==2),("sham",ids==3)]:
        mask=ahead & (label|(ids<2));check[str(at)][name]=dict(n=int(mask.sum()),positive=int(label[mask].sum()),auc=auc(label[mask],risk[mask,j]))
summary={}
for i,k in enumerate(P["modes"]+["all"]):
    mask=ids==i if i<4 else ids>=0
    summary[k]=dict(pre=float(np.array(before)[:,mask].mean()),changes=np.array(change)[:,mask].sum(1).mean(0).tolist(),hard=float(np.mean([seed[k]["cost"] for seed in bySeed])),
           hardMiss=float(np.mean([seed[k]["miss"] for seed in bySeed])),soft=res["report"]["gate"][k]["cost"],dual=res["report"]["dual"][k]["cost"])
sham=[r for b in raw for r in b["rows"] if r["mode"]==3]
details=dict(firstFragmentBeforeCue=sum(x["chunks"][0][0]<x["B"] for x in sham),prefixBeforeCue=sum(x["action"]<x["B"] for x in sham))
out=dict(method="Exploratory only. AUC = timing risk ranking only among targets not yet presented. changes = average added misses / recovered misses / missed by both. No time or label supplied to model beyond observed inputs.",diagnostic=check,summary=summary,shamTiming=details)
dump("diagnostic.json",out);print(json.dumps(out))
