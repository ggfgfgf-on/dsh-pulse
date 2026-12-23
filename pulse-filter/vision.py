"""Only images, read duration and elapsed history enter the learner. No geometry or labels."""
import torch,math
from torch import nn
from torch.nn import functional as F

class TimeCell(nn.Module):
    """A liquid conductance relaxation or a two-branch CfC-inspired gate."""
    def __init__(self,d,kind):
        super().__init__();self.kind=kind;self.d=d
        z=d*(2 if kind=="ltc" else 4)
        self.x=nn.Linear(d,z);self.h=nn.Linear(d,z,bias=False)
        if kind=="ltc":self.tau=nn.Parameter(torch.linspace(-2,1,d))
    def forward(self,x,dt):
        h=torch.zeros_like(x[:,0]);out=[]
        if self.kind=="ltc":tau=.025+.85*self.tau.sigmoid()
        for u,t in zip(self.x(x).unbind(1),dt.unbind(1)):
            z=u+self.h(h)
            if self.kind=="ltc":
                v,gate=z.chunk(2,-1);alpha=-torch.expm1(-(1+3*gate.sigmoid())*t/tau)
                h=h+alpha*(v.tanh()-h)
            else:
                a,b,rate,shift=z.chunk(4,-1)
                weight=(shift-(t*10.)*F.softplus(rate)).sigmoid()
                h=weight*a.tanh()+(1-weight)*b.tanh()
            out.append(h)
        return torch.stack(out,1)

class DeltaMemory(nn.Module):
    # Gated delta rule: decay a key/value map then correct its prediction at k, query with q.
    def __init__(self,d):
        super().__init__();self.n=d//8;self.qkv=nn.Linear(d,3*d);self.gates=nn.Linear(d,2*self.n);self.out=nn.Linear(d,d)
    def forward(self,x,dt):
        B,T,D=x.shape;N=self.n
        q,k,v=self.qkv(x).view(B,T,3,N,8).unbind(2)
        q=F.normalize(q,dim=-1);k=F.normalize(k,dim=-1);decay,beta=self.gates(x).chunk(2,-1)
        decay=torch.exp(-F.softplus(decay)*dt*10);beta=beta.sigmoid()
        S=x.new_zeros(B,N,8,8);out=[]
        for j in range(T):
            key=k[:,j,:,None,:]; S=S*decay[:,j,:,None,None]
            err=v[:,j,:,None,:]-key@S
            S=S+key.transpose(-1,-2)@(err*beta[:,j,:,None,None])
            out.append((q[:,j,:,None,:]@S).reshape(B,D))
        return self.out(torch.stack(out,1))

def conv(i,o,k,stride=1):
    return nn.Sequential(nn.Conv2d(i,o,k,stride,k//2,bias=False),nn.GroupNorm(4,o),nn.SiLU())
class Skip(nn.Module):
    def __init__(self,c):
        super().__init__();self.net=nn.Sequential(conv(c,c,3),nn.Conv2d(c,c,3,1,1,bias=False),nn.GroupNorm(4,c))
    def forward(self,x):return F.silu(x+self.net(x))
class ConvEye(nn.Module):
    def __init__(self,multi=False):
        super().__init__();self.multi=multi
        if multi:
            self.a=conv(6,8,3,2);self.b=conv(6,8,7,2)
        else:self.stem=conv(6,16,3,2)
        self.body=nn.Sequential(conv(16,24,3,2),conv(24,24,5) if multi else Skip(24),conv(24,32,3,2),
                                conv(32,32,3) if multi else Skip(32))
        self.head=nn.Sequential(nn.Linear(32*4*6+32,64),nn.SiLU(),nn.Linear(64,48),nn.LayerNorm(48))
    def forward(self,x):
        x=torch.cat((self.a(x),self.b(x)),1) if self.multi else self.stem(x)
        y=self.body(x);return self.head(torch.cat((y.flatten(1),y.mean((2,3))),1))

class Block(nn.Module):
    def __init__(self,d):
        super().__init__();self.qkv=nn.Sequential(nn.LayerNorm(d),nn.Linear(d,3*d))
        self.out=nn.Linear(d,d);self.ff=nn.Sequential(nn.LayerNorm(d),nn.Linear(d,2*d),nn.GELU(),nn.Linear(2*d,d))
    def forward(self,x):
        b,n,d=x.shape;q,k,v=self.qkv(x).reshape(b,n,3,4,d//4).permute(2,0,3,1,4).unbind(0)
        h=F.scaled_dot_product_attention(q,k,v).transpose(1,2).reshape(b,n,d)
        y=x+self.out(h);return y+self.ff(y)
class PatchEye(nn.Module):
    def __init__(self):
        super().__init__();self.emb=nn.Conv2d(6,48,8,8);self.pos=nn.Parameter(torch.randn(1,24,48)*.04)
        self.layers=nn.Sequential(Block(48),Block(48),nn.LayerNorm(48))
    def forward(self,x):return self.layers(self.emb(x).flatten(2).transpose(1,2)+self.pos).mean(1)

class Vision(nn.Module):
    def __init__(self,name):
        super().__init__();self.name=name;self.temporal="ltc" in name;self.mem="gdn" in name;self.aux=name.endswith("-aux")
        self.eye=PatchEye() if name=="vit" else ConvEye(name=="multi")
        self.instant=nn.Linear(48,1)
        if self.temporal:
            self.time=nn.Linear(2,48);self.cell=TimeCell(48,"ltc")
            if self.mem:self.globalmem=DeltaMemory(48)
            self.merge=nn.Sequential(nn.Linear(48*(3 if self.mem else 2),48),nn.SiLU(),nn.Linear(48,1))
        if self.aux:self.future=nn.Sequential(nn.Linear(96,64),nn.SiLU(),nn.Linear(64,32))
    def encode(self,images):
        b,l=images.shape[:2];x=images.reshape(-1,32,48,3).permute(0,3,1,2).float()/255
        centered=x-x.mean(dim=(2,3),keepdim=True)
        x=torch.cat((x,centered.abs()),dim=1)
        return self.eye(x).reshape(b,l,48)
    def heads(self,z,timing):
        raw=self.instant(z);logit=raw;future=None
        if self.temporal:
            dt=timing[...,:1]*.16;u=z+self.time(timing);h=self.cell(u,dt);parts=[z,h]
            if self.mem:parts.append(self.globalmem(u,dt))
            logit=raw+self.merge(torch.cat(parts,dim=-1))
            if self.aux:future=self.future(torch.cat([h,parts[-1]],-1)).sigmoid()
        return logit.squeeze(-1).sigmoid(),raw.squeeze(-1).sigmoid(),future
    def forward(self,images,timing):return self.heads(self.encode(images),timing)

def objective(net,im,timing,truth,nextimg,valid,mask):
    current,frame,aux=net(im,timing)
    def phase_loss(p):
        err=(p-truth).abs();return (((err.square()+.10*err)*valid).sum()/valid.sum().clamp_min(1))
    loss=phase_loss(current)+.25*phase_loss(frame);cost=current.new_zeros(())
    if aux is not None:
        cost=(((aux-nextimg).square().mean(-1)*mask).sum()/mask.sum().clamp_min(1));loss=loss+cost*.5
    return loss,torch.stack((loss.detach(),phase_loss(current).detach(),cost.detach()))
