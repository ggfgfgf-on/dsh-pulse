// Test-only extension. Reuse the exact same WGC session, latest slot and mutex.
#include "Wake.cpp"

namespace {
struct Marker {
    Tick epoch=0, seq=0, until=0;
    int x=0, y=0, w=0, h=0;
};
Marker current;
Tick generation=0, consumed=0, decided=0, evidence=0, cutoffAt=0;
bool stopped=true;
constexpr Tick Lifetime=750000; // 75 ms, measured from entry to the WGC callback

bool live(Tick epoch){
    return !stopped && camera->active && !camera->closing && !camera->failure &&
        epoch==generation && epoch==camera->epoch;
}
}

API int begin_preview(Tick epoch, Tick deadline){
    std::lock_guard guard(camera->state);
    if(!stopped || epoch!=camera->epoch || !camera->active || epoch<=generation || deadline<=now())return 0;
    generation=epoch;cutoffAt=deadline;current={};consumed=decided=0;stopped=false;
    return 1;
}

// Camera state and publication state share a lock. No matching or allocation under it.
API int read_frame(Tick epoch, uint8_t* pixels,Stamp* stamp,Tick* sampled){
    std::lock_guard guard(camera->state);
    *sampled=now();
    if(!live(epoch) || *sampled>=cutoffAt || consumed!=decided || !camera->slot)return 0;
    *stamp=camera->slot->timing;
    if(stamp->epoch!=epoch || stamp->seq<=consumed)return -1;
    consumed=stamp->seq;evidence=stamp->arrived;
    std::memcpy(pixels,camera->slot->pixels.data(),Size);camera->slot.reset();
    return 1;
}

// 1: visible, 2: superseded, 3: expired, 4: cancelled, 5: loss, 6: deadline.
API int decide(Tick epoch,Tick seq,int guarded,int x,int y,int w,int h,Tick* out){
    std::lock_guard guard(camera->state);
    const Tick at=now();out[0]=at;out[1]=camera->sequence;out[2]=0;
    if(!live(epoch) || seq!=consumed || seq<=decided)return 4;
    decided=seq;
    if(at>=cutoffAt){current={};return 6;}
    if(w<=0||h<=0||x<0||y<0||w>W||h>H||x>W-w||y>H-h){current={};return 5;}
    if(at>=evidence+Lifetime){current={};return 3;}
    if(guarded && camera->sequence!=seq){current={};return 2;}
    current={epoch,seq,evidence+Lifetime,x,y,w,h};out[2]=current.until;
    return 1;
}

// Marker-specific revocation: a delayed timer can never revoke a successor.
API Tick retract(Tick epoch,Tick seq,int expiry){
    std::lock_guard guard(camera->state);
    const Tick at=now();
    if(!live(epoch)||!current.seq||current.seq!=seq||current.epoch!=epoch)return 0;
    if(expiry && at<current.until)return 0;
    current={};return at;
}

API int marker(Tick epoch,Tick* out){
    std::lock_guard guard(camera->state);
    const Tick at=now();
    if(!live(epoch)||at>=cutoffAt||!current.seq||at>=current.until)return 0;
    out[0]=current.seq;out[1]=current.until;out[2]=current.x;out[3]=current.y;out[4]=current.w;out[5]=current.h;
    return 1;
}

API Tick seal(Tick epoch,Tick* out){
    std::lock_guard guard(camera->state);
    if(stopped||epoch!=generation)return 0;
    const Tick at=now();out[0]=current.seq;out[1]=camera->sequence;
    stopped=true;current={};return at;
}
