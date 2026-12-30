using System;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
#if WAKE_CAPTURE
using System.Runtime.InteropServices.WindowsRuntime;
using Windows.Graphics.Capture;
using Windows.Graphics.DirectX;
using Windows.Graphics.DirectX.Direct3D11;
using Windows.Graphics.Imaging;
using Windows.Storage.Streams;
#endif

// Only the preselected HWND and its validated client are eligible. No screen source.
sealed partial class Surface {
    [StructLayout(LayoutKind.Sequential)] struct FrameBounds {internal int l,t,r,b;}
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h,int key,out FrameBounds b,int length);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h,out FrameBounds b);
    internal Rectangle FlashBounds(FollowPin pin,int width,int height){
        int[] box;var why=FollowIdentity(pin,out box);if(why!="visual")throw new InvalidOperationException(why);
        FrameBounds b;var point=new ScreenPoint();
        if(DwmGetWindowAttribute(hwnd,9,out b,16)!=0||b.r-b.l!=width||b.b-b.t!=height){
            if(!GetWindowRect(hwnd,out b)||b.r-b.l!=width||b.b-b.t!=height)throw new InvalidOperationException("geometry");
        }
        int owner;if(GetWindowThreadProcessId(hwnd,out owner)==0||owner!=pid||!ClientToScreen(hwnd,ref point))throw new InvalidOperationException("binding");
        var client=new Rectangle(point.x-b.l,point.y-b.t,pin.width,pin.height);
        if(client.X<0||client.Y<0||client.Right>width||client.Bottom>height)throw new InvalidOperationException("geometry");
        return client;
    }
    internal FlashCamera OpenCamera(FollowPin pin,CancellationToken cancel,bool useDirect){
        cancel.ThrowIfCancellationRequested();
        int[] box;if(pin.region!=null||FollowIdentity(pin,out box)!="visual")throw new InvalidOperationException("binding");
        return new FlashCamera(hwnd,cancel,useDirect);
    }
}

sealed partial class FlashCamera: IDisposable {
    internal int Width,Height,Skipped,Arrivals;
    internal int BeforeCopy,MapMisses,Replaced;
    internal double CopyMs,WaitMs;
    internal static double Clock(){return Stopwatch.GetTimestamp()*(1000.0/Stopwatch.Frequency);}
#if WAKE_CAPTURE
    [ComImport,Guid("3628E81B-3CAC-4C60-B7F4-23CE0E0C3356"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface WindowCapture {void CreateForWindow(IntPtr hwnd,ref Guid iid,out IntPtr item);}
    [DllImport("d3d11.dll",PreserveSig=false)]static extern void D3D11CreateDevice(IntPtr adapter,int type,IntPtr software,uint flags,IntPtr levels,uint count,uint sdk,out IntPtr device,out int level,out IntPtr context);
    [DllImport("d3d11.dll",PreserveSig=false)]static extern void CreateDirect3D11DeviceFromDXGIDevice(IntPtr dxgi,out IntPtr native);
    readonly AutoResetEvent changed=new AutoResetEvent(false);
    WaitHandle[] waitFor;CancellationToken waitToken;
    StagingRead direct;
    partial void CheckPixels(IDirect3DSurface surface,Rectangle roi,byte[] bytes,double deadline,CancellationToken token);
    IDirect3DDevice device;Direct3D11CaptureFramePool pool;GraphicsCaptureSession session;GraphicsCaptureItem item;
    Windows.Storage.Streams.Buffer buffer;byte[] pixels;long previous;volatile bool disposed,closed;
    IDirect3DDevice Device(bool useDirect){
        IntPtr d=IntPtr.Zero,ctx=IntPtr.Zero,dx=IntPtr.Zero,win=IntPtr.Zero;
        try{
            int level;D3D11CreateDevice(IntPtr.Zero,1,IntPtr.Zero,32,IntPtr.Zero,0,7,out d,out level,out ctx);
            var iid=new Guid("54EC77FA-1377-44E6-8C32-88FD5F44C84C");
            Marshal.ThrowExceptionForHR(Marshal.QueryInterface(d,ref iid,out dx));
            CreateDirect3D11DeviceFromDXGIDevice(dx,out win);
            if(useDirect)direct=new StagingRead(d,ctx);
            return (IDirect3DDevice)Marshal.GetObjectForIUnknown(win);
        }finally{foreach(var p in new[]{win,dx,ctx,d})if(p!=IntPtr.Zero)Marshal.Release(p);}
    }
    internal FlashCamera(IntPtr hwnd,CancellationToken cancel,bool useDirect){
        try{
            cancel.ThrowIfCancellationRequested();
            if(!GraphicsCaptureSession.IsSupported())throw new NotSupportedException();
            device=Device(useDirect);var factory=(WindowCapture)WindowsRuntimeMarshal.GetActivationFactory(typeof(GraphicsCaptureItem));
            var iid=new Guid("79C3F95B-31F7-4EC2-A464-632EF5D30760");IntPtr ptr;
            cancel.ThrowIfCancellationRequested();
            factory.CreateForWindow(hwnd,ref iid,out ptr);
            try{item=(GraphicsCaptureItem)Marshal.GetObjectForIUnknown(ptr);}finally{Marshal.Release(ptr);}
            Width=item.Size.Width;Height=item.Size.Height;
            if(Width<20||Height<20||Width>8192||Height>8192||(long)Width*Height>18000000)throw new InvalidOperationException("geometry");
            if(!useDirect){pixels=new byte[Width*Height*4];buffer=new Windows.Storage.Streams.Buffer((uint)pixels.Length);}
            cancel.ThrowIfCancellationRequested();
            pool=Direct3D11CaptureFramePool.CreateFreeThreaded(device,DirectXPixelFormat.B8G8R8A8UIntNormalized,2,item.Size);
            session=pool.CreateCaptureSession(item);session.IsCursorCaptureEnabled=false;
            item.Closed+=OnClosed;pool.FrameArrived+=OnFrame;
        }catch{Dispose();throw;}
    }
    // IGraphicsCaptureSession5 (UniversalApiContract v19). Keep earlier Windows SDKs buildable.
    delegate int IntervalGet(IntPtr session,out long ticks);
    delegate int IntervalSet(IntPtr session,long ticks);
    internal double RequestInterval(){
        var unk=Marshal.GetIUnknownForObject(session);IntPtr control=IntPtr.Zero;
        try{
            var iid=new Guid("67c0ea62-1f85-5061-925a-239be0ac09cb");
            Marshal.ThrowExceptionForHR(Marshal.QueryInterface(unk,ref iid,out control));
            IntPtr api=Marshal.ReadIntPtr(control);
            var get=(IntervalGet)Marshal.GetDelegateForFunctionPointer(Marshal.ReadIntPtr(api,6*IntPtr.Size),typeof(IntervalGet));
            var set=(IntervalSet)Marshal.GetDelegateForFunctionPointer(Marshal.ReadIntPtr(api,7*IntPtr.Size),typeof(IntervalSet));
            Marshal.ThrowExceptionForHR(set(control,4*TimeSpan.TicksPerMillisecond));
            long value;Marshal.ThrowExceptionForHR(get(control,out value));
            if(value<=0||value>TimeSpan.TicksPerSecond)throw new NotSupportedException();
            return value/(double)TimeSpan.TicksPerMillisecond;
        }finally{if(control!=IntPtr.Zero)Marshal.Release(control);Marshal.Release(unk);}
    }
    internal void Start(){session.StartCapture();}
    void Signal(){if(disposed)return;try{changed.Set();}catch(ObjectDisposedException){}}
    void OnClosed(GraphicsCaptureItem sender,object ignored){closed=true;Signal();}
    void OnFrame(Direct3D11CaptureFramePool sender,object ignored){Interlocked.Increment(ref Arrivals);Signal();}
    static SoftwareBitmap Copy(IDirect3DSurface source,CancellationToken cancel){
        var op=SoftwareBitmap.CreateCopyFromSurfaceAsync(source);
        var promise=new TaskCompletionSource<SoftwareBitmap>(TaskCreationOptions.RunContinuationsAsynchronously);
        op.Completed=(job,state)=>{
            try{var value=job.GetResults();if(!promise.TrySetResult(value))value.Dispose();}
            catch(Exception err){promise.TrySetException(err);}
        };
        try{
            if(!promise.Task.Wait(350,cancel))throw new TimeoutException();
        }catch{
            if(promise.TrySetCanceled())op.Cancel();
            else if(promise.Task.Status==TaskStatus.RanToCompletion)promise.Task.Result.Dispose();
            throw;
        }
        return promise.Task.GetAwaiter().GetResult();
    }
    internal byte[] Take(int wait,double deadline,CancellationToken token,Rectangle roi,out double acquired,out double source){
        return (byte[])TakeRegion(wait,deadline,token,roi,out acquired,out source,false);
    }
    internal Array TakeRegion(int wait,double deadline,CancellationToken token,Rectangle roi,out double acquired,out double source,bool ownPixels,double earliest=-1){
        acquired=source=0;
        // Each camera is drained by a single reader. The token owns its handle.
        if(waitFor==null||waitToken!=token){waitFor=new[]{changed,token.WaitHandle};waitToken=token;}
        double begin=Clock();int ready=WaitHandle.WaitAny(waitFor,wait);WaitMs+=Clock()-begin;
        if(ready!=0)return null;
        token.ThrowIfCancellationRequested();if(Clock()>=deadline)return null;
        if(closed)throw new InvalidOperationException("binding");
        var frame=pool.TryGetNextFrame();if(frame==null)return null;
        try{
            var later=pool.TryGetNextFrame();if(later!=null){frame.Dispose();frame=later;Skipped++;Replaced++;}
            acquired=Clock();long sequence=frame.SystemRelativeTime.Ticks;source=sequence/10000.0;
            if(frame.ContentSize.Width!=Width||frame.ContentSize.Height!=Height)throw new InvalidOperationException("geometry");
            if(sequence<=previous||source-acquired>50||acquired-source>120){Skipped++;BeforeCopy++;return null;}
            // Reject pre-action, pre-handoff and late frames before submitting a GPU readback.
            if(earliest>=0&&(source<earliest||source>acquired+2||acquired-source>80)){Skipped++;BeforeCopy++;return null;}
            previous=sequence;token.ThrowIfCancellationRequested();
            if(earliest>=0)deadline=Math.Min(deadline,source+80);
            if(Clock()>=deadline){Skipped++;BeforeCopy++;return null;}
            if(direct!=null){
                double copyAt=Clock();
                try{
                    var raw=direct.ReadRegion(frame.Surface,roi,deadline,token,true,ownPixels);
                    if(raw==null){Skipped++;MapMisses++;return null;}
                    if(!ownPixels)CheckPixels(frame.Surface,roi,(byte[])raw,deadline,token);
                    return raw;
                }finally{CopyMs+=Clock()-copyAt;}
            }
            using(var bitmap=Copy(frame.Surface,token)){
                if(bitmap.BitmapPixelFormat!=BitmapPixelFormat.Bgra8||bitmap.PixelWidth!=Width||bitmap.PixelHeight!=Height)throw new InvalidOperationException("geometry");
                bitmap.CopyToBuffer(buffer);using(var reader=DataReader.FromBuffer(buffer))reader.ReadBytes(pixels);
            }
            token.ThrowIfCancellationRequested();return pixels;
        }finally{frame.Dispose();}
    }
    public void Dispose(){
        if(disposed)return;disposed=true;
        try{if(pool!=null)pool.FrameArrived-=OnFrame;}catch{}
        try{if(item!=null)item.Closed-=OnClosed;}catch{}
        try{if(session!=null)session.Dispose();}
        finally{
            try{if(pool!=null)pool.Dispose();}
            finally{
                try{if(direct!=null)direct.Dispose();if(device!=null)device.Dispose();}
                finally{changed.Dispose();}
            }
        }
    }
#else
    internal FlashCamera(IntPtr hwnd,CancellationToken cancel,bool useDirect){throw new NotSupportedException();}
    internal Array TakeRegion(int wait,double deadline,CancellationToken token,Rectangle roi,out double acquired,out double source,bool ownPixels,double earliest=-1){throw new NotSupportedException();}
    internal double RequestInterval(){throw new NotSupportedException();}
    internal void Start(){throw new NotSupportedException();}
    internal byte[] Take(int wait,double deadline,CancellationToken token,Rectangle roi,out double acquired,out double source){throw new NotSupportedException();}
    public void Dispose(){}
#endif
}
