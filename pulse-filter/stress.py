"""Post-lock calibration and dense 16 ms blackout state-hold diagnostics."""
from controller import *
from pathlib import Path
from scipy.special import erfc
from scipy.stats import rankdata
import json,numpy as np,torch
LOCK=json.loads(Path("lock.json").read_text(encoding="utf-8"));BEST=LOCK["best"];BOUND=.125;DENSE=np.arange(64)
def selected(name,seed):
    row=next(x for x in LOCK["choices"][name] if x["seed"]==seed);model=FilterNet(name).eval()
    model.load_state_dict(torch.load(row["path"],map_location="cpu",weights_only=True));return model,row["threshold"]
def risk_prob(var):return np.clip(erfc(BOUND/np.sqrt(2*np.maximum(var,1e-8))),1e-6,1-1e-6)
def auc(prob,truth):
    truth=np.asarray(truth,bool);positive=int(truth.sum());negative=len(truth)-positive
    if not positive or not negative:return None
    ranks=rankdata(np.asarray(prob,float),method="average")
    return float((ranks[truth].sum()-positive*(positive+1)/2)/(positive*negative))
def risk_calibration():
    rows=[]
    for seed in P["seeds"]:
        data=base_feature(seed,"test");cases=make_cases(data,"test");model,_=selected(BEST,seed)
        result=run_controller(cases,BEST,model=model,riskGap=1.,probe=np.arange(0,64,4))
        row=np.arange(len(cases["phase"]));truthPhase=cases["phase"][row[:,None],np.arange(0,64,4)]
        error=np.abs(np.remainder(result["phase"]-truthPhase+.5,1)-.5);prob=risk_prob(result["var"])
        condition=cases["mechanism"];mask=cases["mask"][:,np.arange(0,64,4)]
        selectors={"all":np.ones_like(mask,bool),"visible-period":~mask,"stripe-only":(condition[:,None]==1)&mask,"blackout":(condition[:,None]==2)&mask,"dropout":(condition[:,None]==3)&mask}
        for name,keep in selectors.items():
            p=prob[keep];y=error[keep]>.125;positive=int(y.sum());negative=len(y)-positive
            rows.append(dict(seed=seed,condition=name,n=int(len(p)),predicted=float(p.mean()) if len(p) else None,actual=float(y.mean()) if len(y) else None,brier=float(np.mean((p-y.astype(float))**2)) if len(p) else None,auc=auc(p,y)))
    return rows
def dense_blackout():
    output=[];methods=["neural-kalman-gdn","prior08","visual-holdover","freeze","gru"]
    for seed in P["seeds"]:
        data=base_feature(seed,"test");original=make_cases(data,"test")
        clear=(original["mechanism"]==0)&(original["duration"]==0)
        base={k:v[clear].copy() for k,v in original.items() if isinstance(v,np.ndarray)}
        prior=load_prior(seed,"cpu");models={name:selected(name,seed)[0] for name in methods if name in P["models"]}
        for length in [3,6,13,31]:
            start=25;hard=(np.arange(64)>=start)&(np.arange(64)<start+length);cases={k:v.copy() for k,v in base.items()}
            groups=cases["group"];cases["z"][:,hard]=data["zblack"][groups][:,hard];cases["contrast"][:,hard]=0;cases["available"][:]=True
            for method in methods:
                result=run_controller(cases,method,model=models.get(method),prior=prior,riskGap=1.,probe=DENSE)
                idx=np.arange(len(cases["phase"]));truthPhase=cases["phase"][idx[:,None],DENSE]
                err=np.abs(np.remainder(result["phase"]-truthPhase+.5,1)-.5);hidden=hard[DENSE]
                values=err[:,hidden].ravel();entry=dict(seed=seed,method=method,blackoutMs=length*16,nEpisodes=len(cases["phase"]),probeIntervalMs=16,phaseMae=float(values.mean()),largeErrorPct=float((values>BOUND).mean()*100))
                if method.startswith("neural-kalman"):
                    prob=risk_prob(result["var"][:,hidden]).ravel();truth=values>BOUND
                    entry.update(predictedRiskPct=float(prob.mean()*100),brier=float(np.mean((prob-truth.astype(float))**2)),auc=auc(prob,truth))
                post=(DENSE>=start+length);first=[];stable=0
                for row in range(len(cases["phase"])):
                    candidates=np.flatnonzero(post&(err[row]<=BOUND))
                    if candidates.size:first.append(int((DENSE[candidates[0]]-(start+length))*16))
                    for at in np.flatnonzero(post):
                        if at>start+length+12 or at+2>=64:continue
                        if post[at:at+3].all() and np.all(err[row,at:at+3]<=BOUND):stable+=1;break
                entry.update(recoveredAnyWithin192Pct=float(np.mean(np.asarray(first)<=192)*100) if first else 0.,firstRecoveryMedianMs=float(np.median(first)) if first else None,stable3Within192Pct=float(stable/len(cases["phase"])*100),stabilityDefinition="3 successive 16ms observations all within 1/8 cycle")
                output.append(entry)
    return output
if __name__=="__main__":
    report=dict(selected=BEST,riskMeaning="P(|phase error| > 1/8 cycle) = Gaussian tail probability from phase variance.",riskCalibration=risk_calibration(),blackoutStress=dense_blackout(),groundTruthUse="Labels inspected only after causal estimates; test labels not supplied to models.")
    path=Path("output/stress.json");path.write_text(json.dumps(report,indent=2,allow_nan=False),encoding="utf-8")
    print(json.dumps(report,indent=1),flush=True)
