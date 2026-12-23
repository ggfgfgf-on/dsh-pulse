"""Use only the previous training group; omit pending outcomes and visible receipts."""
from pathlib import Path
import sys,json,hashlib
root=Path(__file__).resolve().parent
old=root.parent/"outcome-memory"
load=lambda path:json.loads(path.read_bytes())
plan=load(root/"plan.json")
digest=lambda f:hashlib.sha256((root/f).read_bytes()).hexdigest()

def prior():
    for name in ("train-inputs.json","train-labels.json"):
        assert digest("../outcome-memory/"+name)==load(old/"seal.json")["files"][name]
    inp=load(old/"train-inputs.json")["groups"];audit=load(old/"train-labels.json")["records"]
    states=load(old/"plan.json")["symbols"];counts=[[0,0] for _ in range(8)]
    for group,labels in zip(inp,audit,strict=True):
        for rows,result in zip(group,labels,strict=True):
            if any(r["receipt"] for r in rows) or result["ledger"]=="uncertain":continue
            assert result["attempts"]==1 and result["receipts"]==1
            key=states.index(rows[-1]["symbol"])*2+int(any(r["symbol"]=="after" for r in rows[:-1]))
            counts[key][int(result["ledger"]=="verified")]+=1
    result=dict(schema=plan["schema"],symbols=states,counts=counts,
                rates=[round((a+1)/(a+b+2),8) for b,a in counts])
    return result

def write(name,result,verify):
    path=root/(name+".json")
    if verify:assert load(path)==result
    else:
        with path.open("x") as f:json.dump(result,f,indent=2)

if __name__=="__main__":
    mode=sys.argv[1];assert mode in ("prior","seal","verify")
    if mode!="verify":
        assert not any((root/f).exists() for f in ("seal.json","first-inputs.json.gz","second-inputs.json.gz"))
    p=prior();write("prior",p,mode!="prior");print(p)
    if mode!="prior":
        files=["prepare.py","plan.json","PROTOCOL.zh.md","prior.json","fixture.py","experience.mjs","run.mjs","score.py",
               "../outcome-memory/plan.json","../outcome-memory/train-inputs.json","../outcome-memory/train-labels.json",
               "../outcome-memory/seal.json","../authoring/host.mjs","../../pulse-motor-memory/sim_form.py",
               "../../pulse-motor-memory/combo.py","../../dsh-pulse/authoring/worker.js","../../dsh-pulse/authoring/library.js",
               "../../dsh-pulse/authoring/isolate.js","../../dsh-pulse/authoring/tool.js"]
        write("seal",dict(files={f:digest(f) for f in files}),mode=="verify")
