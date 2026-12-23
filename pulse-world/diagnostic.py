"""Independent fixed-grid probes. No evaluation labels are passed to forward()."""
from score import *
def stats(d,model,prior,seed):
    base=np.flatnonzero(d["duration"]==0);i=np.arange(len(base));times=fixed_grid();visible=d["age"][base][:,times]>=0
    sel=times[None,:]*16-d["age"][base][:,times];start=d["on"][base,None];raw=d["phase"][base][:,times]
    orig=d["cleanBase"];age=d["age"][base];cc=d["confClean"];hold=d["blankBase"];hidden=d["confBlank"]
    tmpl=np.full((1,1,32,48,3),31,np.uint8);dummy=encode(prior,tmpl)[0,0]
    table=[]
    for condition in ["stripe","blackout","dropout"]:
        for dur in [48,96,208,496]:
            # Start at the pre-specified dropout time, release after the stated horizon.
            blocked=(ms-age>=start)&(ms-age<start+dur);mask=blocked[:,times]&visible
            src=hold if condition=="stripe" else dummy;new=np.where(blocked[...,None],src,orig)
            a=dict(z=new,age=age.copy(),contrast=np.where(blocked,hidden if condition=="stripe" else 0.,cc))
            if condition=="dropout":a["age"][blocked]=-1
            measures={}
            for name in ["prior08","persist","holdover","selected"]:
                p=run_policy(a,name,net=model if name=="selected" else None,prior=prior,probe=times)
                error=circ(p["phase"],raw);cur=error[mask]
                measures[name]=dict(n=len(cur),phase=float(cur.mean()),large=float(np.mean(cur>.125)),risk=float(p["risk"][mask].mean()))
            table.append(dict(condition=condition,duration=dur,metrics=measures))
    return table
def diagnostic():
    cfg=check_lock();best=cfg["best"];runs=[];latency=[]
    for j,s in enumerate(P["seeds"]):
        net=load_net(cfg["choices"][best][j]["path"],best);prior=backbone(s,"cpu");d=load("test",s)
        runs.append(stats(d,net,prior,s));torch.set_num_threads(1)
        with torch.inference_mode():
            z=torch.from_numpy(d["z"][:1,:12]);clock=torch.tensor([.5,.3,1.,.2])[None,None].repeat(1,12,1)
            im=torch.full((1,1,32,48,3),31,dtype=torch.uint8)
            for turn in range(140):
                now=time.perf_counter_ns();cur=prior.encode(im);mid=time.perf_counter_ns();net(torch.cat([z[:,:11],cur],1),clock);end=time.perf_counter_ns()
                if turn>=20:latency.append([(mid-now)/1e6,(end-now)/1e6])
    combined=[]
    for group in zip(*runs):
        first=group[0];met={}
        for method,values in first["metrics"].items():
            met[method]={k:float(np.mean([r["metrics"][method][k] for r in group])) for k in values}
        combined.append(dict(condition=first["condition"],duration=first["duration"],metrics=met))
    out=dict(postHoc=False,scope="Additional synthetic stress test. Phase error only; no credit for detecting invisible signals.",tests=combined,
        singleThreadMs=np.percentile(latency,[50,95],axis=0).tolist());dump("output/stress.json",out)
    print("CPU",out["singleThreadMs"],"tests",len(combined))
if __name__=="__main__":diagnostic()
