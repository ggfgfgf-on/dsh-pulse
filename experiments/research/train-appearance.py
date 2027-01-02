"""Train a small appearance metric using only procedural pairs. No captures or network."""
import argparse
import json
from pathlib import Path
import time

import torch
from torch import nn
from torch.nn import functional as F


class Scenes:
    """Each call creates new object instances; groups of four share a base design."""
    def __init__(self, device, seed):
        self.device = device
        self.rng = torch.Generator(device=device).manual_seed(seed)
        self.y, self.x = torch.meshgrid(torch.linspace(-1, 1, 24, device=device),
                                        torch.linspace(-1, 1, 32, device=device), indexing="ij")

    def rand(self, *dims):
        return torch.rand(*dims, device=self.device, generator=self.rng)

    def pair(self, n, difficulty=1.):
        if n % 4:
            raise ValueError("Batch must contain complete object families")
        def family(*dims):
            return self.rand(n // 4, *dims).repeat_interleave(4, 0)
        def texture(ch, h, w):
            return F.interpolate(self.rand(n, ch, h, w), (24, 32), mode="bilinear", align_corners=False)

        # Near negatives share the silhouette, colour family and some structure.
        x, y = self.x, self.y
        shape = family(1, 1)
        radius = torch.maximum(x.abs(), y.abs())
        rounded = (x.square() + y.square()).sqrt()
        silhouette = radius + shape * (rounded - radius)
        mask = silhouette.unsqueeze(1) <= .94
        base = .62 * family(3, 1, 1) + .28 * self.rand(n, 3, 1, 1) + .05
        surface = base + .4 * (texture(1, 4, 6) - .5) + .22 * (texture(3, 9, 12) - .5)
        for layer in range(7):
            gen = family if layer == 0 else lambda *d: self.rand(n, *d)
            px, py, a, b, kind = gen(5, 1, 1).unbind(1)
            u = (x - (px - .5) * 1.40) / (.10 + a * .55)
            v = (y - (py - .5) * 1.40) / (.11 + b * .54)
            block = torch.maximum(u.abs(), v.abs()) < 1
            blob = torch.where(kind < .5, block, u.square() + v.square() < 1)
            ink = gen(3, 1, 1) * .9 + .05
            surface = torch.where(blob[:, None], .9 * ink + .1 * surface, surface)
        # Add a sparse, instance-specific texture even to nearly plain surfaces.
        surface = surface + (texture(1, 12, 16) > .73).float() * .14
        neutral = surface.mean(dim=1, keepdim=True)
        surface = torch.where(family(1, 1, 1) < .18, neutral, surface)
        alpha = torch.where(family(1, 1, 1) < .2, torch.ones_like(mask), mask)
        rgba = torch.cat((surface.clamp(0, 1) * alpha, alpha), 1)
        views = rgba.repeat(2, 1, 1, 1)
        m = 2*n
        def jitter(k):
            return (self.rand(m, k, 1, 1) * 2 - 1) * difficulty
        ang, dx, dy, sx, sy, shear, tilt = jitter(7).unbind(1)
        theta = ang * .54
        ax, ay = x * (1.08 + sx * .23), y * (1.08 + sy * .24)
        u = theta.cos() * ax + theta.sin() * ay * .75 + shear * ay * .18
        v = theta.cos() * ay - theta.sin() * ax * 1.33
        grid = torch.stack((u / (1 + tilt * y * .18) + dx * .15, v + dy * .16), -1)
        warped = F.grid_sample(views, grid, align_corners=True)
        bg = self.rand(m, 3, 1, 1) * .66 + .17
        noise = F.interpolate(self.rand(m, 1, 5, 7), (24, 32), mode="bilinear", align_corners=False) - .5
        image = warped[:, :3] + (1 - warped[:, 3:]) * (bg + noise * .32)
        ox, oy, ow, oh = jitter(4).unbind(1)
        cover = ((x-ox).abs() < .08 + .32*ow.abs()) & ((y-oy).abs() < .09 + .37*oh.abs())
        image = torch.where(cover[:, None] & (self.rand(m, 1, 1, 1) < .35), bg, image)
        # Downsample then resize independently: tiny targets lose fine texture.
        tiny = F.interpolate(F.avg_pool2d(image, 2), (24, 32), mode="bilinear", align_corners=False)
        image = torch.lerp(image, tiny, self.rand(m, 1, 1, 1).square())
        image = image * (1 + .19*jitter(1)) + .10*jitter(1) + .042*jitter(3)
        image += (self.rand(m, 3, 24, 32) - .5) * .065
        return torch.round(image.clamp(0, 1) * 255) / 127.5 - 1


class ViewScenes(Scenes):
    """Layered objects under independently changing viewpoint, crop, shadow and scale."""
    def pair(self,n,difficulty=1.):
        m=2*n
        def obj(*dims):
            return self.rand(n,*dims).repeat(2,*([1]*len(dims)))
        def family(*dims):
            return self.rand(n//4,*dims).repeat_interleave(4,0).repeat(2,*([1]*len(dims)))
        def jitter(count):
            return (self.rand(m,count,1,1)*2-1)*difficulty
        x,y=self.x,self.y
        angle,zoom,tilt,dx,dy,side,pitch,contrast=jitter(8).unbind(1)
        theta=.42*angle
        u=x*theta.cos()+y*theta.sin()*.75
        v=y*theta.cos()-x*theta.sin()*1.33
        u=(u*(1.04+.26*zoom)+.23*dx+.21*v*tilt)*torch.where(side>0,1.,-1.)
        v=v*(1.16+.41*pitch)+dy*.19
        # Object-specific base, raised top, bands, trim and local distinguishing marks.
        l,w,roundness,offset,seam,trim,pattern=obj(7,1,1).unbind(1)
        a=.84+l*.15;b=.59+w*.31
        silhouette=(u/a).abs().pow(4)+(v/b).abs().pow(3+roundness*2)<1
        neutral=family(1,1,1)*.62+.09+obj(1,1,1)*.16
        paint=neutral+(.18*obj(3,1,1)-.09)
        paint=torch.where(family(1,1,1)<.35,.65*obj(3,1,1)+.18,paint)
        upper=(v/b<.38+.21*seam)&(v/b>-.98+.2*roundness)&((u-.25*(offset-.5)).abs()<a*(.56+.36*l))
        ink=torch.where(upper[:,None],paint*(.22+.75*obj(1,1,1)),paint)
        band=(v/b-.08-.41*seam).abs()<.08+.22*trim
        ribs=torch.cos((u+offset)*(6+23*pattern))>.75
        ink=torch.where((band&~ribs)[:,None],.24*paint+.25*obj(3,1,1),ink)
        ink=torch.where(((v/b-.65).abs()<(.02+.11*w))[:,None],obj(3,1,1)*.68+.17,ink)
        for j in range(4):
            px,py,rx,ry=obj(4,1,1).unbind(1)
            spot=(u-(px-.5)*1.5).abs()<.06+.22*rx
            spot=spot&((v-(py-.5)*1.15).abs()<.05+.18*ry)
            ink=torch.where(spot[:,None],obj(3,1,1)*.8+.1,ink)
        ink=ink+.09*torch.cos(u[:,None]*6+offset[:,None])*contrast[:,None]
        bg=self.rand(m,1,1,1)*.62+.18+.12*self.rand(m,3,1,1)
        lane=(v+.6*tilt).abs()<.02+.11*l
        shadow=(u-.34*dx).abs()<a
        shade=(shadow&((v+.6*side).abs()<b))[:,None]
        field=torch.where(shade,bg*(.24+.5*self.rand(m,1,1,1)),bg)
        field=torch.where(lane[:,None],field*.65+.3,field)
        rgb=torch.where(silhouette[:,None],ink,field)
        block=(x-.92*side).abs()<.06+.2*l
        rgb=torch.where(block[:,None]&(self.rand(m,1,1,1)<.24),bg,rgb)
        small=F.interpolate(F.avg_pool2d(rgb,3),size=(24,32),mode="bilinear",align_corners=False)
        rgb=torch.lerp(rgb,small,self.rand(m,1,1,1).pow(2))
        rgb=rgb*(1+.18*jitter(1))+.10*jitter(1)+.034*jitter(3)
        rgb=rgb+(self.rand(m,3,24,32)-.5)*.075
        return (rgb.clamp(0,1)*255).round()/127.5-1


def network():
    blocks = []
    for a,b,k,s in ((3,16,5,2),(16,24,3,2),(24,40,3,2),(40,40,3,1)):
        blocks.extend((nn.Conv2d(a,b,k,stride=s,padding=k//2,bias=False),nn.BatchNorm2d(b),nn.ReLU()))
    return nn.Sequential(*blocks,nn.Flatten(),nn.Linear(40*3*4,64,bias=False),nn.BatchNorm1d(64))


def export(model, steps, seed):
    # Fold batch norm, then quantise each output filter independently.
    layers = []
    model.eval().cpu()
    for i in (0, 3, 6, 9, 13):
        op, bn = model[i], model[i+1]
        gain = bn.weight.detach() / (bn.running_var + bn.eps).sqrt()
        bias = bn.bias.detach() - gain * bn.running_mean
        matrix = op.weight.detach().flatten(1) * gain[:, None]
        scale = matrix.abs().amax(1).clamp_min(1e-9) / 127
        values = (matrix / scale[:, None]).round().clamp(-127,127).to(torch.int8)
        layers.append(dict(weights=values.tolist(), scale=scale.tolist(), bias=bias.tolist()))
    return dict(format="pulse-appearance-1", seed=seed, steps=steps,
                data="procedural-views-v2", layers=layers)


def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("output",type=Path)
    cli.add_argument("--steps",type=int,default=4800)
    cli.add_argument("--device",choices=("cpu","cuda"),default="cuda" if torch.cuda.is_available() else "cpu")
    args=cli.parse_args()
    if args.output.exists() or args.steps<1:cli.error("Choose a new output and positive step count")
    seed=1729;batch=128;torch.manual_seed(seed)
    torch.set_num_threads(2)
    net=network().to(args.device).to(memory_format=torch.channels_last)
    source=Scenes(args.device,seed+1)
    views=ViewScenes(args.device,seed+2)
    opt=torch.optim.AdamW(net.parameters(),lr=.002,weight_decay=.005)
    schedule=torch.optim.lr_scheduler.OneCycleLR(opt,.002,total_steps=args.steps,pct_start=.08)
    labels=torch.arange(2*batch,device=args.device);target=(labels+batch)%(2*batch)
    begin=time.perf_counter()
    for step in range(args.steps):
        x=(views if step%3 else source).pair(batch,min(1.,.5+step/1200)).contiguous(memory_format=torch.channels_last)
        z=F.normalize(net(x),dim=1)
        sim=(z@z.T)/.07
        sim[labels,labels]=-1e4
        loss=F.cross_entropy(sim,target)
        opt.zero_grad(set_to_none=True);loss.backward();opt.step();schedule.step()
        if (step+1)%400==0 or step==args.steps-1:
            print(json.dumps(dict(step=step+1,loss=round(loss.item(),5),
                seconds=round(time.perf_counter()-begin,2))),flush=True)
    params=export(net,args.steps,seed)
    with args.output.open("x",encoding="utf8",newline="\n") as dst:
        json.dump(params,dst,separators=(",",":"),allow_nan=False);dst.write("\n")


if __name__=="__main__":main()
