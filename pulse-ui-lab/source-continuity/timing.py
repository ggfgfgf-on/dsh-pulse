from pathlib import Path
import sys,collections,json,statistics,math
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from project import load,save,readtrial,stats
def measure(group):
    source=[readtrial(t) for t in load(group+"-capture")["pairs"]];rows=[]
    for r in source:
        initial=next((v["at"] for v in r["reference"]["marks"] if any(not t["original"] for t in v["actors"])),None)
        end=r["last"]["at"]-r["origin"]
        toStop=round(end-initial,4) if initial is not None and r["last"]["reason"]=="replaced" else None
        rows.append(dict(mode=r["mode"],seed=r["seed"],width=r["reference"]["width"],frames=len(r["frames"]),end=round(end,3),
             stop=toStop,detach=round(r["last"]["at"]-r["switchAt"],4) if r["switchAt"] else None,initial=initial,
             sent=[round(v["sent"]-v["acquired"],4) for v in r["out"]],paint=[round(v["at"]-v["acquired"],4) for v in r["rendered"]]))
    assert all(0<=v<120 for r in rows for v in r["sent"])
    return dict(rows=rows,post=stats([v for r in rows for v in r["sent"]]),paint=stats([v for r in rows for v in r["paint"]]),
      stop=stats([r["stop"] for r in rows if r["stop"] is not None]),detach=stats([r["detach"] for r in rows if r["detach"] is not None]),
      checks=sum(len(r["readings"]) for r in source),accepted=sum(v["status"]=="accepted" for r in source for v in r["receipts"]),frames=sum(r["frames"] for r in rows))
if __name__=="__main__":
    results={g:measure(g) for g in ("pilot","formal","visual")};save("timing",results);print({k:v for k,v in results["formal"].items() if k!="rows"})
