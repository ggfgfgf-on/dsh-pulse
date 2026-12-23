import json
from pathlib import Path
P=json.loads(Path("plan.json").read_text())
best={};allrows=[]
for name in P["experiments"]:
    rows=[]
    for seed in P["seeds"]:
        m=json.loads((Path("runs")/(name+"-"+str(seed))/"history.json").read_text())["meta"]
        rows.append({"name":name,"seed":seed,"score":m["score"],"epoch":m["best"],"checkpoint":str(Path("runs")/(name+"-"+str(seed))/"best.pt")})
    allrows.extend(rows);best[name]=min(rows,key=lambda x:(x["score"],x["epoch"],x["seed"]))
Path("selection-lock.json").write_text(json.dumps({"plan":P,"best":best,"testRead":False},indent=2))
print(json.dumps({k:[v["seed"],v["epoch"],round(v["score"],3)] for k,v in best.items()},indent=2))
