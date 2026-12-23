"""Paired distractor-only / distractor+word cases. Targets defined by the insertion, not a speech model."""
import sys,json,hashlib,math,subprocess
from pathlib import Path
import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly
base=Path(__file__).resolve().parent;work=base.parents[1]
engine=work/"dsh-pulse/authoring/sense";sys.path.insert(0,str(engine))
from audio_model import load
from activity import detect
from edges import refine
from enhance import proposal
from activity import local_scores
from enhance import enhance
from frame_activity import inspect_activity
from supported_activity import bound_support
from steady_review import check_steady
weak=json.loads((engine/"vad-policy.json").read_bytes())["weak"]
extra=json.loads((engine/"enhance-policy.json").read_bytes())
settings=json.loads((engine/"activity-policy.json").read_bytes())
plan=json.loads((base/"plan.json").read_bytes());predict=load()
encode=lambda v:np.rint(np.clip(32768*v,-32768,32767)).astype("<i2").tobytes()

def source(i,rate):
    file=work/"pulse-duplex/study/voice"/f"{i:02d}-{rate}.wav"
    hz,x=wavfile.read(file);assert x.dtype==np.int16
    if x.ndim>1:x=x.mean(1)
    g=math.gcd(hz,16000);x=resample_poly(x.astype(float)/32768.,16000//g,hz//g)
    audible=np.flatnonzero(np.abs(x)>.008);y=x[audible[0]:audible[-1]+1]
    assert 800<len(y)<35000;return y*.6/np.max(np.abs(y)),hashlib.sha256(file.read_bytes()).hexdigest()

def overlap(parts,a,b):
    intervals=[(r["startMs"],r["endMs"]) for r in parts]
    covered=sum(max(0,min(b,e)-max(a,s)) for s,e in intervals);amount=sum(e-s for s,e in intervals)
    best=max(intervals,key=lambda p:min(b,p[1])-max(a,p[0]),default=None)
    return dict(iou=round(covered/(amount+b-a-covered),6),detected=covered>0,count=len(parts),
           left=round(abs(a-best[0]),4) if covered else None,right=round(abs(b-best[1]),4) if covered else None)
out=[]
for i in range(24):
    for rate in (3,6):
        word,identity=source(i,rate);rng=np.random.default_rng(239601+rate+31*i)
        t=np.arange(48000)/16000;at=int(rng.integers(3800,48000-len(word)-3200));stop=at+len(word)
        background=rng.normal(0,1,len(t))
        # Add an independent notification-like burst before or after the insertion.
        index=1100 if i%2 else 45900
        background[index:index+1600]+=2.0*np.sin(2*np.pi*(614+25*(i%10))*t[:1600])
        for snr in plan["audio"]["snrSynthetic"]:
            noise=background*np.sqrt(np.mean(word**2)/np.mean(background[at:stop]**2))*10**(-snr/20)
            mixed=noise.copy();mixed[at:stop]+=word
            clip=encode(mixed);mark=detect(clip,predict,settings);regions=mark["segments"]
            if i==0 and rate==3 and snr==6 and sys.argv[1:]==["host"]:
                probe=subprocess.run(["node","local-host.mjs"],input=clip,check=True,cwd=base,timeout=35,capture_output=True)
                result=json.loads(probe.stdout);file=base/"local-host.json"
                if file.exists():assert json.loads(file.read_bytes())==result
                else:
                    with file.open("x") as f:json.dump(result,f,indent=2)
                print(result);raise SystemExit(0)
            fine=refine(clip,regions);negative=detect(encode(noise),predict,settings)
            option=proposal(clip,predict,extra);blank=proposal(encode(noise),predict,extra)
            choose=option if not regions else dict(segments=regions,refined=fine)
            support=choose["refined"] or choose["segments"]
            def examine(pcm):
                evidence=inspect_activity(pcm,local_scores(pcm,predict,480))
                assert evidence["available"];return evidence["segments"]
            approved=examine(clip);control=examine(encode(noise))
            selected=[s for s in approved if s["localSupport"]]
            hybrid=(fine or regions) if regions else selected
            short=bound_support(clip,approved,local_scores(clip,predict,480),weak)
            quiet=bound_support(encode(noise),control,local_scores(encode(noise),predict,480),weak)
            shortened=(fine or regions) if regions else short;both=support or short
            extraVAD=check_steady(clip,local_scores(clip,predict,480))
            controlVAD=check_steady(encode(noise),local_scores(encode(noise),predict,480))
            a=at/16;b=stop/16
            out.append(dict(word=i,rate=rate,source=identity,snr=snr,start=a,end=b,negative=negative["speechCandidate"],
                 negativeNew=blank["speechCandidate"],enhanced=overlap(option["refined"] or option["segments"],a,b),
                 combined=overlap(support,a,b),added=support,filtered=option["refined"] or option["segments"],
                 reviewed=overlap(hybrid,a,b),selected=hybrid,vad=overlap(approved,a,b),segments=approved,
                 bounded=overlap(shortened,a,b),fallback=overlap(both,a,b),short=short,negativeBound=bool(quiet) or negative["speechCandidate"],
                 steady=extraVAD["segments"],limited=extraVAD["localized"],negativeSteady=bool(controlVAD["segments"]),
                 negativeLimited=bool(controlVAD["localized"]),suppressed=overlap(extraVAD["segments"],a,b),
                 limitedOnly=overlap(extraVAD["localized"],a,b),augmented=overlap(support or extraVAD["localized"],a,b),
                 negativeVAD=bool(control),negativeReview=negative["speechCandidate"] or any(s["localSupport"] for s in control),
                 raw=overlap(regions,a,b),refined=overlap(fine,a,b),coarse=regions,intervals=fine))
by={}
for snr in plan["audio"]["snrSynthetic"]:
    records=[r for r in out if r["snr"]==snr];result=dict(n=len(records),false=sum(r["negative"] for r in records))
    result["falseEnhanced"]=sum(r["negativeNew"] for r in records)
    result["falseCombined"]=sum(r["negativeNew"] or r["negative"] for r in records)
    result["falseReviewed"]=sum(r["negativeReview"] for r in records)
    result["falseVAD"]=sum(r["negativeVAD"] for r in records)
    result["falseBound"]=sum(r["negativeBound"] for r in records)
    result["falseFallback"]=sum(r["negativeBound"] or r["negativeNew"] for r in records)
    result["falseSteady"]=sum(r["negativeSteady"] for r in records)
    result["falseLimited"]=sum(r["negativeLimited"] for r in records)
    result["falseAugmented"]=sum(r["negativeLimited"] or r["negativeNew"] or r["negative"] for r in records)
    for key in ["vad","suppressed","limitedOnly","combined","fallback","augmented"]:
        values=[r[key] for r in records];hits=[v for v in values if v["detected"]]
        median=lambda k:round(float(np.median([r[k] for r in hits])),3) if hits else None
        result[key]=dict(detected=len(hits),iou=round(float(np.mean([r["iou"] for r in values])),6),
            left=median("left"),right=median("right"),half=sum(v["iou"]>=.5 for v in values))
    by[str(snr)]=result;print(snr,result)
file=base/"localized.json";saved=dict(summary=by,rows=out)
if file.exists():assert json.loads(file.read_bytes())==saved
else:
    with file.open("x") as f:json.dump(saved,f,allow_nan=False,indent=1)
