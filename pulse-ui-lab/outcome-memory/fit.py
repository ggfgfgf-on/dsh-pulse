"""Fit a small conditional state table. No identity strings or future samples in features."""
from pathlib import Path
import hashlib,json,sys
import numpy as np

root=Path(__file__).resolve().parent
def read(n):return json.loads((root/(n+".json")).read_bytes())
def sha(n):return hashlib.sha256((root/n).read_bytes()).hexdigest()
plan=read("plan")

def category(y,t):
    if t<y["when"]:return 0
    if not y["success"]:return 3
    return 1 if y["arrival"] is not None and y["arrival"]<=plan["auditMs"] else 2

def rows(name):
    assert name in ("train","calibrate")
    inputs=read(name+"-inputs")["groups"];facts=read(name+"-labels")["records"]
    assert len(inputs)==len(facts)==plan["groups"][name]
    for group,labels in zip(inputs,facts,strict=True):
        for history,label in zip(group,labels,strict=True):
            matched=False
            for tick,o in enumerate(history):
                if o["receipt"]:break
                symbol=plan["symbols"].index(o["symbol"])
                yield tick,symbol,int(matched),category(label,o["at"])
                matched=matched or symbol==3

def fit():
    a,b=plan["smooth"];n=np.zeros((4,4,2,4))
    for item in rows("train"):n[item]+=1
    # Sparse cells shrink toward the current observation, then the clock-only prior.
    norm=lambda x:x/x.sum(axis=-1,keepdims=True)
    prior=norm(1+n.sum(axis=(1,2)))
    current=norm(n.sum(axis=2)+a*prior[:,None,:])
    past=norm(n+b*current[:,:,None,:])
    cal=list(rows("calibrate"))
    def objective(t):
        p=norm(past**(1/t))
        return float(-np.mean([np.log(p[item]) for item in cal]))
    losses=[(round(objective(t),9),abs(t-1),t) for t in plan["temperatures"]]
    temperature=min(losses)[-1]
    model=dict(domain=plan["domain"],order=plan["classes"],symbol=plan["symbols"],temperature=temperature,
               grid=norm(past**(1/temperature)).round(7).reshape(-1,4).tolist())
    info=dict(trainN=int(n.sum()),calibrateN=len(cal),classCounts=n.sum(axis=(0,1,2)).astype(int).tolist(),
              loss=[dict(t=t,nll=s) for s,_,t in losses],clock=prior.tolist(),current=current.tolist(),raw=past.tolist())
    return model,info

def store(name,value,verify):
    if verify:assert read(name)==value,name
    else:
        with (root/(name+".json")).open("x") as f:json.dump(value,f,indent=2,allow_nan=False)

def seal(verify):
    files=["plan.json","PROTOCOL.zh.md","capture.mjs","ReceiptPanel.cs","fixture.py","decode.py","fit.py",
        "model.json","development.json","belief.mjs","binding.mjs","run.mjs","score.py","../authoring/host.mjs",
        "../../pulse-motor-memory/ledger.py","../../pulse-motor-memory/combo.py","../../pulse-motor-memory/sim_form.py",
        "../../dsh-pulse/native/Window.cs","../../dsh-pulse/authoring/sense/native.js",
        "../../dsh-pulse/authoring/review.js","../../dsh-pulse/authoring/library.js",
        "../../dsh-pulse/authoring/streams.js","../../dsh-pulse/authoring/worker.js"]
    for role in ("train","calibrate"):
        files.extend(role+"-"+n for n in ("visible.json","views.json.gz","labels.json","inputs.json"))
    store("seal",dict(files={f:sha(f) for f in files}),verify)

if __name__=="__main__":
    mode=sys.argv[1];assert mode in ("fit","seal","verify")
    if mode!="verify":
        assert not any((root/k).exists() for k in ("seal.json","first-visible.json","second-visible.json"))
    model,report=fit();store("model",model,mode!="fit");store("development",report,mode!="fit")
    if mode!="fit":seal(mode=="verify")
    print(report["trainN"],report["calibrateN"],report["classCounts"],model["temperature"],report["loss"])
