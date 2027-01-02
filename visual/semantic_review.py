"""One current-window review, keyed by the host. Suggestions never confer input authority."""
import base64, math
import cv2
import numpy as np
from independent import verifier
from pixel_follow import crop_at
from reidentify import Palette, distance, sample, gray


def pixels(region,frame):
    h,w=frame.shape[:2]
    return tuple(round(k*d/1000) for k,d in zip(region,(w,h,w,h)))


def normalized(box,frame):
    h,w=frame.shape[:2]
    return [round(k*1000/d) for k,d in zip(box,(w,h,w,h))]


def jpeg(image,limit):
    h,w=image.shape[:2];factor=min(1.,limit/max(h,w))
    if factor<1:image=cv2.resize(image,None,fx=factor,fy=factor,interpolation=cv2.INTER_AREA)
    ok,data=cv2.imencode(".jpg",image,[cv2.IMWRITE_JPEG_QUALITY,76])
    if not ok or len(data)>96000:return None
    return base64.b64encode(data).decode("ascii")


class SemanticReview:
    """Use a selected historical *appearance*, never its position, on later frames."""
    def __init__(self,region,mode):
        if mode not in ("hybrid","model"):raise ValueError("review mode")
        self.region=region;self.mode=mode;self.shape=None;self.last=None
        self.event=None;self.recent=None;self.track=None;self.pause=0;self.returned=None
        self.reported=False;self.segment=1;self.visible=False;self.native_id=None
        self.pin=None;self.state="idle";self.fallback=None
        self.thumb=None;self.textured=False
        self.last_request=None;self.drift=0

    def shortlist(self,frame):
        # Only coarse, anonymous descriptors leave this worker in events mode.
        image=gray(frame);h,w=image.shape;anchor=gray(self.pin);bh,bw=anchor.shape
        options=[]
        for scale in (.75,1.,1.30):
            a,b=round(bw*scale),round(bh*scale)
            if a>w or b>h or min(a,b)<12:continue
            template=cv2.resize(anchor,(a,b),interpolation=cv2.INTER_AREA)
            field=cv2.matchTemplate(image,template,cv2.TM_CCOEFF_NORMED)
            for _ in range(3):
                _,score,_,(x,y)=cv2.minMaxLoc(field)
                if score<.46:break
                options.append((score,(x,y,x+a,y+b)))
                field[max(0,y-b//2):y+b//2+1,max(0,x-a//2):x+a//2+1]=-1
        boxes=[];facts=[]
        for score,box in sorted(options,reverse=True):
            if any(distance(box,p)<.5 for p in boxes):continue
            x,y,r,b=box;boxes.append(box)
            facts.append(dict(slot=len(boxes),column=min(2,(x+r)*3//(2*w)),
                              row=min(2,(y+b)*3//(2*h)),size="smaller" if r-x<bw*.9 else
                              "larger" if r-x>bw*1.1 else "similar",match=round(score,2)))
            if len(boxes)==3:break
        return boxes,facts

    def original(self,frames,deadline):
        self.track=dict(template=gray(self.pin),vector=self.pin_feat,colour=Palette(self.pin),
                        count=0,previous=None,deadline=deadline,frames=frames,skill="scan")
        self.state="checking"

    def evidence(self,frame,at,request):
        # Only a single outstanding image is retained. The frame id is scoped
        # to this worker and cannot be carried to a new window or session.
        boxes,facts=self.shortlist(frame) if self.mode=="hybrid" else ([],[])
        self.event=(request["event"],at,frame.copy(),boxes)
        if not request.get("images"):return {},facts
        result={"current":jpeg(frame,480),"reference":jpeg(self.pin,128)}
        if self.recent is not None:result["recent"]=jpeg(self.recent,128)
        return {k:v for k,v in result.items() if v},facts

    def accept(self,at,answer):
        stored=self.event;self.event=None;self.track=None;self.pause=0;self.fallback=None
        if not stored or stored[0]!=answer["event"] or not 0<at-stored[1]<=24000:
            self.state="expired";return
        skill=answer["skill"]
        if skill in ("wait","unclear","absent"):
            self.state=skill
            if skill=="absent":
                self.pause=answer.get("resumeFrames",3);self.returned=None
            return
        plan=answer.get("plan",{});frames=plan.get("frames",3);span=plan.get("ms",5000)
        if not (type(frames) is int and 3<=frames<=6 and type(span) is int and 600<=span<=8000):
            self.state="rejected";return
        source=stored[2];region=answer.get("box")
        if skill=="reference":
            self.original(frames,at+span);return
        if skill=="pick":
            slot=answer.get("slot")
            if type(slot) is not int or not 1<=slot<=len(stored[3]):
                self.state="rejected";return
            region=normalized(stored[3][slot-1],source);skill="scan"
        if (skill not in ("track","scan") or not isinstance(region,list) or len(region)!=4 or
            any(type(k) is not int or not 0<=k<=1000 for k in region)):
            self.state="rejected";return
        x,y,r,b=pixels(region,source)
        if min(r-x,b-y)<12 or max(r-x,b-y)>320:
            self.state="rejected";return
        crop=source[y:b,x:r].copy();lum=gray(crop)
        if lum.std()<12:
            self.state="rejected";return
        vector=self.net.encode([crop])[0]
        # A semantic choice cannot replace the user selection with an unrelated patch.
        ref=self.pin_feat
        if float(ref@vector)<.36 or float(self.net.score(ref,vector))<-3:
            self.state="rejected";return
        self.track=dict(template=lum,vector=vector,colour=Palette(crop),skill=skill,
                        count=0,previous=None,deadline=at+span,frames=frames)
        if plan.get("onLoss")=="reference":self.fallback=(frames,at+span)
        self.state="checking"

    def relocate(self,frame,at):
        t=self.track
        if t is None:return None
        if at>t["deadline"]:
            self.track=None;self.state="expired";return None
        source=t["template"];h,w=source.shape;image=gray(frame);ranked=[]
        for factor in ((1.,) if t["skill"]=="track" else (.72,.86,1.,1.16,1.34)):
            a,b=round(w*factor),round(h*factor)
            if min(a,b)<12 or a>image.shape[1] or b>image.shape[0]:continue
            target=source if factor==1 else cv2.resize(source,(a,b),interpolation=cv2.INTER_LINEAR)
            field=cv2.matchTemplate(image,target,cv2.TM_CCOEFF_NORMED)
            for _ in range(2):
                _,score,_,(x,y)=cv2.minMaxLoc(field)
                if score<.68:break
                ranked.append((score,(x,y,x+a,y+b)))
                field[max(0,y-b//2):y+b//2+1,max(0,x-a//2):x+a//2+1]=-1
        ranked.sort(reverse=True)
        if not ranked or ranked[0][0]<.8:
            self.track=None;self.state="rejected";return None
        score,box=ranked[0]
        if any(score-s<.09 and distance(box,q)>.6 for s,q in ranked[1:]):
            self.track=None;self.state="conflict";return None
        crop=sample(frame,box);feature=self.net.encode([crop])[0]
        if (not t["colour"].accepts(crop) or float(feature@t["vector"])<.71 or
            float(self.net.score(t["vector"],feature))<.69 or float(feature@self.pin_feat)<.32 or
            (t["previous"] is not None and distance(box,t["previous"])>.50)):
            self.track=None;self.state="rejected";return None
        t["previous"]=box;t["count"]+=1
        if t["count"]<t["frames"]:return None
        self.state="verified";return box

    def invalidate(self):
        self.event=None;self.track=None;self.fallback=None;self.pause=0;self.state="expired"

    def step(self,frame,at,observation,request=None):
        if observation["status"]=="stopped":return observation
        if self.shape is None:
            x,y,w,h=crop_at(frame,self.region);self.shape=frame.shape
            self.net=verifier();self.pin=frame[y:y+h,x:x+w].copy()
            self.pin_feat=self.net.encode([self.pin])[0]
        if not math.isfinite(at) or at<0 or frame.shape!=self.shape or self.last is not None and not 0<at-self.last<=240:
            return dict(observation,status="stopped",reason="gap",region=None)
        self.last=at;data=dict(observation);local=observation.get("region")
        thumb=cv2.resize(gray(frame),(16,9),interpolation=cv2.INTER_AREA)
        changed=self.thumb is not None and cv2.absdiff(self.thumb,thumb).mean()>54
        self.thumb=thumb
        texture=bool(thumb.std()>=9)
        appeared=texture and not self.textured and at>0
        self.textured=texture
        if self.event and at-self.event[1]>24000:self.event=None
        recovered=bool(local and request and request.get("unlessRecovered"))
        if changed or (request and request.get("cancel")):
            self.invalidate();self.last_request=None;self.drift=0
            if changed:self.recent=None
        elif recovered:
            self.event=None;self.state="idle";self.pause=0;self.fallback=None;self.track=None
        elif request and "answer" in request:
            self.accept(at,request["answer"])
        fresh=self.relocate(frame,at)
        if self.track is None and self.fallback:
            frames,deadline=self.fallback;self.fallback=None
            if at<deadline and self.state=="rejected":self.original(frames,deadline)
        if fresh and ((local and distance(pixels(local,frame),fresh)>.55) or
                      observation["reason"] in ("ambiguous","unverified")):
            fresh=None;self.track=None;self.fallback=None;self.state="conflict"
        if self.pause:
            if self.mode=="model" or not local or observation["reason"] in ("ambiguous","unverified"):
                self.returned=None
            else:
                box=pixels(local,frame);old=self.returned
                count=old[1]+1 if old and distance(box,old[0])<=.5 and observation["segment"]==old[2] else 1
                self.returned=(box,count,observation["segment"])
                if count>=self.pause:
                    self.pause=0;self.returned=None;self.state="idle"
        if fresh:
            data.update(status="candidate",reason="reviewed",region=normalized(fresh,frame))
        elif self.mode=="model" or self.state=="conflict" or self.pause:
            data.update(status="searching",reason="ambiguous" if self.state=="conflict" else "review-wait",region=None)
        if data["region"]:
            if self.reported and (not self.visible or (local and self.native_id!=observation["segment"])):self.segment+=1
            self.reported=True;self.visible=True
            if local:self.native_id=observation["segment"]
            if local and not fresh:self.recent=sample(frame,pixels(local,frame)).copy()
        else:self.visible=False
        data["segment"]=self.segment
        extra={"state":self.state,"changed":bool(changed),"newlyVisible":appeared}
        if recovered:extra["superseded"]=True
        # A fresh local measurement wins the race against a pending loss review.
        # Compare a small in-memory image, not the compressed bytes or time alone.
        if request and request.get("event"):
            extra["event"]=request["event"]
            duplicate=False
            if request.get("checkRepeat") and self.last_request is not None:
                previous,then=self.last_request
                duplicate=at-then<24000 and not self.different(frame,previous)
            if recovered or duplicate:
                self.event=None;extra["superseded"]=True
            else:
                self.last_request=(cv2.resize(frame,(40,24),interpolation=cv2.INTER_AREA),at)
                self.drift=0
                images,shortlist=self.evidence(frame,at,request)
                extra.update(images=images,candidates=shortlist)
        elif not data["region"] and self.last_request is not None and self.state in ("wait","unclear","blocked","rejected","absent"):
            previous,then=self.last_request
            self.drift=self.drift+1 if self.different(frame,previous) else 0
            if self.drift==2:extra["newlyVisible"]=True
            if at-then>=24000:self.last_request=None
        data["review"]=extra
        if self.state=="conflict":self.state="blocked"
        return data

    @staticmethod
    def different(frame,previous):
        current=cv2.resize(frame,(40,24),interpolation=cv2.INTER_AREA)
        return int((cv2.absdiff(current,previous).max(axis=2)>38).sum())>=4
