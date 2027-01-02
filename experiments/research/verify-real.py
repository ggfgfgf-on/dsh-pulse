"""Evaluate all same-category distractors on author-disjoint real photographs."""
import argparse, json, runpy, sys
from pathlib import Path
from hashlib import sha256
import numpy as np
import torch
import cv2

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parents[1]/"visual"))
from independent import verifier
from appearance import encoder
training=runpy.run_path(str(HERE/"train-verifier.py"))


def evaluate(images,records,split):
    # Eight distinct objects per category. Each query has exactly one match,
    # then the same queries are scored again with that target removed.
    dataset=training["Pairs"](images,records,split,"cpu",6561 if split=="calibration" else 7231)
    names=[r["category"] for r in records if r["split"]==split]
    if len(names)!=96 or any(len(set(names[i:i+8]))!=1 for i in range(0,96,8)):raise ValueError("groups")
    results=[]
    for trial in range(12):
        images=dataset.pair(torch.arange(96));pixels=((images+1)*127.5).round().byte().permute(0,2,3,1).numpy()
        def pairs(net):
            matrix=np.concatenate([net.encode(x) for x in np.split(pixels,12)])
            a,b=matrix.reshape(2,12,8,64)
            return a[:,:,None,:],b[:,None,:,:]
        a,b=pairs(encoder());u,v=pairs(verifier())
        scores=[(a*b).sum(-1),(u*v).sum(-1),verifier().score(u,v)]
        results.append(np.stack([s.reshape(96,8) for s in scores]))
    return np.stack(results,axis=1)


def report(values,threshold=None):
    scores=values.reshape(-1,8);pos=np.arange(len(scores))%8
    good=scores[np.arange(len(scores)),pos];other=scores.copy();other[np.arange(len(scores)),pos]=-np.inf
    bad=other.max(axis=1)
    if threshold is None:threshold=float(np.quantile(bad,.99))
    return dict(trials=len(scores),correctTop=int((good>bad).sum()),threshold=threshold,
                acceptedCorrect=int(((good>bad)&(good>=threshold)).sum()),
                absentFalseAccepts=int((bad>=threshold).sum()),
                quantilesGood=np.percentile(good,[5,25,50,75,95]).round(3).tolist(),
                quantilesNegative=np.percentile(bad,[5,25,50,75,95]).round(3).tolist())


if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__);cli.add_argument("cache",type=Path)
    cli.add_argument("--download",action="store_true");args=cli.parse_args()
    torch.set_num_threads(2);cv2.setNumThreads(1)
    model=json.loads((HERE.parents[1]/"visual/verifier-v1.json").read_text(encoding="utf8"))
    if sha256(training["MANIFEST"].read_bytes().replace(b"\r\n",b"\n")).hexdigest()!=model["manifest"]:
        raise ValueError("Different crop manifest")
    images,records=training["load"](args.cache,args.download)
    calibration=evaluate(images,records,"calibration");test=evaluate(images,records,"test")
    for name,c,t in zip(("retrieval","verificationCosine","pairLogit"),calibration,test):
        summary=report(c);result=report(t,summary["threshold"])
        print(json.dumps(dict(method=name,calibration=summary,test=result)),flush=True)
    # Single-frame diagnostic only. A missing query cannot be a positive example.
    metric,logit=test[1:]
    metric=metric.reshape(-1,8,8);logit=logit.reshape(-1,8,8)
    support=(metric>=.71)&(logit>=.69)
    negatives=support.copy();mask=np.arange(8)
    negatives[:,mask,mask]=False
    positive=support[:,mask,mask]
    print(json.dumps(dict(method="jointEvidence",trials=int(positive.size),
                          correctAboveBoth=int(positive.sum()),
                          absentWithAnyAboveBoth=int(negatives.any(axis=2).sum()))))
