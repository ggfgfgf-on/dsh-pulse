from seal import *
mx=0;bad=[]
for name in P["models"]:
  for seed in P["seeds"]:
    curve=readjson(f"runs/{name}-{seed}/curve.json");d=base_feature(seed,"validation");c=make_cases(d,"validation");ev=event_table(c)
    for item in [x for x in curve["epochs"] if x.get("snapshot")]:
      m=FilterNet(name);m.load_state_dict(torch.load(item["snapshot"],map_location="cpu",weights_only=True));m.eval()
      for tau in [1,.5,.35,.2]:
        r=run_controller(c,name,m,None,tau);x,b=event_cost(r["path"],ev);q=next(v for v in item["thresholds"] if v["threshold"]==tau)
        dif=abs(float(x.mean())-q["cost"]);mx=max(mx,dif)
        if dif>.02:bad.append((name,seed,item["epoch"],tau,dif,float(x.mean()),q["cost"]))
print("max",mx,"bad",bad[:12],"count",len(bad))
