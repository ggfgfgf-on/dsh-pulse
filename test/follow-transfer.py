"""Read-only VOT-LT 2018 transfer spot checks. Provide the two matching archives per sequence."""
import argparse, hashlib, json, math, sys, zipfile
from pathlib import Path
import numpy as np
import cv2

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"visual"))
from recovery import Recovery

ARCHIVES={
    "cat1":(1664,"c04f223d2276e9ebff2cd65447d1f99b0858e0086ed5bbb70ab5bc4c13ff3b8c",
            "8a3ebd7475a81ee44054ce0aa0f71b3046c097312517a543338599292cc1e39c"),
    "nissan":(3800,"54c61260731c61437888c6e2fd06a08275bbbbb5b81858b8144577d4a9f6a3a2",
              "c99c97b1a2ce5e8a902659cb7a7103a89caa816d610064dfc140c9962f466287")
}


def checked(folder,name,kind,digest):
    path=folder/(name+"-"+kind+".zip")
    with path.open("rb") as f:
        h=hashlib.sha256()
        for data in iter(lambda:f.read(1048576),b""):h.update(data)
    if h.hexdigest()!=digest:raise ValueError("Unexpected VOT archive: "+path.name)
    return zipfile.ZipFile(path)


def gt(line):
    a=[float(v) for v in line.split(",")]
    if len(a)!=4:raise ValueError("rectangle expected")
    return a
def iou(a,b):
    x,y,w,h=a;l,t,r,b=b
    intersection=max(0,min(x+w,r)-max(x,l))*max(0,min(y+h,b)-max(y,t))
    return intersection/(w*h+(r-l)*(b-t)-intersection)


def evaluate(folder,name):
    count,frames,truth=ARCHIVES[name]
    with checked(folder,name,"labels",truth) as z:
        # Only the seed is available to the tracker. Other positions are read after inference.
        with z.open("groundtruth.txt") as f:sx,sy,sw,sh=gt(f.readline().decode("ascii"))
    rows=[];aux=0
    with checked(folder,name,"frames",frames) as z:
        for k in range(count):
            key=f"{k+1:08}.jpg"
            if z.getinfo(key).file_size>4000000:raise ValueError("frame size")
            image=cv2.imdecode(np.frombuffer(z.read(key),np.uint8),1)
            h,w=image.shape[:2]
            if k==0:
                scale=min(1.,max(24/min(sw,sh),480/max(w,h)),220/max(sw,sh))
                shape=(round(w*scale),round(h*scale))
                # If the initial box is smaller than the 20-pixel UI minimum,
                # expand it symmetrically to 22 pixels; scoring remains against the unaltered labels.
                dw=max(0,22/scale-sw)/2;dh=max(0,22/scale-sh)/2
                region=[round(u*1000/v) for u,v in zip((sx-dw,sy-dh,sx+sw+dw,sy+sh+dh),(w,h,w,h))]
                if min(region)<0 or max(region)>1000:raise ValueError("seed outside selection contract")
                tr=Recovery(region)
            im=cv2.resize(image,shape,interpolation=cv2.INTER_AREA) if scale<1 else image
            obs=tr.step(im,k*1000/30);out=obs["region"]
            if tr.failed:raise ValueError(tr.failed)
            if getattr(getattr(tr,"recognizer",None),"active",False):aux+=1
            rows.append(None if not out else [u*v/1000 for u,v in zip(out,(w,h,w,h))])
    with checked(folder,name,"labels",truth) as z:
        labels=z.read("groundtruth.txt").decode("ascii").splitlines()
    if len(labels)!=count:raise ValueError("invalid labels")
    seen=hit=wrong=absent=ghost=gaps=returns=last=0;hidden=seeking=False
    for idx,out in enumerate(rows[1:],2):
        pos=gt(labels[idx-1])
        if not math.isfinite(pos[0]):
            hidden=True;absent+=1;ghost+=int(out is not None);continue
        if hidden:gaps+=1;seeking=True;hidden=False
        seen+=1
        if not out:continue
        if iou(pos,out)<.5:wrong+=1;continue
        hit+=1;last=idx
        if seeking:returns+=1;seeking=False
    return dict(name=name,samples=len(rows),source=[w,h],input=shape,visible=seen,hits=hit,wrong=wrong,unlabelled=absent,ghost=ghost,returns=gaps,foundAgain=returns,last=last,assistedFrames=aux)


if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("folder",type=Path);cli.add_argument("sequence",choices=tuple(ARCHIVES))
    args=cli.parse_args();cv2.setNumThreads(1);cv2.ocl.setUseOpenCL(False);cv2.setRNGSeed(1234)
    print(json.dumps(evaluate(args.folder,args.sequence)))
