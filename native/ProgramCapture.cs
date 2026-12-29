using System;
using System.Drawing;
using System.Threading;
using System.Runtime.InteropServices;

sealed partial class Surface {
    internal FollowPin ProgramPin(CanvasPixels seed){
        Tie();return new FollowPin{processBirth=Birth(this).ToString(),width=seed.ClientWidth,height=seed.ClientHeight};
    }
}

sealed partial class ProgramMachine {
    internal string CaptureMode="print";
    internal string SourceName="caller";internal int GraphicsReads,PrintReads,Discarded,SourceSwitches,OwnedReads;
    internal string SourceNote;
    internal string CaptureLabel {get{return CaptureMode=="graphics"?"快速窗口帧（不可用即停）":CaptureMode=="auto"?"自动选择当前窗口的快速帧或标准帧":"标准窗口帧";}}
}

// One selected HWND, a fixed client rectangle, and a lifetime no longer than a
// reviewed stage. WGC is never opened during listing, calibration or preflight.
sealed class ProgramCapture : IDisposable {
    readonly Surface app;readonly ProgramMachine machine;readonly Func<bool> current;
    readonly CancellationTokenSource stop=new CancellationTokenSource();
    FlashCamera camera;Surface.FollowPin pin;Rectangle roi;int misses,checks;bool tried,compared;double sampleMs,initialMs;int slowWindows;
    internal void Fence(){lastTaken=FlashCamera.Clock();}
    internal ProgramCapture(Surface window,ProgramMachine m,Func<bool> valid){
        app=window;machine=m;current=valid;machine.SourceName="print";
    }
    void Check(){
        if(!current()||machine.Elapsed>=machine.Millis||stop.IsCancellationRequested)throw new OperationCanceledException();
    }
    void Retire(string reason){
        if(camera!=null){machine.Discarded+=camera.Skipped;camera.Dispose();camera=null;}
        machine.SourceNote=reason;machine.SourceName="print";
        if(machine.CaptureMode=="graphics")throw new ProgramMachine.Fault("capture-"+reason);
    }
    CanvasPixels Print(){
        Check();var v=app.CanvasRead();Check();lastTaken=FlashCamera.Clock();machine.PrintReads++;return v;
    }
    void Start(){
        tried=true;var seed=machine.Seed;
        if(machine.CaptureMode=="print")return;
        if(seed.ClientWidth*(long)seed.ClientHeight>9000000){Retire("scale");return;}
        pin=app.ProgramPin(seed);Check();
        try{
            camera=app.OpenCamera(pin,stop.Token,true);Check();
            roi=app.FlashBounds(pin,camera.Width,camera.Height);Check();camera.Start();
        }catch(Exception e){
            if(e is OperationCanceledException||e is InvalidOperationException)throw;
            if(!(e is COMException||e is NotSupportedException||e is TypeLoadException||e is EntryPointNotFoundException||e is DllNotFoundException||e is System.IO.FileNotFoundException||e is UnauthorizedAccessException))throw;
            Retire("unavailable");
        }
    }
    CanvasPixels Copy(byte[] bytes){
        if(roi.Width<=1280&&roi.Height<=900)return new CanvasPixels(bytes,roi.Width,roi.Height);
        if(bytes.Length!=roi.Width*roi.Height*4)throw new ProgramMachine.Fault("resize");
        var pinning=GCHandle.Alloc(bytes,GCHandleType.Pinned);
        try{
            using(var src=new Bitmap(roi.Width,roi.Height,roi.Width*4,System.Drawing.Imaging.PixelFormat.Format32bppRgb,pinning.AddrOfPinnedObject()))
                return new CanvasPixels(src);
        }finally{pinning.Free();}
    }
    double lastTaken;
    internal CanvasPixels Read(){
        Check();if(!tried)Start();if(camera==null)return Print();
        double requested=FlashCamera.Clock();
        // Only observations can use a newer frame that arrived during analysis.
        // Receipts, delayed frames, entry, finish and handoff start after the barrier.
        double earliest=machine.CanUseAhead&&machine.Purpose!="ack"&&machine.Frames>0
            ?Math.Max(requested-Math.Min(24,machine.Tick*2),lastTaken+machine.Tick):requested;
        double until=requested+Math.Min(machine.Millis-machine.Elapsed,Math.Min(machine.Gap/2,compared?Math.Max(12,Math.Min(48,machine.Tick*2)):140));
        while(FlashCamera.Clock()<until){
            Check();double acquired,source;Array buffer;
            try{buffer=camera.TakeRegion(4,until,stop.Token,roi,out acquired,out source,roi.Width<=1280&&roi.Height<=900);}
            catch(COMException){Retire("device");return Print();}
            Check();if(buffer==null)continue;
            if(source<earliest||source>acquired+2||FlashCamera.Clock()-source>80){machine.Discarded++;continue;}
            if(roi!=app.FlashBounds(pin,camera.Width,camera.Height))throw new ProgramMachine.Fault("resize");
            var owned=buffer as int[];
            var v=owned!=null?new CanvasPixels(owned,roi.Width,roi.Height):Copy((byte[])buffer);
            if(owned!=null)machine.OwnedReads++;Check();lastTaken=source;
            if(!compared){
                double t=FlashCamera.Clock();var reference=Print();initialMs=FlashCamera.Clock()-t;machine.CheckImage(reference);
                if(!reference.SameSize(v)||reference.Change(v,new Rectangle(0,0,v.Width,v.Height))>.025||
                   machine.Anchor!=null&&reference.Change(v,machine.Zones[machine.Anchor])>.005){
                    Retire("mismatch");return reference;
                }
                compared=true;machine.SourceSwitches++;machine.SourceName="graphics";return reference;
            }
            misses=0;machine.GraphicsReads++;
            if(machine.CaptureMode=="auto"){
                checks++;sampleMs+=FlashCamera.Clock()-requested;
                if(checks==8){
                    slowWindows=sampleMs/checks>Math.Max(16,initialMs*1.35)?slowWindows+1:0;
                    checks=0;sampleMs=0;
                    if(slowWindows>=2){machine.SourceSwitches++;Retire("slower");}
                }
            }
            return v;
        }
        Check();if(++misses>=2||!compared||machine.CaptureMode=="graphics"){
            if(compared)machine.SourceSwitches++;Retire("timeout");
        }
        return Print();
    }
    public void Dispose(){
        stop.Cancel();try{if(camera!=null){machine.Discarded+=camera.Skipped;camera.Dispose();camera=null;}}finally{stop.Dispose();}
    }
}
