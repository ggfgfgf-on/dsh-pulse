// Reuse the frozen WGC reader, per-frame ticket, explicit seal and read-side expiry.
#include "Session.cpp"

// The hard evidence deadline stays authoritative. A shorter lifetime may only veto
// a box or bring its expiry forward. Only a later frame can produce a new marker.
API int commit_bounded(Tick epoch,Tick seq,int ttl,int x,int y,int w,int h,Tick* out){
    std::lock_guard guard(camera->state);
    const Tick at=now();out[0]=at;out[1]=camera->sequence;out[2]=0;
    if(!live(epoch)||seq!=consumed||seq<=decided)return 4;
    decided=seq;
    if(at>=cutoffAt){current={};return 6;}
    if(w<=0||h<=0||x<0||y<0||w>W||h>H||x>W-w||y>H-h){current={};return 5;}
    if(ttl<1||ttl>75||at>=evidence+Lifetime){current={};return 3;}
    if(camera->sequence!=seq){current={};return 2;}
    const Tick until=evidence+static_cast<Tick>(ttl)*10000;
    if(at>=until){current={};return 7;}
    current={epoch,seq,until,x,y,w,h};out[2]=until;
    return 1;
}
