// This helper cannot resize any external window; its only target is the private fixture.
#include "Session.cpp"

API int change_fixture_size(){
    if(!bound())return 0;
    const auto prior=SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    const BOOL changed=SetWindowPos(window,nullptr,0,0,W+32,H+16,SWP_NOACTIVATE|SWP_NOMOVE|SWP_NOZORDER);
    if(prior)SetThreadDpiAwarenessContext(prior);
    return changed && !bound();
}

API int capture_failed(){
    return camera && camera->failure ? 1 : 0;
}
