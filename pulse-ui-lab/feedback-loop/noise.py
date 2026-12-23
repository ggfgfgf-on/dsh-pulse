import numpy as np

def corrupt(x,ident,kind,snr):
    rng=np.random.default_rng(200371+int(ident));n=len(x);z=rng.standard_normal(n)
    if kind=="colored":
        t=np.arange(n)/16000.
        z=np.convolve(z,[.4,.6,.8,1,.8,.6,.4],mode="same")*(.8+.43*np.sin(2*np.pi*1.7*t))
        z+=.55*np.sin(2*np.pi*110*t)+.22*np.sin(2*np.pi*220*t)
    else:assert kind=="white"
    return x+z*max(1e-5,np.mean(x*x)**.5)/max(1e-8,np.mean(z*z)**.5)*10**(-snr/20)
