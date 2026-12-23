// Test adapter: every ticket is consumed once, including frames kept only for history.
#include "Session.cpp"

namespace {
Tick attached=0;
Tick requested=0;
UINT dpi=0;
}

API int geometry(Tick* out){
    if(!bound())return 0;
    out[0]=reinterpret_cast<Tick>(window);out[1]=W;out[2]=H;out[3]=GetDpiForWindow(window);
    return out[3]!=0;
}

// role 0 = hold/discard; 1 = reference; 2 = handoff; 3 = local tracking.
API int settle(Tick epoch,Tick seq,int role,Tick reply,int ttl,int x,int y,int w,int h,Tick* out){
    std::lock_guard guard(camera->state);
    const Tick at=now();out[0]=at;out[1]=camera->sequence;out[2]=0;
    if(!live(epoch)||seq!=consumed||seq<=decided)return 4;
    decided=seq;
    if(at>=cutoffAt){current={};return 6;}
    if(!bound()){current={};return 9;}
    if(role==1 && seq==1){
        requested=evidence;dpi=GetDpiForWindow(window);attached=0;
        current={};return 8;
    }
    if(role==0){current={};return 8;}
    if(!dpi || dpi!=GetDpiForWindow(window)){current={};return 9;}
    if(role==2){
        if(attached==epoch || requested<camera->cutoff || reply<requested ||
           reply>=requested+40000000 || evidence<reply || at>=reply+1200000){current={};return 10;}
    }else if(role!=3 || attached!=epoch){current={};return 10;}
    if(w<12||h<12||x<0||y<0||w>W||h>H||x>W-w||y>H-h){current={};return 5;}
    if(ttl<1||ttl>75||at>=evidence+Lifetime){current={};return 3;}
    if(camera->sequence!=seq){current={};return 2;}
    const Tick until=evidence+ttl*10000LL;
    if(at>=until){current={};return 7;}
    attached=epoch;
    current={epoch,seq,until,x,y,w,h};out[2]=until;
    return 1;
}

// Only the private, handle-free fixture may be resized in the fault test.
API int change_fixture_size(){
    if(!bound())return 0;
    const auto prior=SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    const BOOL changed=SetWindowPos(window,nullptr,0,0,W+32,H+16,SWP_NOACTIVATE|SWP_NOMOVE|SWP_NOZORDER);
    if(prior)SetThreadDpiAwarenessContext(prior);
    return changed && !bound();
}
