// Reusable host layer for multiple independent WGC sessions in one process.
// The original measurement host used one apartment for the lifetime of the process.
#include "Online.cpp"

API void release_preview(){
    // Stop callbacks and release WinRT objects while the calling apartment is alive.
    // The activation factories must not survive teardown into the next apartment.
    if(camera){camera->close();camera.reset();}
    winrt::clear_factory_cache();
    close_source();
}
