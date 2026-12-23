"""Unplanned post-hoc check. Do not use these policies for model selection."""
from value import *
from collections import Counter
for f,h in read("sealed.json")["hashes"].items():assert sha(f)==h
a=load("test");arch=np.load("routes.npz");assert sha("routes.npz")==read("results.json")["routesHash"]
prep=read("chosen.json");jitter=np.random.default_rng(725107)
class Offset(nn.Module):
    def __init__(self,j,sign):super().__init__();self.j=j;self.sign=sign
    def forward(self,x):
        g=x.new_zeros((len(x),x.size(1),2))
        if x.size(1)==self.j+1:g[:,-1,int(self.sign==1)]=10
        return g
data={};counts=[];times=[];delay=[];first=[];cue=[]
for seed in P["seeds"]:
    models=nets(seed);nets0=load_nets(seed);val=load("validation");margin=prep["settings"]["residual"]["guard"]
    tr=policy(clean(val),models,"residual",nets0,margin)
    common=Counter((int(j),int(d)) for j,d in zip(tr["first"],tr["delta"]) if j>=0).most_common(1)[0]
    tag="residual_"+str(seed);base="dual_"+str(seed)
    v=arch[tag+"_cost"];u=arch[base+"_cost"];d=v-u;both=(u<300)&(v<300);changed=arch[tag+"_first"]>=0
    ints=arch[tag+"_first"];signs=arch[tag+"_delta"]
    delay.append(np.column_stack((u,v)));first.extend(ints[changed].tolist())
    at=arch[tag+"_path"][np.arange(len(u)),ints];cue.extend((16*at[changed]<a["at"][changed]).tolist())
    actions=Counter((int(j),int(s)) for j,s in zip(ints,signs)).most_common(4)
    checks={}
    for k,move in [("first_early",(0,-1)),("first_late",(0,1)),("modal_from_validation",common[0])]:
        r=policy(clean(a),models,"residual",[Offset(*move)],1);stats,d0,_=assess(a,r)
        checks[k]=dict(move=move,cost=stats["all"]["cost"],missed=stats["all"]["miss"],rate=float((r["first"]>=0).mean()))
    x=torch.zeros(1,12,26);m=nets0[0]
    with torch.inference_mode():
        for step in range(320):
            t0=time.perf_counter_ns();m(x);t1=time.perf_counter_ns()
            if step>=20:times.append((t1-t0)/1e6)
    counts.append(dict(seed=seed,modal_from_validation=common,actions=actions,checks=checks,jointHit=int(both.sum()),jointP50=float(np.median(d[both])),jointMean=float(np.mean(d[both]))))
arr=np.concatenate(delay);u,v=arr.T;both=(u<300)&(v<300);d=v-u
out=dict(note="Exploratory. Control: force one tick earlier/later at step zero, or most common step/direction from validation. Same frozen dual continuation. No retraining.",raw=counts,
  bothHitMeanCount=float(both.sum()/3),bothHitMedianDiff=float(np.median(d[both])),bothHitMeanDiff=float(d[both].mean()),
  bothFaster=float(np.sum(d[both]<0)/3),bothSlower=float(np.sum(d[both]>0)/3),bothSame=float(np.sum(d[both]==0)/3),
  missPenaltySensitivity={str(p):float((np.where(v==300,p,v)-np.where(u==300,p,u)).mean()) for p in [100,150,200,300,500]},
  firstIntervention=float(np.mean(np.array(first)==0)),beforeOnset=float(np.mean(cue)),cpuResidualOnly=pct(times),
  simple={k:dict(cost=float(np.mean([x["checks"][k]["cost"] for x in counts])),miss=float(np.mean([x["checks"][k]["missed"] for x in counts]))) for k in counts[0]["checks"]})
dump("diagnostics.json",out);print(json.dumps(out))
