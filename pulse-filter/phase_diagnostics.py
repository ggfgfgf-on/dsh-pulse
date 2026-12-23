"""Post-lock, fixed-cadence phase, probability, recovery and gain diagnostics."""
from controller import *
from pathlib import Path
from scipy.special import erfc
from scipy.stats import rankdata
import json,numpy as np,torch
PLOCK=json.loads(Path("lock.json").read_text());BEST=PLOCK["best"];PROBE=np.arange(0,64,4);TAU=.125

def load_fixed_model(name,seed):
    item=next(x for x in PLOCK["choices"][name] if x["seed"]==seed);m=FilterNet(name).eval();m.load_state_dict(torch.load(item["path"],map_location="cpu",weights_only=True));return m,item

def phase_error(cases,result,probe):
    rows=np.arange(len(cases["phase"]));actual=cases["phase"][rows[:,None],probe]
    error=np.abs(np.remainder(result["phase"]-actual+.5,1)-.5)
    available=cases["available"][rows[:,None],probe].astype(bool)
    return error,available

def kind_codes(cases,split):
    if split=="external":return np.asarray([{"clear":0,"stripe":1,"blackout":2,"dropout":3}[str(x)] for x in cases["mechanism"]])
    return np.asarray(cases["mechanism"],dtype=int)

def risk_calibration(cases,result,probe,split,error):
    variance=np.asarray(result["var"],dtype=np.float64).clip(1e-8,.25)
    probability=np.clip(erfc(TAU/np.sqrt(2*variance)),1e-6,1-1e-6)
    mask=cases["mask"][:,probe].astype(bool);mechanism=kind_codes(cases,split)
    selectors={"all":np.ones_like(error,bool),"visible-period":~mask,"stripe-only":(mechanism[:,None]==1)&mask,"blackout":(mechanism[:,None]==2)&mask,"dropout":(mechanism[:,None]==3)&mask}
    output={}
    for label,selected in selectors.items():
        p=probability[selected];truth=error[selected]>TAU
        if len(p)==0:output[label]=dict(n=0);continue
        positives=int(truth.sum());negatives=len(truth)-positives
        auc=None
        if positives and negatives:
            ranks=rankdata(p,method="average");auc=float((ranks[truth].sum()-positives*(positives+1)/2)/(positives*negatives))
        output[label]=dict(n=int(len(p)),predicted=float(p.mean()),actual=float(truth.mean()),brier=float(np.mean((p-truth.astype(float))**2)),auc=auc)
    return output

def continuous_recovery(after,error,available,probe,onset,duration,rowIndices):
    first=[];stable=[];firstWithin=0;stableWithin=0
    for row in rowIndices:
        elapsed=probe*16-(onset[row]+float(duration))*16
        points=np.flatnonzero(after[row]&available[row]&(elapsed>=0))
        hits=[j for j in points if error[row,j]<=TAU]
        if hits:
            j=hits[0];first.append(float(elapsed[j]))
            if elapsed[j]<=192:firstWithin+=1
        for j in points:
            if elapsed[j]>192 or j+2>=len(probe):continue
            if all(after[row,k] and available[row,k] and error[row,k]<=TAU for k in [j,j+1,j+2]):
                stable.append(float(elapsed[j]));stableWithin+=1;break
    total=len(rowIndices)
    return dict(denominator=int(total),firstSuccesses=len(first),firstWithin192=float(firstWithin/max(total,1)),firstMedianMs=float(np.median(first)) if first else None,stable3Successes=len(stable),stable3Within192=float(stableWithin/max(total,1)),stable3MedianMs=float(np.median(stable)) if stable else None,stabilityDefinition="three consecutive available fixed probes within 1/8 cycle; each probe separated by 64 ms")

def compute(split):
    records=[];calibration=[]
    for seed in P["seeds"]:
        data=base_feature(seed,split)
        if split=="test":cases=make_cases(data,split)
        else:
            tick=np.arange(64)[None,:];durationRaw=data["duration"][:,None];onsetRaw=data["onset"][:,None]
            cases={k:data[k] for k in ["z","contrast","available","age","phase","omega","group","mode","style","mechanism","duration","onset"]}
            cases["mask"]=(tick*16>=onsetRaw)&(tick*16<onsetRaw+durationRaw)
        prior=load_prior(seed,"cpu");mechanism=kind_codes(cases,split)
        duration=cases["duration"]/(16. if split=="external" else 1.);onset=cases["onset"]/(16. if split=="external" else 1.)
        mask=cases["mask"][:,PROBE].astype(bool);available=cases["available"][:,PROBE].astype(bool)
        for name in ["prior08","visual-holdover","freeze","gru","neural-kalman","neural-kalman-gdn"]:
            model=None
            if name in P["models"]:model,_=load_fixed_model(name,seed)
            result=run_controller(cases,name,model=model,prior=prior,riskGap=1.,probe=PROBE)
            error,availableAtProbe=phase_error(cases,result,PROBE)
            if name.startswith("neural-kalman"):calibration.append(dict(split=split,seed=seed,method=name,nObservations=int(error.size),conditions=risk_calibration(cases,result,PROBE,split,error)))
            for condition,kind in [("blackout",2),("dropout",3)]:
                for length in [5,10,20,31]:
                    pick=(mechanism[:,None]==kind)&(duration[:,None]==length)&mask;values=error[pick]
                    if len(values):records.append(dict(split=split,seed=seed,method=name,phase="during",condition=condition,durationMs=length*16,n=int(len(values)),mean=float(values.mean()),p90=float(np.percentile(values,90)),large=float((values>TAU).mean()),unavailablePoints=int((~availableAtProbe[pick]).sum())))
                    after=(mechanism[:,None]==kind)&(duration[:,None]==length)&(PROBE[None,:]>=onset[:,None]+duration[:,None])
                    selectedRows=np.flatnonzero((mechanism==kind)&(duration==length));total=len(selectedRows)
                    rec=continuous_recovery(after,error,availableAtProbe,PROBE,onset,length,selectedRows)
                    records.append(dict(split=split,seed=seed,method=name,phase="recover",condition=condition,durationMs=length*16,n=total,**rec))
            if name.startswith("neural-kalman") and result["gain"] is not None:
                gain=np.asarray(result["gain"]);lowInfo=(~availableAtProbe)|(cases["contrast"][:,PROBE]<.03)
                records.append(dict(split=split,seed=seed,method=name,phase="filter",condition="all-low-information-probe-inputs",durationMs=0,n=int(lowInfo.sum()),maskedGainMax=float(np.abs(gain[lowInfo]).max()) if lowInfo.any() else None,visibleGainMean=float(np.abs(gain[availableAtProbe]).mean())))
    return records,calibration

def collapse(records):
    keys=sorted(set((r["split"],r["method"],r["phase"],r.get("condition"),r.get("durationMs")) for r in records));out=[]
    numeric=["mean","p90","large","unavailablePoints","firstSuccesses","firstWithin192","firstMedianMs","stable3Successes","stable3Within192","stable3MedianMs","maskedGainMax","visibleGainMean"]
    for split,method,phase,condition,duration in keys:
        group=[r for r in records if (r["split"],r["method"],r["phase"],r.get("condition"),r.get("durationMs"))==(split,method,phase,condition,duration)]
        row=dict(split=split,method=method,phase=phase,condition=condition,durationMs=duration,n=sum(r["n"] for r in group),seedCount=len(group))
        for key in numeric:
            values=[r[key] for r in group if key in r and r[key] is not None]
            if values:row[key]=float(np.mean(values))
        if phase=="recover":
            row["denominator"]=sum(r["denominator"] for r in group)
            row["firstSuccesses"]=sum(r["firstSuccesses"] for r in group)
            row["firstWithin192"]=float(sum(r["firstWithin192"]*r["denominator"] for r in group)/max(row["denominator"],1))
            row["stable3Successes"]=sum(r["stable3Successes"] for r in group)
            row["stable3Within192"]=float(sum(r["stable3Within192"]*r["denominator"] for r in group)/max(row["denominator"],1))
            row["stabilityDefinition"]=group[0]["stabilityDefinition"]
        out.append(row)
    return out

if __name__=="__main__":
    recordsTest,riskTest=compute("test");recordsExternal,riskExternal=compute("external")
    result=dict(note="Post-lock fixed 64 ms probes; all states including acquisition dropout are scored against hidden truth. Labels are never exposed to the controller.",
        test=collapse(recordsTest),external=collapse(recordsExternal),riskCalibration=riskTest+riskExternal)
    output=Path("output/phase-diagnostics.json");output.write_text(json.dumps(result,indent=2,allow_nan=False),encoding="utf-8")
    for row in result["external"]:
        if row["method"] in [BEST,"prior08"] and row["phase"] in ["during","recover"]:print(row,flush=True)