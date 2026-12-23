import numpy as np

def corrupt(x,ident,kind,snr):
    rng=np.random.default_rng(223451+int(ident));n=len(x);z=rng.standard_normal(n)
    if kind=="colored":
        t=np.arange(n)/16000.
        z=np.convolve(z,[.4,.6,.8,1,.8,.6,.4],mode="same")*(.8+.43*np.sin(2*np.pi*1.7*t))
        z+=.55*np.sin(2*np.pi*110*t)+.22*np.sin(2*np.pi*220*t)
    elif kind=="bursts":
        t=np.arange(n)/16000.;z*=.23
        for pos in rng.integers(0,n,size=4):
            dt=np.maximum(0,t-pos/16000.)
            z+=3.0*np.where(t>=pos/16000.,np.exp(-dt/.054)*np.sin(2*np.pi*rng.uniform(240,1750)*dt),0.)
    else:assert kind=="white"
    return x+z*max(1e-5,np.mean(x*x)**.5)/max(1e-8,np.mean(z*z)**.5)*10**(-snr/20)
