from value import *
torch.set_num_threads(1)
@torch.inference_mode()
def run():
    a=load("validation");models=nets(17);learners=load_nets(17);row=policy(clean(a),models,"dual")
    ids=np.arange(1);idx=row["path"][0];target=np.stack([inputs(a,ids,np.array([idx[j]]),np.array([idx[max(0,j-1)]]),j,"dual") for j in range(12)],axis=1)
    x=torch.from_numpy(target);vx=x.clone();vx[:,:,:10]=0;vx[:,:,26:34]=0
    z=torch.from_numpy(row["x"][:1].copy());rates={}
    settings={"dual":lambda:models[0](x),"dual+vision":lambda:(models[0](x),models[1](vx)),"residualHead":lambda:learners[0](z),"fiveCritics":lambda:[w(z) for w in learners[1:]]}
    for key,fn in settings.items():
        times=[]
        for j in range(240):
            t=time.perf_counter_ns();fn();d=(time.perf_counter_ns()-t)/1e6
            if j>=40:times.append(d)
        rates[key]=np.percentile(times,[50,95]).tolist()
    print(rates);dump("latency.json",rates)
if __name__=="__main__":run()
