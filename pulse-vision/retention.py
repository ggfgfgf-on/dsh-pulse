"""A post-primary test using a new render. No metadata-based selection, no retraining."""
from policy import *
def template_valid(x):
    # Match dark background + known blue signature in the top band; never use labels.
    top=x[:,:8].astype(float);bg=np.array([25,32,43]);ink=np.array([70,130,180])
    dark=np.max(np.abs(top-bg),axis=3)<14
    blue=np.max(np.abs(top-ink),axis=3)<24
    same_bg=np.all(np.abs(top[:,0].mean(axis=1)-bg)<15,axis=1)
    outside=np.abs(x[:,9:11].astype(float)-bg).mean(axis=(1,2,3))
    label=(dark|blue).mean((1,2))>.65
    strong=(blue[:,2:6,:].mean((1,2))>.06)&(blue[:,2:6,:4].mean((1,2))>.18)
    return same_bg & (outside<10) & label, strong

@torch.inference_mode()
def combine(sensor,model):
    n=len(sensor["age"]);idx=np.arange(n);t=np.zeros(n,int);last=t;history=[];times=[]
    ph=np.zeros(n);hz=np.full(n,1/180);stamp=np.zeros(n);have=np.zeros(n,bool);ageHit=np.full(n,-100);path=[t];modes=[]
    for j in range(12):
        frame=sensor["rgb"][idx,t];age=sensor["age"][idx,t];z=model.encode(torch.from_numpy(frame[:,None]));history.append(z)
        times.append(torch.from_numpy(clock_inputs(age,t,last if j else t-5)[:,None]))
        pred=model.heads(torch.cat(history,1),torch.cat(times,1))[0][:,-1].numpy()
        valid,strong=template_valid(frame);ageHit[~valid]=-100;ageHit[valid&strong]=j;trust=valid&(j-ageHit<=3)&(age>=0)
        classic=((frame[:,:8].mean((1,2,3))-100/3)/(94*24/36*248/256)).clip(0,1)
        pc=np.where(trust,classic,pred);modes.append(trust)
        ph,hz,stamp,have=lag_track(pc,age>=0,age,t,ph,hz,stamp,have)
        rem=(63-t)/(12-j);due=(1-ph)/hz-age.clip(min=0);gap=snap(rem if j==0 else target_gap(rem,due),t,j)
        last=t;t=last+gap;path.append(t)
    return np.stack(path,1),np.stack(modes,1)

def external_same_format():
    assert Path("locked.json").is_file();rows=[];total=0
    with gzip.open("second.gz","rb") as f:
        def get(fmt):return struct.unpack("<"+fmt,f.read(struct.calcsize("<"+fmt)))
        n=get("i")[0];assert n==P["external"]["groups"]
        for group in range(n):
            gid,mode,a,b,change,width,bw,yy,xx=get("9i");assert gid==group
            events=[];frames=[];times=[]
            while True:
                kind=get("B")[0]
                if kind==0:break
                if kind==1:events.append([get("d")[0],1040.])
                elif kind==2:events[-1][1]=get("d")[0]
                else:
                    assert kind==3;times.append(get("dd"));frames.append(np.frombuffer(f.read(96*64*4),np.uint8).reshape(64,96,4)[:,:,:3][:,:,::-1])
            frames=np.stack(frames);times=np.array(times);total+=len(frames);assert np.all(np.diff(times[:,1])>0)
            ix=np.searchsorted(times[:,1],ms,side="right")-1;ok=ix>=0;age=(ms-times[ix,0]).astype(np.float32);age[~ok]=-1
            assert (times[ix[ok],1]<=ms[ok]).all()
            for j,view in enumerate(P["views"]):
                y=j//2*32;x=j%2*48;image=frames[ix,y:y+32,x:x+48].copy();image[~ok]=31
                indicator=image[:,19,24].astype(int);lit=(indicator[:,1]>135)&(indicator[:,1]-indicator[:,0]>48)
                signals=[(s,e,ok&lit&(times[ix,0]>=s)&(ms<e)) for s,e in events if s<=1008]
                rows.append(dict(rgb=image,age=age.copy(),group=group,mode=mode,view=view,events=signals,change=change))
        assert f.read(1)==b""
    return rows,total

def main():
    torch.set_num_threads(2);lock=read("locked.json");plan=read("retention-plan.json");seal=read("retention-lock.json")
    for f,h in {**lock["hashes"],**seal}.items():assert sha(f)==h,f
    assert lock["best"]==plan["network"] and lock["seedChoices"][lock["best"]]==plan["sourceLock"]
    rows,frames=external_same_format();obs=sensor_data(rows);y=truth(rows);g=np.array([a["group"] for a in rows])[y[0]];view=np.array([z["view"] for z in rows]);v=view[y[0]]
    assert len(rows)==4*plan["groups"];assert np.all(np.bincount(g)%4==0)
    modes={k:v==k for k in P["views"]};modes.update(all=g>=0,shift=v!="original")
    delays={};misses={};paths={};checks=0;use=[]
    for k in ["uniform","pll","learned","hybrid"]:
        dd=[];mf=[]
        for i,rec in enumerate(plan["sourceLock"]):
            model=Vision(plan["network"]);model.load_state_dict(torch.load(rec["file"],map_location="cpu",weights_only=True));model.eval()
            if k=="hybrid":
                p,chosen=combine(obs,model);use.append(chosen)
                alt={key:val.copy() for key,val in obs.items()}
                for z in alt.values():z[:,28:]=0
                p2,c2=combine(alt,model);mask=p[:,:-1]<28
                assert np.array_equal(p[:,1:][mask],p2[:,1:][mask]) and np.array_equal(chosen[mask],c2[mask])
                paths[f"switch{i}"]=chosen
            else:p=route(obs,model if k=="learned" else k)
            assert p.shape==(len(rows),13) and (p[:,0]==0).all() and (p[:,-1]==63).all() and (np.diff(p)>=2).all() and (np.diff(p)<=8).all()
            d,bad=measure(p,y);dd.append(d);mf.append(bad);paths[k+str(i)]=p.astype(np.int8);checks+=len(p)
            independent=[next((s*16-start for s in path if ok[s]),300.) for path,r in zip(p,rows) for start,end,ok in r["events"]]
            assert np.allclose(independent,d)
        delays[k]=np.stack(dd);misses[k]=np.stack(mf)
    report={k:{n:dict(cost=float(d[:,s].mean()),missPct=float(misses[k][:,s].mean()*100),events=int(s.sum())) for n,s in modes.items()} for k,d in delays.items()}
    rng=np.random.default_rng(44219);draw=rng.integers(0,plan["groups"],(plan["bootstrap"],plan["groups"]))
    def compare(ref,sel):
        mask=modes[sel];idx=g[mask];delta=(delays["hybrid"]-delays[ref])[:,mask].mean(0)
        q=np.bincount(idx,weights=delta)[draw].sum(1)/np.bincount(idx)[draw].sum(1)
        return dict(diff=float(delta.mean()),ci=np.percentile(q,[2.5,97.5]).tolist())
    pairs={ref:{k:compare(ref,k) for k in modes} for ref in ["pll","learned","uniform"]}
    passed=pairs["pll"]["original"]["ci"][1]<=5 and pairs["learned"]["shift"]["ci"][1]<=5
    frac={k:float(np.mean(np.stack(use)[:,view==k,1:])*100) for k in P["views"]}
    np.savez_compressed("output/second.npz",**paths)
    out=dict(name=lock["best"],frameCount=frames,events=len(g),checks=checks,report=report,pairs=pairs,templateUsePct=frac,passed=bool(passed),
        dataSha=sha("second.gz"),pathsSha=sha("output/second.npz"))
    dump("output/retention.json",out);print(json.dumps(dict(passed=out["passed"],use=frac,overall={k:v["all"] for k,v in report.items()},original=pairs["pll"]["original"],changed=pairs["learned"]["shift"])))
if __name__=="__main__":main()
