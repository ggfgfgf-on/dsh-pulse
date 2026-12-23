// Test-only clock source. The only capture target is the window we create ourselves.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <d3d11.h>
#include <dxgi.h>
#include <windows.graphics.capture.interop.h>
#include <windows.graphics.directx.direct3d11.interop.h>
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Graphics.h>
#include <winrt/Windows.Graphics.Capture.h>
#include <winrt/Windows.Graphics.DirectX.h>
#include <winrt/Windows.Graphics.DirectX.Direct3D11.h>
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <memory>
#include <mutex>
#include <thread>
#include <vector>

namespace cap=winrt::Windows::Graphics::Capture;
namespace dx=winrt::Windows::Graphics::DirectX;
using winrt::check_hresult;
using winrt::com_ptr;
using Tick=int64_t;
using Bytes=std::vector<uint8_t>;
constexpr int W=352,H=208,Pitch=W*4,Size=Pitch*H;
constexpr UINT Render=WM_APP+13;

// WGC SystemRelativeTime is a Windows TimeSpan (100 ns) on the QPC time base.
static Tick now(){
    static const auto freq=[](){ LARGE_INTEGER f; QueryPerformanceFrequency(&f); return f.QuadPart; }();
    LARGE_INTEGER v; QueryPerformanceCounter(&v);
    return (v.QuadPart/freq)*10000000 + ((v.QuadPart%freq)*10000000)/freq;
}

namespace {
const wchar_t ClassName[]=L"Pulse.Private.FrameClock.Fixture";
Bytes canvas(Size);
BITMAPINFO format{};
std::thread ui;
HWND window=nullptr;
std::atomic<int> inputs{0};
HANDLE startup=nullptr;
const char* phase="initialization";

void paint(HDC dc){
    SetDIBitsToDevice(dc,0,0,W,H,0,0,0,H,canvas.data(),&format,DIB_RGB_COLORS);
}
LRESULT CALLBACK handler(HWND h,UINT m,WPARAM w,LPARAM l){
    switch(m){
    case WM_ERASEBKGND: return 1;
    case WM_PAINT:{ PAINTSTRUCT p; auto dc=BeginPaint(h,&p); paint(dc); EndPaint(h,&p); return 0; }
    case WM_PRINTCLIENT: paint(reinterpret_cast<HDC>(w)); return 0;
    case Render:
        if(w!=reinterpret_cast<WPARAM>(&canvas)) return 0;
        std::memcpy(canvas.data(),reinterpret_cast<const void*>(l),Size);
        RedrawWindow(h,nullptr,nullptr,RDW_INVALIDATE|RDW_UPDATENOW|RDW_NOERASE);
        GdiFlush(); return static_cast<LRESULT>(now());
    case WM_LBUTTONDOWN: case WM_RBUTTONDOWN: case WM_MOUSEWHEEL: case WM_KEYDOWN: ++inputs; break;
    case WM_DESTROY: PostQuitMessage(0); return 0;
    }
    return DefWindowProcW(h,m,w,l);
}
void display(){
    SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    WNDCLASSW wc{}; wc.lpfnWndProc=handler; wc.hInstance=GetModuleHandleW(nullptr); wc.lpszClassName=ClassName;
    if(RegisterClassW(&wc)){
        window=CreateWindowExW(WS_EX_NOACTIVATE|WS_EX_TOOLWINDOW,ClassName,L"Pulse clock fixture",
            WS_POPUP,12,14,W,H,nullptr,nullptr,wc.hInstance,nullptr);
    }
    if(window){ShowWindow(window,SW_SHOWNOACTIVATE); UpdateWindow(window);}
    SetEvent(startup);
    if(window){ MSG msg; while(GetMessageW(&msg,nullptr,0,0)>0){ TranslateMessage(&msg); DispatchMessageW(&msg); }}
    UnregisterClassW(ClassName,wc.hInstance);
}
bool bound(){
    auto previous=SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    DWORD owner=0; RECT r{}; wchar_t name[80]{};
    bool valid = window && GetWindowThreadProcessId(window,&owner) && owner==GetCurrentProcessId() &&
        GetClassNameW(window,name,80) && !wcscmp(name,ClassName) && IsWindowVisible(window) &&
        !IsIconic(window) && GetClientRect(window,&r) && r.right==W && r.bottom==H;
    if(previous)SetThreadDpiAwarenessContext(previous);
    return valid;
}

struct Stamp { Tick seq=0, source=0, arrived=0, ready=0, epoch=0, replaced=0; };
struct Frame { Stamp timing; Bytes pixels; };

struct Source:std::enable_shared_from_this<Source> {
    com_ptr<ID3D11Device> device;
    com_ptr<ID3D11DeviceContext> context;
    com_ptr<ID3D11Texture2D> staging;
    cap::GraphicsCaptureItem item{nullptr};
    cap::Direct3D11CaptureFramePool pool{nullptr};
    cap::GraphicsCaptureSession session{nullptr};
    winrt::event_token callback{};
    std::mutex io, state;
    std::shared_ptr<Frame> slot;
    // Measurement tape only: readback is forbidden until the consumer has stopped.
    std::vector<std::shared_ptr<Frame>> tape;
    std::vector<Stamp> events;
    std::atomic<bool> closing{false};
    std::atomic<int> failure{0};
    Tick epoch=0, cutoff=0, last=0, sequence=0, ignored=0, unconsumed=0;
    bool active=false;
    Tick rawSource=0,rawArrival=0,tooEarly=0,unordered=0,future=0;

    void start(){
        phase="graphics support";
        if(!bound() || !cap::GraphicsCaptureSession::IsSupported())winrt::throw_hresult(E_NOTIMPL);
        phase="D3D device";
        check_hresult(D3D11CreateDevice(nullptr,D3D_DRIVER_TYPE_HARDWARE,nullptr,D3D11_CREATE_DEVICE_BGRA_SUPPORT,
            nullptr,0,D3D11_SDK_VERSION,device.put(),nullptr,context.put()));
        com_ptr<::IInspectable> dxDevice;
        check_hresult(CreateDirect3D11DeviceFromDXGIDevice(device.as<IDXGIDevice>().get(),dxDevice.put()));
        phase="capture factory";
        auto interop=winrt::get_activation_factory<cap::GraphicsCaptureItem,IGraphicsCaptureItemInterop>();
        phase="bind private window";
        check_hresult(interop->CreateForWindow(window,winrt::guid_of<cap::GraphicsCaptureItem>(),winrt::put_abi(item)));
        phase="item geometry";
        auto size=item.Size();
        if(size.Width!=W || size.Height!=H)winrt::throw_hresult(E_BOUNDS);
        phase="frame pool";
        pool=cap::Direct3D11CaptureFramePool::CreateFreeThreaded(dxDevice.as<dx::Direct3D11::IDirect3DDevice>(),
            dx::DirectXPixelFormat::B8G8R8A8UIntNormalized,2,size);
        auto weak=weak_from_this();
        callback=pool.FrameArrived([weak](auto const& sender,auto const&) noexcept {
            if(auto self=weak.lock()) self->receive(sender);
        });
        phase="window session";
        session=pool.CreateCaptureSession(item);
        phase="cursor exclusion";
        session.IsCursorCaptureEnabled(false);
        phase="start capture";
        session.StartCapture();
        phase="running";
    }

    void receive(cap::Direct3D11CaptureFramePool const& sender) noexcept {
        try {
            std::lock_guard guard(io);
            if(closing)return;
            const Tick arrived=now();
            auto frame=sender.TryGetNextFrame();
            if(!frame)return;
            auto size=frame.ContentSize();
            if(size.Width!=W||size.Height!=H||!bound())winrt::throw_hresult(E_BOUNDS);
            const Tick source=frame.SystemRelativeTime().count();
            Tick generation;
            {
                std::lock_guard lock(state);
                rawSource=source;rawArrival=arrived;
                if(!active || arrived<cutoff || source<cutoff){++tooEarly;++ignored;frame.Close();return;}
                if(source<=last){++unordered;++ignored;frame.Close();return;}
                // Preserve observed signed skew. A compositor timestamp can lead the callback.
                // Never infer freshness from a negative age; use local arrival for expiry.
                if(source>arrived)++future;
                if(source-arrived>500000){++ignored;frame.Close();return;}
                generation=epoch;
            }
            using Access=::Windows::Graphics::DirectX::Direct3D11::IDirect3DDxgiInterfaceAccess;
            auto access=frame.Surface().as<Access>();
            com_ptr<ID3D11Texture2D> texture;
            check_hresult(access->GetInterface(__uuidof(ID3D11Texture2D),texture.put_void()));
            D3D11_TEXTURE2D_DESC desc{}; texture->GetDesc(&desc);
            if(desc.Width!=W || desc.Height!=H || desc.Format!=DXGI_FORMAT_B8G8R8A8_UNORM)winrt::throw_hresult(E_UNEXPECTED);
            if(!staging){
                desc.Usage=D3D11_USAGE_STAGING;desc.CPUAccessFlags=D3D11_CPU_ACCESS_READ;
                desc.BindFlags=0;desc.MiscFlags=0;
                check_hresult(device->CreateTexture2D(&desc,nullptr,staging.put()));
            }
            auto fresh=std::make_shared<Frame>();fresh->pixels.resize(Size);
            context->CopyResource(staging.get(),texture.get());
            D3D11_MAPPED_SUBRESOURCE mapped{};
            check_hresult(context->Map(staging.get(),0,D3D11_MAP_READ,0,&mapped));
            for(int row=0;row<H;row++)std::memcpy(fresh->pixels.data()+row*Pitch,
                static_cast<const uint8_t*>(mapped.pData)+row*mapped.RowPitch,Pitch);
            context->Unmap(staging.get(),0); frame.Close();
            std::lock_guard lock(state);
            if(!active||epoch!=generation||closing){++ignored;return;}
            if(tape.size()>=192){failure=E_BOUNDS;return;}
            last=source;
            if(slot)++unconsumed;
            fresh->timing={++sequence,source,arrived,now(),epoch,unconsumed};
            events.push_back(fresh->timing);tape.push_back(fresh);
            slot=std::move(fresh);
        } catch(...) { if(!closing)failure=winrt::to_hresult().value; }
    }

    void close() noexcept {
        closing=true;
        try {if(pool && callback.value)pool.FrameArrived(callback);}catch(...){}
        {std::lock_guard guard(io);}
        try {if(session)session.Close();}catch(...){}
        try {if(pool)pool.Close();}catch(...){}
    }
};
std::shared_ptr<Source> camera;
}

#define API extern "C" __declspec(dllexport)
API const char* source_phase(){return phase;}
API Tick clock100(){return now();}
API int open_source(int enableWgc){
    try{
        if(ui.joinable())return E_UNEXPECTED;
        phase="COM apartment";
        winrt::init_apartment(winrt::apartment_type::multi_threaded);
        phase="create fixture";
        auto& h=format.bmiHeader;h.biSize=sizeof(h);h.biWidth=W;h.biHeight=-H;
        h.biPlanes=1;h.biBitCount=32;h.biCompression=BI_RGB;
        startup=CreateEventW(nullptr,TRUE,FALSE,nullptr);if(!startup)return E_FAIL;
        ui=std::thread(display);
        if(WaitForSingleObject(startup,4000)!=WAIT_OBJECT_0)return HRESULT_FROM_WIN32(ERROR_TIMEOUT);
        phase="validate fixture";
        if(!bound())return E_FAIL;
        camera=std::make_shared<Source>();
        if(enableWgc)camera->start();
        return 0;
    }catch(...){return winrt::to_hresult().value;}
}
API Tick render(const uint8_t* pixels){
    if(!pixels||!bound())return 0;
    return SendMessageW(window,Render,reinterpret_cast<WPARAM>(&canvas),reinterpret_cast<LPARAM>(pixels));
}
API Tick arm(Tick generation){
    std::lock_guard guard(camera->state);
    if(camera->active || generation<=camera->epoch)return 0;
    camera->tape.clear();
    camera->epoch=generation;camera->slot.reset();camera->events.clear();camera->active=true;
    camera->last=camera->unconsumed=camera->sequence=camera->ignored=0;
    camera->rawSource=camera->rawArrival=camera->tooEarly=camera->unordered=camera->future=0;
    return camera->cutoff=now();
}
API int latest(uint8_t* pixels,Stamp* stamp,Tick* sampled){
    if(camera->failure)return camera->failure;
    std::lock_guard guard(camera->state);
    *sampled=now();
    if(!camera->active || !camera->slot)return 0;
    *stamp=camera->slot->timing;
    std::memcpy(pixels,camera->slot->pixels.data(),Size);camera->slot.reset();return 1;
}
API Tick stop_source(Tick* counts){
    std::lock_guard guard(camera->state);
    camera->active=false;
    counts[0]=camera->sequence;counts[1]=camera->unconsumed;counts[2]=camera->ignored;
    counts[3]=camera->slot?1:0;counts[4]=inputs.load();counts[5]=camera->failure;
    counts[6]=camera->rawSource;counts[7]=camera->rawArrival;counts[8]=camera->tooEarly;
    counts[9]=camera->unordered;counts[10]=camera->future;
    camera->slot.reset();return now();
}
API int history(Stamp* output,int count){
    std::lock_guard guard(camera->state);
    if(camera->active || count!=static_cast<int>(camera->events.size()))return -1;
    std::copy(camera->events.begin(),camera->events.end(),output);return count;
}
API int archived(int index,uint8_t* pixels){
    std::lock_guard guard(camera->state);
    if(camera->active || index<0 || index>=static_cast<int>(camera->tape.size()))return 0;
    std::memcpy(pixels,camera->tape[index]->pixels.data(),Size);return 1;
}
API int snapshot(uint8_t* pixels){
    if(!bound())return 0;
    HDC dc=CreateCompatibleDC(nullptr); if(!dc)return 0;
    void* bits=nullptr;
    HBITMAP dib=CreateDIBSection(dc,&format,DIB_RGB_COLORS,&bits,nullptr,0);
    if(!dib){DeleteDC(dc);return 0;}
    auto prior=SelectObject(dc,dib);
    BOOL ok=PrintWindow(window,dc,PW_CLIENTONLY|PW_RENDERFULLCONTENT);GdiFlush();
    if(ok)std::memcpy(pixels,bits,Size);
    SelectObject(dc,prior);DeleteObject(dib);DeleteDC(dc);return ok && bound();
}
API void close_source(){
    if(camera){camera->close();camera.reset();}
    if(window)PostMessageW(window,WM_CLOSE,0,0);
    if(ui.joinable())ui.join();window=nullptr;
    if(startup)CloseHandle(startup);startup=nullptr;
    winrt::uninit_apartment();
}
