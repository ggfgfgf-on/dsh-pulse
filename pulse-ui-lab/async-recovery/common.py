from pathlib import Path
import sys,json,sqlite3,hashlib,gzip,time,os,math,copy,collections
base=Path(__file__).resolve().parent;root=base.parents[1];previous=base.parent/"application-proof"
sys.path.insert(0,str(previous))
from office_io import synthetic,generate,parse,office,identity,digest,apps,extensions,headers,other
def load(n):return json.loads((base/(n+".json")).read_bytes())
def save(n,d):
    target=base/(n+".json")
    if target.exists():assert load(n)==d,n
    else:
        with target.open("x",encoding="utf8") as f:json.dump(d,f,indent=1,ensure_ascii=False,allow_nan=False)
def seal(paths):return {n:digest((base/n).read_bytes()) for n in paths}
def loadraw(group):
    m=load(group+"-capture");raw=(base/(group+"-records.json.gz")).read_bytes();assert digest(raw)==m["sha"]
    rows=json.loads(gzip.decompress(raw));assert len(rows)==m["count"];return rows
def quant(a):
    if not a:return [None]*3
    from statistics import median
    return [round(float(v),4) for v in (median(a),sorted(a)[math.ceil(len(a)*.95)-1],max(a))]
cfg=load("plan")
labels=["excel","word","excel"];columns=["Note","Label","Label"]
def target(seed,step,epoch):return f"OK-{seed}-{epoch}-{step}"
def source(seed,case):
    data,key=synthetic(seed,"aliases" if seed%2 else "normal")
    if case in ("branch","failBranch"):
        table=data["word"];h=other if seed%2 else headers;row=next(v for v in table[1:] if v[table[0].index(h[0])]==key)
        row[table[0].index(h[4])]=target(seed,2,1)
    return data,key
def canonical(grid):
    names={str(k):v for order in (headers,other) for k,v in zip(order,headers)}
    cols=[names.get(k) for k in grid[0]]
    if set(cols)!=set(headers) or len(cols)!=6 or len(grid)!=6 or any(len(r)!=6 for r in grid):raise ValueError("layout")
    data=[dict(zip(cols,row)) for row in grid[1:]]
    if len({r["Key"] for r in data})!=len(data):raise ValueError("duplicate")
    return cols,data
def address(grid,key,field):
    cols,rows=canonical(grid);keys=[row["Key"] for row in rows]
    if key not in keys:raise ValueError("missing")
    return keys.index(key)+1,cols.index(field),cols.index("Receipt"),rows[keys.index(key)]["Instance"]
def destination(tables,key,step):
    app=labels[step-1];r,c,p,instance=address(tables[app],key,columns[step-1]);return app,r,c,p,instance
def proof_fields(q):return {k:q[k] for k in ("token","scope","operation","step","epoch","attempt","source")}
def token_for(q):return "P43-"+q["token"]
