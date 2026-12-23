"""Exploratory, opt-in fallback using only current/past observations of the top row."""
from clock import *
from appearance import alter

@torch.inference_mode()
def guarded(sensors,net,margin,guard=True):
    n=len(sensors["age"]);idx=np.arange(n);t=np.zeros(n,int);prev=t;paths=[t];history=initialize(n)
    network=np.zeros((n,L,32),np.float32);lastVerified=np.full(n,-20);used=[]
    for j in range(L):
        x,_,due,_=advance(sensors,idx,t,j,prev,history);network[:,j]=x
        # Require evidence that the bar really spans into column 4. Trust expires.
        top=x[:,:4];lo=100/765;valid=(sensors["age"][idx,t]>=0)
        shape=valid & (top.min(1)>=lo-.025) & (top.max(1)<.43) & (np.diff(top,axis=1).max(1)<=.028)
        lastVerified[~shape]=-20
        lastVerified[shape & (top[:,3]>lo+.035)]=j
        reliable=shape & (j-lastVerified<=5)
        remain=(63-t)/(L-j);ok=legal(t,j);uniform=disc(remain,ok)
        pll=disc(nextgap(due,remain,margin),ok) if j else uniform
        desired=forecast_gap(net,network[:,:j+1],remain,"cpu")[0]
        pred=disc(desired,ok) if j else uniform
        use=reliable if guard else np.ones(n,bool)
        gap=np.where(use,pll+np.clip(pred-pll,-1,1),uniform)
        assert ok[idx,gap-2].all();used.append(use);prev=t;t=t+gap;paths.append(t)
    return np.stack(paths,1),np.stack(used,1)
def main():
    torch.set_num_threads(1);lock=read("locked.json");original=np.load("paths.npz");x,ev,_=load("test");target=flatten(ev)
    for f,h in lock["hashes"].items():assert sha(f)==h,f
    rows=[]
    for kind in ["native","mask","narrow","vertical-offset","invert"]:
        a=alter(x,kind);scores=[];errors=[];confidence=[]
        for seed in P["seedList"]:
            net=Forecaster();net.load_state_dict(torch.load(lock["choices"][str(seed)]["residual"],map_location="cpu",weights_only=True));net.eval()
            margin=lock["calibration"]["pll"]["margin"]
            if kind=="native":assert np.array_equal(guarded(a,net,margin,False)[0],original[f"residual_{seed}_path"])
            route0,selected=guarded(a,net,margin);assert (route0[:,-1]==63).all()
            if not selected.any():assert np.array_equal(route0,original[f"uniform_{seed}_path"])
            changed={k:v.copy() for k,v in a.items()}
            for v in changed.values():v[:,30:]=0
            path1,trust1=guarded(changed,net,margin);prefix=route0[:,:-1]<30
            assert np.array_equal(route0[:,1:][prefix],path1[:,1:][prefix]) and np.array_equal(selected[prefix],trust1[prefix])
            d,bad=measure(route0,target);scores.append(d.mean());errors.append(100*bad.mean());confidence.append(selected.mean())
        rows.append(dict(kind=kind,cost=float(np.mean(scores)),missPct=float(np.mean(errors)),activationPct=float(100*np.mean(confidence))))
    dump("guard.json",dict(posthoc=True,scope="same appearance fixtures used to design and evaluate fallback; no inference about new applications",rows=rows));print(rows)
if __name__=="__main__":main()
