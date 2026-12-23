"""Audit first-hit scoring directly on the native recording, as well as causal prefixes."""
from score import *
def main():
    lock=check_lock();name=lock["best"];res=read("output/external.json");tape=np.load("output/external.npz");assert sha("output/external.npz")==res["archiveSha"]
    from PIL import Image
    oracle=[];nframes=0;divergence=0;hidden=0;groups=0;missed=0
    with gzip.open("external.gz","rb") as gz:
        def take(fmt):return struct.unpack("<"+fmt,gz.read(struct.calcsize("<"+fmt)))
        for g in range(take("i")[0]):
            gid,mode,layout,start,_,_,_,_,width,y,x=take("11i");assert g==gid;groups+=1
            times=[];raw=[];events=[]
            while True:
                k=take("B")[0]
                if k==0:break
                if k==1:events.append([take("d")[0],1040])
                elif k==2:events[-1][1]=take("d")[0]
                else:
                    assert k==3;times.append(take("4d"));img=Image.frombytes("RGBA",(96,64),gz.read(96*64*4),"raw","BGRA")
                    raw.append(np.asarray(img)[:,:,:3]);nframes+=1
            for lane,dur in enumerate([0,80,160,320]):
                cells=[];col=lane%2*48;row=lane//2*32;groupOn=[]
                for j,(a,b,ph,period) in enumerate(times):
                    frame=raw[j][row:row+32,col:col+48];native=raw[j][:32,:48]
                    # Only the stripe changes during the paired intervention.
                    assert np.array_equal(frame[14:23],native[14:23])
                    if start<=a<start+dur:
                        hidden+=1;divergence+=int(not np.array_equal(frame,native))
                    else:assert np.array_equal(frame,native)
                    # Use five actual RGB points, independent of the single-pixel loader and of the policy.
                    colors=frame[np.array([19,18,20,19,19]),np.array([24,24,24,22,26])].astype(int)
                    seen=np.all(colors==[60,179,113],1);assert seen.all() or not seen.any();groupOn.append(seen.all())
                for tick in range(64):
                    cur=next((ix for ix in range(len(times)-1,-1,-1) if times[ix][1]<=tick*16),None)
                    cells.append(None if cur is None or not groupOn[cur] else times[cur][0])
                oracle.append(([ev for ev in events if ev[0]<=1008],cells))
        assert not gz.read(1)
    assert nframes==res["rawFrames"] and groups==32 and hidden>0
    q=0;prefix=0;maxerr=0;scored=0
    for policy,row in res["summary"].items():
        for j,ref in enumerate(row["seedCosts"]):
            key=f"{policy}_{j}";path=tape[key+"_path"].astype(int);score=[];q+=len(path)
            assert path.shape==(128,13) and np.all((np.diff(path)>=2)&(np.diff(path)<=8)) and (path[:,0]==0).all() and (path[:,-1]==63).all()
            for t,(signals,cells) in zip(path,oracle):
                for a,b in signals:score.append(next((k*16-a for k in t if cells[k] is not None and cells[k]>=a and k*16<b),300.))
            scored+=len(score);assert abs(np.mean(score)-ref)<1e-6 and np.allclose(score,tape[key+"_cost"]) and np.array_equal(np.array(score)==300,tape[key+"_miss"])
    assert q==res["paths"]
    for j,seed in enumerate(P["seeds"]):
        d=load("external",seed);net=load_net(lock["choices"][name][j]["path"],name);obs=observations(d)
        r=run_policy(obs,name,net);assert np.array_equal(r["path"],tape[f"{name}_{j}_path"])
        for step in range(12):
            keep=np.arange(64)[None,:]<=r["path"][:,step,None]
            alt={k:np.where(keep[...,None] if v.ndim==3 else keep,v,0.) for k,v in obs.items()}
            out=run_policy(alt,name,net);prefix+=len(keep)
            assert np.array_equal(out["path"][:,:step+2],r["path"][:,:step+2])
            maxerr=max(maxerr,float(np.abs(out["risk"][:,:step+1]-r["risk"][:,:step+1]).max()))
    assert maxerr<1e-5
    simulated=read("output/test.json");assert sha("output/test.npz")==simulated["archiveSha"]
    with np.load("output/test.npz") as saved:
        tested=0;testevents=0
        for policy,rec in simulated["summary"].items():
            for j,expected in enumerate(rec["seedCosts"]):
                k=f"{policy}_{j}";path=saved[k+"_path"].astype(int);idx=saved["lane"];ok=saved["visible"];starts=saved["start"]
                assert ((np.diff(path)>=2)&(np.diff(path)<=8)).all() and (path[:,0]==0).all() and (path[:,-1]==63).all()
                full=np.where(ok,ms[None,:]-starts[:,None],300.);delay=np.take_along_axis(full,path[idx],1).min(1)
                assert np.allclose(delay,saved[k+"_cost"]) and abs(delay.mean()-expected)<1e-6
                tested+=len(path);testevents+=len(delay)
    assert tested==simulated["paths"]
    result=dict(rawFrames=nframes,groups=groups,maskedFrames=hidden,changedFrames=divergence,windowsPaths=q,windowsScores=scored,
        testPaths=tested,testScores=testevents,prefixes=prefix,maximumRiskError=maxerr)
    dump("output/audit.json",result);print(result)
if __name__=="__main__":main()
