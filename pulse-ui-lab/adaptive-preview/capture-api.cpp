#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <d3d11.h>
#include <dxgi1_2.h>
#include <winrt/base.h>
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Graphics.Capture.h>
#include <winrt/Windows.Graphics.DirectX.Direct3D11.h>
#include <windows.graphics.capture.interop.h>
#include <windows.graphics.directx.direct3d11.interop.h>
#include <memory>
#include <thread>
#include <future>
#include <chrono>
#include <iostream>
#include <stdexcept>
#include <iomanip>
#include <algorithm>
#include <vector>
using namespace winrt;
using namespace winrt::Windows::Graphics::Capture;
using namespace winrt::Windows::Graphics::DirectX;
using namespace winrt::Windows::Graphics::DirectX::Direct3D11;
using Timer=std::chrono::steady_clock;
static double elapsed(Timer::time_point t){return std::chrono::duration<double,std::milli>(Timer::now()-t).count();}
static int W,H;
static bool layered=false;
static int center(int serial){return W/8+(serial*139)%(W*3/4);}
static void block(HDC dc,int x,int y,int w,int h,COLORREF color){
    RECT r{x,y,x+w,y+h};auto brush=CreateSolidBrush(color);FillRect(dc,&r,brush);DeleteObject(brush);
}
static void paint(HDC dc,int serial){
    block(dc,0,0,W,H,RGB(23,31,47));int size=W/12;
    block(dc,center(serial)-size/2,H/2-size/2,size,size,RGB(35,111,240));
    for(int bit=0;bit<10;bit++)block(dc,W/4+bit*W/20-12,H/6-12,24,24,serial&(1<<bit)?RGB(246,246,246):RGB(50,50,50));
    block(dc,W*3/4,H*4/5,W/12,H/18,RGB(231,36,48));
}
static bool submit(HWND h,int serial){
    // Define every source pixel, including any portion outside the physical monitor.
    HDC dc=CreateCompatibleDC(nullptr);BITMAPINFO bi{};auto& hdr=bi.bmiHeader;
    hdr.biSize=sizeof(hdr);hdr.biWidth=W;hdr.biHeight=-H;hdr.biPlanes=1;hdr.biBitCount=32;hdr.biCompression=BI_RGB;
    void* bytes=nullptr;HBITMAP bmp=CreateDIBSection(dc,&bi,DIB_RGB_COLORS,&bytes,nullptr,0);
    if(!bmp){DeleteDC(dc);return false;}
    HGDIOBJ old=SelectObject(dc,bmp);paint(dc,serial);GdiFlush();
    POINT dst{0,0},src{};SIZE size{W,H};
    BOOL ok=UpdateLayeredWindow(h,nullptr,&dst,&size,dc,&src,0,nullptr,ULW_OPAQUE);
    SelectObject(dc,old);DeleteObject(bmp);DeleteDC(dc);return ok!=0;
}
static LRESULT CALLBACK handler(HWND h,UINT msg,WPARAM w,LPARAM l){
    static int serial=1;
    if(msg==WM_GETMINMAXINFO){auto m=reinterpret_cast<MINMAXINFO*>(l);m->ptMaxTrackSize={8192,8192};return 0;}
    if(msg==WM_APP){serial=int(w);if(layered)return submit(h,serial)?serial:0;RedrawWindow(h,nullptr,nullptr,RDW_INVALIDATE|RDW_UPDATENOW);GdiFlush();return serial;}
    if(msg==WM_ERASEBKGND)return 1;
    if(msg==WM_PRINT||msg==WM_PRINTCLIENT){paint(reinterpret_cast<HDC>(w),serial);GdiFlush();return 0;}
    if(msg==WM_PAINT){PAINTSTRUCT ps{};auto dc=BeginPaint(h,&ps);paint(dc,serial);EndPaint(h,&ps);return 0;}
    if(msg==WM_DESTROY){PostQuitMessage(0);return 0;}
    return DefWindowProcW(h,msg,w,l);
}
// No external handles are accepted. The only capturable surface is our own childless window.
struct Window {
    HWND h=nullptr;std::thread ui;
    Window(){
        std::promise<HWND> when;auto f=when.get_future();
        ui=std::thread([&when]{
            WNDCLASSW wc{};wc.hInstance=GetModuleHandleW(nullptr);wc.lpfnWndProc=handler;wc.lpszClassName=L"Pulse27Bench";RegisterClassW(&wc);
            HWND target=CreateWindowExW(WS_EX_NOACTIVATE|WS_EX_TOOLWINDOW|(layered?WS_EX_LAYERED:0),wc.lpszClassName,L"Pulse 27 isolated pixels",WS_POPUP,
                0,0,W,H,nullptr,nullptr,wc.hInstance,nullptr);
            if(target){if(layered)submit(target,1);SetWindowPos(target,HWND_BOTTOM,0,0,W,H,SWP_NOACTIVATE|SWP_SHOWWINDOW);UpdateWindow(target);}
            when.set_value(target);if(!target)return;
            MSG msg{};while(GetMessageW(&msg,nullptr,0,0)>0){TranslateMessage(&msg);DispatchMessageW(&msg);}
        });h=f.get();
    }
    ~Window(){if(h)PostMessageW(h,WM_CLOSE,0,0);if(ui.joinable())ui.join();}
    void check(){DWORD pid=0;GetWindowThreadProcessId(h,&pid);RECT r{};
        if(!h||pid!=GetCurrentProcessId()||!GetClientRect(h,&r)||r.right!=W||r.bottom!=H||GetWindow(h,GW_CHILD))throw std::runtime_error("scope or size");
    }
};
struct Frame {
    int serial=0;bool valid=false;double reduce=0;unsigned long long sum=0;
    void read(const unsigned char* p,int stride){
        auto t=Timer::now();serial=0;
        for(int bit=0;bit<10;bit++)if(p[(H/6)*stride+4*(W/4+bit*W/20)]>150)serial|=1<<bit;
        int left=W,right=-1;sum=0;
        for(int y=0;y<360;y++){auto row=p+((y*2+1)*H/720)*stride;
            for(int x=0;x<640;x++){auto q=row+4*((x*2+1)*W/1280);sum+=q[0]+q[1]*2+q[2];
                if(y==180&&q[0]>180&&q[2]<90){left=std::min(left,x);right=std::max(right,x);}
            }
        }
        valid=right>=left&&std::abs((left+right+1)*.5-center(serial)*640.0/W)<2.0&&p[(H*4/5+6)*stride+(W*3/4+6)*4+2]>180;
        reduce=elapsed(t);
    }
};
struct DIB {
    HDC dc=CreateCompatibleDC(nullptr);HBITMAP bmp=nullptr;HGDIOBJ old=nullptr;void* bits=nullptr;
    DIB(){BITMAPINFO bi{};auto& h=bi.bmiHeader;h.biSize=sizeof(h);h.biWidth=W;h.biHeight=-H;h.biPlanes=1;h.biBitCount=32;h.biCompression=BI_RGB;
        bmp=CreateDIBSection(dc,&bi,DIB_RGB_COLORS,&bits,nullptr,0);if(!bmp||!bits)throw std::runtime_error("DIB");old=SelectObject(dc,bmp);}
    ~DIB(){SelectObject(dc,old);DeleteObject(bmp);DeleteDC(dc);}
};
struct Gpu {
    com_ptr<ID3D11Device> device;com_ptr<ID3D11DeviceContext> context;com_ptr<ID3D11Texture2D> cpu;
    Direct3D11CaptureFramePool pool{nullptr};GraphicsCaptureSession session{nullptr};
    winrt::handle event{CreateEventW(nullptr,FALSE,FALSE,nullptr)};event_token token{};
    void start(Window& target){
        if(!GraphicsCaptureSession::IsSupported())throw std::runtime_error("WGC unsupported");
        target.check();auto interop=get_activation_factory<GraphicsCaptureItem,IGraphicsCaptureItemInterop>();
        GraphicsCaptureItem item{nullptr};check_hresult(interop->CreateForWindow(target.h,guid_of<GraphicsCaptureItem>(),put_abi(item)));
        if(item.Size().Width!=W||item.Size().Height!=H)throw std::runtime_error("unexpected WGC geometry");
        check_hresult(D3D11CreateDevice(nullptr,D3D_DRIVER_TYPE_HARDWARE,nullptr,D3D11_CREATE_DEVICE_BGRA_SUPPORT,nullptr,0,D3D11_SDK_VERSION,device.put(),nullptr,context.put()));
        auto dx=device.as<IDXGIDevice>();com_ptr<::IInspectable> rc;
        check_hresult(CreateDirect3D11DeviceFromDXGIDevice(dx.get(),rc.put()));
        pool=Direct3D11CaptureFramePool::CreateFreeThreaded(rc.as<IDirect3DDevice>(),DirectXPixelFormat::B8G8R8A8UIntNormalized,2,item.Size());
        session=pool.CreateCaptureSession(item);session.IsCursorCaptureEnabled(false);
        token=pool.FrameArrived([h=event.get()](auto const&,auto const&){SetEvent(h);});session.StartCapture();
    }
    void stop(){if(pool&&token.value)pool.FrameArrived(token);if(session)session.Close();if(pool)pool.Close();}
    ~Gpu(){try{stop();}catch(...){}}
    bool receive(Frame& f,int expected,double& mapMs,int& stale,int timeout){
        auto start=Timer::now();while(elapsed(start)<timeout){
            auto frame=pool.TryGetNextFrame();if(!frame){WaitForSingleObject(event.get(),10);continue;}
            if(frame.ContentSize().Width!=W||frame.ContentSize().Height!=H)throw std::runtime_error("frame resized");
            auto t=Timer::now();auto surf=frame.Surface().as<::Windows::Graphics::DirectX::Direct3D11::IDirect3DDxgiInterfaceAccess>();
            com_ptr<ID3D11Texture2D> texture;check_hresult(surf->GetInterface(__uuidof(ID3D11Texture2D),texture.put_void()));
            if(!cpu){D3D11_TEXTURE2D_DESC desc{};texture->GetDesc(&desc);desc.Usage=D3D11_USAGE_STAGING;desc.CPUAccessFlags=D3D11_CPU_ACCESS_READ;desc.BindFlags=0;desc.MiscFlags=0;
                check_hresult(device->CreateTexture2D(&desc,nullptr,cpu.put()));}
            context->CopyResource(cpu.get(),texture.get());D3D11_MAPPED_SUBRESOURCE map{};
            check_hresult(context->Map(cpu.get(),0,D3D11_MAP_READ,0,&map));mapMs+=elapsed(t);
            f.read(static_cast<unsigned char*>(map.pData),map.RowPitch);context->Unmap(cpu.get(),0);frame.Close();
            if(f.serial==expected&&f.valid)return true;stale++;
        }return false;
    }
};
int main(int argc,char** argv){
    if(argc!=5)return 2;layered=std::atoi(argv[4])==1;W=std::atoi(argv[1]);H=W*9/16;int rounds=std::atoi(argv[2]);int mode=std::atoi(argv[3]);bool wgc=mode==1;
    if((W!=1280&&W!=1920&&W!=2560&&W!=3840)||rounds<1||rounds>60)return 2;
    try{
        SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);init_apartment(apartment_type::multi_threaded);Window target;target.check();
        std::cout<<std::fixed<<std::setprecision(5);auto start=Timer::now();Gpu gpu;std::unique_ptr<DIB> dib;
        if(wgc)gpu.start(target);else dib=std::make_unique<DIB>();
        std::cout<<"setup "<<elapsed(start)<<std::endl;
        int misses=0;
        for(int i=0;i<=rounds;i++){
            int expected=13+i;target.check();auto t=Timer::now();if(SendMessageW(target.h,WM_APP,expected,0)!=expected)throw std::runtime_error("submit");double draw=elapsed(t);
            auto request=Timer::now();double mapMs=0;int stale=0;Frame f;bool ok;
            if(wgc)ok=gpu.receive(f,expected,mapMs,stale,i==0?1500:320);
            else{do{auto u=Timer::now();BOOL rc=PrintWindow(target.h,dib->dc,mode==2?1:3);GdiFlush();mapMs+=elapsed(u);f.read(static_cast<unsigned char*>(dib->bits),4*W);ok=rc&&f.valid&&f.serial==expected;if(!ok){stale++;Sleep(1);}}while(!ok&&elapsed(request)<180);}
            double cost=elapsed(request);std::cout<<"frame "<<i<<" "<<ok<<" "<<expected<<" "<<f.serial<<" "<<draw<<" "<<mapMs<<" "<<f.reduce<<" "<<cost<<" "<<stale<<" "<<f.sum<<std::endl;
            if(!ok&&++misses>=3)break;
        }return 0;
    }catch(winrt::hresult_error const& e){std::cerr<<"WGC HRESULT "<<std::hex<<e.code().value;return 3;}
    catch(std::exception const& e){std::cerr<<e.what();return 4;}
}
