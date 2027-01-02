"""Independent verification on real object crops and deliberately absent targets."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
from pathlib import Path
import re
import runpy
from urllib.request import urlopen

import cv2
import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

HERE=Path(__file__).resolve().parent
BASE=runpy.run_path(str(HERE/"train-appearance.py"))
MANIFEST=HERE/"real-objects.json"


def download(row):
    key=row["id"]
    if not re.fullmatch("[a-f0-9]{16}",key) or row["license"]!="https://creativecommons.org/licenses/by/2.0/":
        raise ValueError("unexpected source")
    url="https://open-images-dataset.s3.amazonaws.com/validation/"+key+".jpg"
    with urlopen(url,timeout=30) as reply:raw=reply.read(6000001)
    if sha256(raw).hexdigest()!=row["sha256"]:raise ValueError("changed image: "+key)
    im=cv2.imdecode(np.frombuffer(raw,np.uint8),cv2.IMREAD_COLOR|cv2.IMREAD_IGNORE_ORIENTATION)
    h,w=im.shape[:2];x,y,r,b=[round(e*v) for e,v in zip(row["box"],(w,h,w,h))]
    return cv2.resize(im[y:b,x:r],(64,48),interpolation=cv2.INTER_AREA)


def load(cache,fetch=False):
    records=json.loads(MANIFEST.read_text(encoding="utf8"))
    for key in ("id","credit","pixels","sha256"):
        if len(set(row[key] for row in records))!=len(records):raise ValueError("shared source: "+key)
    if fetch:
        if cache.exists():raise ValueError("use a new cache path")
        with ThreadPoolExecutor(max_workers=4) as pool:images=np.stack(list(pool.map(download,records)))
    else:images=np.load(cache,allow_pickle=False)
    if images.shape!=(len(records),48,64,3) or images.dtype!=np.uint8:raise ValueError("cache shape")
    for image,row in zip(images,records):
        if sha256(image.tobytes()).hexdigest()!=row["pixels"]:raise ValueError("wrong crop: "+row["id"])
    if fetch:
        with cache.open("xb") as dst:np.save(dst,images,allow_pickle=False)
    return images,records


class Pairs:
    def __init__(self,images,records,split,device,seed):
        ids=[i for i,r in enumerate(records) if r["split"]==split]
        self.pixels=torch.tensor(images[ids],device=device).permute(0,3,1,2).float()/255
        self.device=device;self.gen=torch.Generator(device=device).manual_seed(seed)
        self.y,self.x=torch.meshgrid(torch.linspace(-1,1,24,device=device),
                                     torch.linspace(-1,1,32,device=device),indexing="ij")

    def random(self,*shape):return torch.rand(*shape,device=self.device,generator=self.gen)

    def pair(self,indices):
        batch=self.pixels[indices].repeat(2,1,1,1);n=len(batch)
        angle,zoom,aspect,dx,dy,shear,tilt,light=(2*self.random(n,8,1,1)-1).unbind(1)
        rotation=angle*.39;u=self.x*(.93+zoom*.19);v=self.y*(.93+zoom*.19+aspect*.19)
        x=rotation.cos()*u+.75*rotation.sin()*v+shear*v*.13
        y=rotation.cos()*v-1.33*rotation.sin()*u
        grid=torch.stack((x/(1+tilt*v*.13)+.13*dx,y+.14*dy),-1)
        crops=F.grid_sample(batch,grid,align_corners=True,padding_mode="border")
        coarse=F.interpolate(F.avg_pool2d(crops,3),size=(24,32),mode="bilinear",align_corners=False)
        crops=torch.lerp(crops,coarse,self.random(n,1,1,1).square())
        x0,y0,ax,ay=(2*self.random(n,4,1,1)-1).unbind(1)
        mask=((self.x-x0).abs()<.08+.24*ax.abs())&((self.y-y0).abs()<.11+.28*ay.abs())
        crops=torch.where(mask[:,None]&(self.random(n,1,1,1)<.4),batch[:,:,:24,:32].roll(1,0),crops)
        shade=1+.14*light[:,None]+.14*shear[:,None]*self.x
        crops=crops*shade+.16*(self.random(n,1,1,1)-.5)+.07*(self.random(n,3,1,1)-.5)
        crops+=.07*(self.random(*crops.shape)-.5)
        return (crops.clamp(0,1)*255).round()/127.5-1

    def empty(self,n):
        field=F.interpolate(self.random(n,3,3,5),size=(24,32),mode="bilinear",align_corners=False)
        weight=self.random(n,1,1,1)
        return 2*(field*weight+self.random(n,3,1,1)*(1-weight))-1


def head_features(a,b):
    return torch.cat((a*b,(a-b).abs(),(a*b).sum(dim=-1,keepdim=True)),dim=-1)


def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("cache",type=Path);cli.add_argument("output",type=Path)
    cli.add_argument("--download",action="store_true",help="Fetch and check credited Open Images photos")
    cli.add_argument("--device",default="cuda" if torch.cuda.is_available() else "cpu",choices=("cpu","cuda"))
    args=cli.parse_args()
    if args.output.exists():cli.error("choose a new output")
    torch.set_num_threads(2);cv2.setNumThreads(1)
    seed=6307;torch.manual_seed(seed);device=args.device;steps=4600;batch=96
    images,records=load(args.cache,args.download)
    source=Pairs(images,records,"train",device,seed+1)
    synthetic=BASE["ViewScenes"](device,seed+2)
    # Independent initialization. The original retrieval encoder is never read.
    net=BASE["network"]().to(device).to(memory_format=torch.channels_last)
    head=nn.Sequential(nn.Linear(129,32),nn.ReLU(),nn.Linear(32,1)).to(device)
    opt=torch.optim.AdamW([*net.parameters(),*head.parameters()],lr=.002,weight_decay=.006)
    schedule=torch.optim.lr_scheduler.OneCycleLR(opt,.002,total_steps=steps,pct_start=.08)
    labels=torch.arange(2*batch,device=device);target=(labels+batch)%(2*batch)
    for step in range(steps):
        ids=torch.randperm(len(source.pixels),device=device,generator=source.gen)[:batch]
        x=source.pair(ids) if step%4!=3 else synthetic.pair(batch)
        views=torch.cat((x,source.empty(batch//4))).contiguous(memory_format=torch.channels_last)
        embeddings=F.normalize(net(views),dim=1);z=embeddings[:2*batch]
        cosine=z@z.T;cosine[labels,labels]=-100
        contrast=F.cross_entropy(cosine/.085,target)
        # Prefer difficult distractors to random negatives. Never select the paired view.
        with torch.no_grad():
            difficult=cosine.detach().clone();difficult[labels,target]=-100;hard=difficult.argmax(1)
        positive=head(head_features(z,z[target]))
        absent=head(head_features(z,z[hard]))
        empty=head(head_features(z,embeddings[2*batch:].repeat(8,1)))
        verification=F.softplus(-positive).mean()+F.softplus(absent).mean()+.25*F.softplus(empty).mean()
        loss=contrast+.30*verification
        opt.zero_grad(set_to_none=True);loss.backward();opt.step();schedule.step()
        if (step+1)%500==0 or step+1==steps:
            print(json.dumps(dict(step=step+1,contrast=float(contrast.detach()),verification=float(verification.detach()))),flush=True)
    model=BASE["export"](net,steps,seed)
    model.update(data="open-images-views-v1",head=[p.detach().cpu().tolist() for p in head.parameters()],
                 manifest=sha256(MANIFEST.read_bytes().replace(b"\r\n",b"\n")).hexdigest())
    with args.output.open("x",encoding="utf8",newline="\n") as dst:
        json.dump(model,dst,separators=(",",":"),allow_nan=False);dst.write("\n")


if __name__=="__main__":main()
