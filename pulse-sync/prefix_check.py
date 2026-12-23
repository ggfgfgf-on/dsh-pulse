import json, gzip, re, numpy as np
from syncdata import *
stats={};allrows=[]
for split in ("train","validation","test"):
    v=[]
    for g in streams(split):
        for r in g["rows"]:
            raw="".join(z[1] for z in r["chunks"]);prefix=re.match(r"^(press|scroll|focus|refresh) ([0-9])",raw)
            assert prefix
            a=prefix.group(1)==r["verb"];b=int(prefix.group(2))==r["digit"]
            v.append([int(a),int(b),int(a and b),r["request"]-r["vad"],r["action"]-r["vad"],r["B"]-r["vad"],r["B"]-r["action"],r["B"]-r["done"],r["B"]<r["action"]])
    allrows.extend(v);stats[split]=[len(v),np.array(v)[:,:3].sum(0).astype(int).tolist()]
x=np.array(allrows);stats.update(rows=len(x),correct=x[:,:3].sum(0).astype(int).tolist(),VADtoRequest=pct(x[:,3]),VADtoPrefix=pct(x[:,4]),beforePrefix=int(x[:,8].sum()),screenBeforeEnd=int((x[:,7]<0).sum()))
print(json.dumps(stats));dump("prefix-audit.json",stats)
