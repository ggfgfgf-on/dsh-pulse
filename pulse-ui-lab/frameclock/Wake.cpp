// Replace the warm-up subscription before the first generation. Signal only after
// readback commits (or fails), never relying on callback registration order.
#include <condition_variable>
#include <chrono>
#include "FrameSource.cpp"

namespace {
std::condition_variable wakeup;
winrt::event_token notification{};
}

API int subscribe(){
    try {
        if(!camera || !camera->pool)return E_UNEXPECTED;
        camera->pool.FrameArrived(camera->callback);
        camera->callback={};
        auto weak=camera->weak_from_this();
        notification=camera->pool.FrameArrived([weak](auto const& sender,auto const&) noexcept {
            if(auto self=weak.lock())self->receive(sender);
            wakeup.notify_all();
        });
        return 0;
    }catch(...){return winrt::to_hresult().value;}
}
API void unsubscribe(){
    if(camera && camera->pool && notification.value){
        try{ camera->pool.FrameArrived(notification); }catch(...){}
        notification={};
    }
}
API Tick cancel_wait(Tick* counts){
    auto at=stop_source(counts);
    wakeup.notify_all();
    return at;
}
API int wait_ready(Tick epoch,Tick horizon){
    std::unique_lock hold(camera->state);
    for(;;){
        if(!camera->active || epoch!=camera->epoch || camera->closing)return -1;
        if(camera->failure)return camera->failure;
        const Tick left=horizon-now();
        if(left<=0)return 0;
        if(camera->slot)return 1;
        wakeup.wait_for(hold,std::chrono::nanoseconds(100*left));
    }
}
