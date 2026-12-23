"""Offline known-crop classification. Ground-truth poses never go to the actual locator."""
from pathlib import Path
import sys,collections,math,numpy as np
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base))
from score import read,save,fetch,cv2,decode,sha
from view_bank import normalized,bands,transform,warp
views=read("main-training")["views"]
refs=[normalized(cv2.GaussianBlur(np.fromiter((int(c,16)*17 for c in v["shade"]),dtype=np.uint8).reshape(32,32),(3,3),.8)) for v in views]
def features(tile):
    light=cv2.cvtColor(tile,cv2.COLOR_BGR2GRAY);small=cv2.resize(light,(8,8),interpolation=cv2.INTER_AREA).astype(np.float64)/255
    gx=cv2.Sobel(small,cv2.CV_64F,1,0);gy=cv2.Sobel(small,cv2.CV_64F,0,1)
    gradient=cv2.resize(np.hypot(gx,gy),(4,4),interpolation=cv2.INTER_AREA)
    vec=np.r_[1.,small.ravel(),bands(tile)/16,gradient.ravel()]
    assert len(vec)==113;light=normalized(cv2.GaussianBlur(light,(3,3),.8))
    return vec,np.array([np.sum(light*r) for r in refs])
def dataset(group):
    source="check" if group=="holdout" else "main"
    for m in read(source+"-capture"):
        if group=="train" and m["index"]>=5 or group=="negative" and m["index"]<5:continue
        r=fetch(source,m);serials=dict(r["paints"])
        for frame in r["frames"][::4]:
            serial=serials[frame["acquired"]]
            if serial<0:continue
            im=decode(frame);ratio=im.shape[1]/640;actors=r["reference"]["marks"][serial]["actors"]
            for a in actors:
                if group=="negative" and a["original"]:continue
                side=a["ratio"]*80*ratio;_,_,M=transform(side,side,a["angle"])
                tile=cv2.warpAffine(im,warp(M,a["x"]*ratio-.5,a["y"]*ratio-.5),(32,32),flags=cv2.INTER_LINEAR|cv2.WARP_INVERSE_MAP)
                tag=("same" if a["pose"]==0 else "similar") if group=="negative" else "view"+str(a["pose"]+1)
                yield tag,0 if group=="negative" else a["pose"]+1,features(tile)
            if group!="negative":
                tile=cv2.resize(im[round(ratio*300):round(ratio*380),round(ratio*12):round(ratio*92)],(32,32),interpolation=cv2.INTER_AREA)
                yield "background",0,features(tile)
rows=list(dataset("train"));X=np.asarray([x for t,y,(x,c) in rows]);Y=np.eye(3)[[y for _,y,_ in rows]]
W=np.linalg.solve(X.T@X+.5*np.eye(X.shape[1]),X.T@Y).round(9)
scores={}
for g in ("holdout","negative"):
    for tag,y,(vector,corr) in dataset(g):
        got=scores.setdefault(tag,dict(n=0,texture=0,learned=0));got["n"]+=1
        byTexture=0 if max(corr)<.79 else int(corr.argmax())+1
        result=vector@W;byFit=int(result.argmax()) if max(result)>=.6 else 0
        got["texture"]+=int(byTexture==y);got["learned"]+=int(byFit==y)
out=dict(training=len(rows),width=X.shape[1],weights=W.tolist(),scores=scores,trainWindows=15,testWindows=12,negativeWindows=6)
save("encoder",out);print(len(rows),X.shape,scores)
