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
    internal readonly Durations graphicsWait=new Durations(),graphicsCopy=new Durations(),graphicsAge=new Durations();
    internal int preCopyDrops,readbackMisses,replacedFrames,lateGraphics,graphicsTimeouts;
    internal int budgetCuts,budgetFallbacks;
    internal readonly Durations printMs=new Durations();
    internal int scratchReuses;
    internal int? readerStartMs;internal int readerTimeouts;
    internal readonly Durations readerTime=new Durations(),readerPaint=new Durations();
    object ReaderStats(){
        if(CaptureMode!="isolated")return null;
        return new{startMs=readerStartMs,roundTripMs=readerTime.Describe(),paintAndCopyUs=readerPaint.Describe(),timeouts=readerTimeouts};
    }
    internal readonly Durations reviewCapture=new Durations(),firstAfterInput=new Durations();
    internal int? stageSetupMs,handoffReadMs;
    internal int actionFences,lastWaitMs,lastCopyMs,lastPrintMs;
    internal string lastSurface;
    internal object SourceInterval(){
        if(lastSurface==null)return null;
        return new{frameSource=lastSurface,waitMs=lastWaitMs,copyMs=lastCopyMs,standardMs=lastPrintMs};
    }
    internal static int ElapsedMs(double ms){return (int)Math.Min(Int32.MaxValue,Math.Max(0,Math.Round(ms)));}
    internal object CaptureDetail(){if(SourceName=="caller")return null;return new{waitMs=graphicsWait.Describe(),copyMs=graphicsCopy.Describe(),ageMs=graphicsAge.Describe(),
        standardMs=printMs.Describe(),isolated=ReaderStats(),scratchReuses,stageSetupMs,handoffReadMs,reviewCaptureMs=reviewCapture.Describe(),
        actionFences,firstAfterInputMs=firstAfterInput.Describe(),beforeCopy=preCopyDrops,mapMisses=readbackMisses,replaced=replacedFrames,late=lateGraphics,timeouts=graphicsTimeouts,budgetCuts,budgetFallbacks};}
    internal string CaptureLabel {get{return CaptureMode=="isolated"?"独立窗口绘制进程（超时停止）":CaptureMode=="graphics"?"快速窗口帧（不可用即停）":CaptureMode=="auto"?"自动选择当前窗口的快速帧或标准帧":"标准窗口帧";}}
}

// One selected HWND, a fixed client rectangle, and a lifetime no longer than a
// reviewed stage. WGC is never opened during listing, calibration or preflight.
sealed class ProgramCapture : IDisposable {
    readonly Surface app;readonly ProgramMachine machine;readonly Func<bool> current;
    readonly CancellationTokenSource stop=new CancellationTokenSource();
    FlashCamera camera;Surface.FollowPin pin;Rectangle roi;int misses,checks;bool tried,compared;double sampleMs,initialMs,printMean,printSpread;int slowWindows;
    double afterInput=-1;
    WindowReader reader;
    bool Isolated {get{return machine.CaptureMode=="isolated";}}
    CanvasPixels ReadIsolated(int cap){
        Check();machine.SourceName="isolated";
        try{
            if(reader==null){
                double begin=FlashCamera.Clock();
                try{reader=new WindowReader(app,machine.Seed,Check,Math.Min(2000,Math.Max(machine.Gap,800)));}
                finally{machine.readerStartMs=ProgramMachine.ElapsedMs(FlashCamera.Clock()-begin);}
            }
            double started=FlashCamera.Clock();
            int paint;var frame=reader.Read(Math.Min(cap,machine.Millis-machine.Elapsed),out paint);
            Check();machine.lastSurface="isolated";machine.lastPrintMs=ProgramMachine.ElapsedMs(paint/1000.0);
            lastTaken=FlashCamera.Clock();machine.readerTime.Note(ProgramMachine.ElapsedMs(lastTaken-started));
            machine.readerPaint.Note(paint);return frame;
        }catch(ProgramMachine.Fault e){
            if(e.Code=="reader-timeout")machine.readerTimeouts++;machine.SourceNote=e.Code;throw;
        }
        catch(System.IO.IOException){machine.SourceNote="reader-io";throw new ProgramMachine.Fault(machine.SourceNote);}
        catch(System.ComponentModel.Win32Exception){machine.SourceNote="reader-unavailable";throw new ProgramMachine.Fault(machine.SourceNote);}
    }
    internal void Fence(){afterInput=lastTaken=FlashCamera.Clock();machine.actionFences++;}
    internal CanvasPixels Entry(){
        Check();var image=Isolated?ReadIsolated(machine.Gap):app.CanvasRead();Check();
        if(image.Age>machine.Gap)throw new ProgramMachine.Fault("stale");
        return image;
    }
    internal CanvasPixels Review(){
        Check();double start=FlashCamera.Clock();
        var image=Isolated?ReadIsolated(Math.Min(190,machine.Gap)):app.CanvasRead(); // Always a new acquisition.
        Check();machine.reviewCapture.Note(ProgramMachine.ElapsedMs(FlashCamera.Clock()-start));
        if(image.Age>190)throw new ProgramMachine.Fault("stale");
        return image;
    }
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
    Bitmap scratch;
    CanvasPixels Print(){
        Check();double start=FlashCamera.Clock();bool reuse=scratch!=null;
        var v=app.CanvasRead(ref scratch);Check();lastTaken=FlashCamera.Clock();
        machine.lastSurface="print";machine.lastPrintMs=ProgramMachine.ElapsedMs(lastTaken-start);
        double elapsed=lastTaken-start;
        printSpread=printMean==0?0:.75*printSpread+.25*Math.Abs(elapsed-printMean);
        printMean=printMean==0?elapsed:.75*printMean+.25*elapsed;
        machine.printMs.Note(machine.lastPrintMs);
        if(reuse)machine.scratchReuses++;machine.PrintReads++;return v;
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
    CanvasPixels Copy(byte[] bytes,long taken){
        if(roi.Width<=1280&&roi.Height<=900)return new CanvasPixels(bytes,roi.Width,roi.Height,taken);
        if(bytes.Length!=roi.Width*roi.Height*4)throw new ProgramMachine.Fault("resize");
        var pinning=GCHandle.Alloc(bytes,GCHandleType.Pinned);
        try{
            using(var src=new Bitmap(roi.Width,roi.Height,roi.Width*4,System.Drawing.Imaging.PixelFormat.Format32bppRgb,pinning.AddrOfPinnedObject()))
                return new CanvasPixels(src,taken);
        }finally{pinning.Free();}
    }
    double lastTaken;
    internal CanvasPixels Read(){
        machine.lastWaitMs=machine.lastCopyMs=machine.lastPrintMs=0;machine.lastSurface=null;
        var image=Next();Check();
        if(image.Age>Math.Min(machine.Gap,machine.Limit==0?machine.Gap:320))throw new ProgramMachine.Fault("stale");
        if(afterInput>=0){
            machine.firstAfterInput.Note(ProgramMachine.ElapsedMs(FlashCamera.Clock()-afterInput));afterInput=-1;
        }
        return image;
    }
    CanvasPixels Next(){
        Check();if(Isolated)return ReadIsolated(machine.ReadRemaining);
        if(!tried)Start();if(camera==null)return Print();
        double requested=FlashCamera.Clock();
        // Only observations can use a newer frame that arrived during analysis.
        // Receipts, delayed frames, entry, finish and handoff start after the barrier.
        double earliest=machine.AllowAhead&&afterInput<0&&!machine.Pending&&machine.Purpose!="ack"&&machine.Frames>0
            ?Math.Max(requested-Math.Min(24,machine.Tick*2),lastTaken+machine.Tick):requested;
        int remaining=Math.Min(machine.Millis-machine.Elapsed,machine.ReadRemaining);
        if(remaining<=0)throw new ProgramMachine.Fault("gap");
        int wait=Math.Min(remaining,Math.Min(machine.Gap/2,compared?Math.Max(12,Math.Min(48,machine.Tick*2)):140));
        // Auto may need a fresh standard read (also mandatory on first use).
        // Reserve its observed cost inside the current frame deadline.
        if(machine.CaptureMode=="auto"){
            int reserve=Math.Max(1,(int)Math.Ceiling(printMean+2*printSpread));
            if(remaining-reserve<wait){
                machine.budgetCuts++;wait=remaining-reserve;
                if(wait<=0){machine.budgetFallbacks++;return Print();}
            }
        }
        double until=requested+wait;
        var probe=camera;double waitAt=probe.WaitMs,copyAt=probe.CopyMs;
        try{return GraphicsRead(requested,earliest,until);}finally{
            machine.lastWaitMs=ProgramMachine.ElapsedMs(probe.WaitMs-waitAt);
            machine.lastCopyMs=ProgramMachine.ElapsedMs(probe.CopyMs-copyAt);
            machine.graphicsWait.Note(machine.lastWaitMs);machine.graphicsCopy.Note(machine.lastCopyMs);
            machine.preCopyDrops=probe.BeforeCopy;machine.readbackMisses=probe.MapMisses;machine.replacedFrames=probe.Replaced;
        }
    }
    CanvasPixels GraphicsRead(double requested,double earliest,double until){
        while(FlashCamera.Clock()<until){
            Check();double acquired,source;Array buffer;
            try{buffer=camera.TakeRegion(Math.Min(4,Math.Max(0,(int)Math.Ceiling(until-FlashCamera.Clock()))),until,stop.Token,roi,out acquired,out source,roi.Width<=1280&&roi.Height<=900,earliest);}
            catch(COMException){if(compared)machine.SourceSwitches++;Retire("device");return Print();}
            Check();if(buffer==null)continue;
            if(source<earliest||source>acquired+2||FlashCamera.Clock()-source>80){machine.Discarded++;machine.lateGraphics++;continue;}
            if(roi!=app.FlashBounds(pin,camera.Width,camera.Height))throw new ProgramMachine.Fault("resize");
            var owned=buffer as int[];
            long taken=(long)(Math.Min(source,acquired)*(System.Diagnostics.Stopwatch.Frequency/1000.0));
            var v=owned!=null?new CanvasPixels(owned,roi.Width,roi.Height,taken):Copy((byte[])buffer,taken);
            Check();double age=FlashCamera.Clock()-source;
            if(age>80){machine.Discarded++;machine.lateGraphics++;continue;}
            machine.graphicsAge.Note(ProgramMachine.ElapsedMs(age));
            if(owned!=null)machine.OwnedReads++;lastTaken=source;
            if(!compared){
                double t=FlashCamera.Clock();var reference=Print();initialMs=FlashCamera.Clock()-t;machine.CheckImage(reference);
                if(!reference.SameSize(v)||reference.Change(v,new Rectangle(0,0,v.Width,v.Height))>.025||
                   machine.Anchor!=null&&reference.Change(v,machine.Zones[machine.Anchor])>.005){
                    Retire("mismatch");return reference;
                }
                compared=true;machine.SourceSwitches++;machine.SourceName="graphics";return reference;
            }
            misses=0;machine.GraphicsReads++;machine.lastSurface="graphics";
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
        Check();machine.graphicsTimeouts++;
        if(machine.ReadRemaining<=0)throw new ProgramMachine.Fault("gap");
        if(++misses>=2||!compared||machine.CaptureMode=="graphics"){
            if(compared)machine.SourceSwitches++;Retire("timeout");
        }
        return Print();
    }
    public void Dispose(){
        stop.Cancel();try{if(camera!=null){machine.Discarded+=camera.Skipped;camera.Dispose();camera=null;}}finally{
            try{if(scratch!=null){scratch.Dispose();scratch=null;}}finally{
                try{if(reader!=null){reader.Dispose();reader=null;}}finally{stop.Dispose();}
            }
        }
    }
}
