using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.IO.MemoryMappedFiles;
using System.Runtime.InteropServices;
using System.Threading;

sealed partial class Surface {
    // Same-size frames paint into the mapped BGRX slot. The receiving process
    // still takes its own snapshot before issuing another paint request.
    internal long PaintReader(ref Bitmap scratch,IntPtr slot,int width,int height,int cw,int ch){
        CheckReaderSize(cw,ch);
        if(width==cw&&height==ch){
            if(scratch==null)scratch=new Bitmap(width,height,checked(width*4),PixelFormat.Format32bppRgb,slot);
            Tie();long taken=PaintStory(ref scratch);Tie();CheckReaderSize(cw,ch);
            return taken;
        }
        var frame=CanvasRead(ref scratch);CheckReaderSize(cw,ch);
        if(frame.Width!=width||frame.Height!=height||frame.ClientWidth!=cw||frame.ClientHeight!=ch)
            throw new InvalidOperationException("binding");
        Marshal.Copy(frame.ColorData,0,slot,frame.ColorData.Length);return frame.Taken;
    }
    internal void CheckReaderSize(int width,int height){
        Rect r;if(!ActiveCanvas||!GetClientRect(hwnd,out r)||r.w!=width||r.h!=height)
            throw new ProgramMachine.Fault("reader-binding");
    }
    internal void WriteReaderBinding(BinaryWriter output){
        Check();output.Write(hwnd.ToInt64());output.Write(pid);output.Write(Tie());
    }
    internal static Surface ReadReaderBinding(BinaryReader input){
        var handle=new IntPtr(input.ReadInt64());int owner=input.ReadInt32();string expected=input.ReadString();
        var app=new Surface(handle,owner,Title(handle));app.Check();app.Pin();
        if(!app.ActiveCanvas||app.Tie()!=expected)throw new InvalidOperationException("binding");
        return app;
    }
}

// One private, unnamed mapping per window and stage. Only the newly created
// reader gets duplicate kernel handles; window identity never enters argv.
sealed class WindowReader : IDisposable {
    const int Header=32,Request=0,Answer=4,Captured=8,State=16,PaintUs=20;
    const uint Sync=0x100000,WriteMap=2;
    [DllImport("kernel32.dll",SetLastError=true)]static extern bool DuplicateHandle(IntPtr owner,IntPtr source,IntPtr target,out IntPtr copy,uint access,bool inherit,uint options);
    [DllImport("kernel32.dll")]static extern IntPtr MapViewOfFile(IntPtr file,uint mode,uint hi,uint lo,UIntPtr length);
    [DllImport("kernel32.dll")]static extern bool UnmapViewOfFile(IntPtr address);
    [DllImport("kernel32.dll")]static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll")]static extern uint WaitForSingleObject(IntPtr handle,uint ms);
    [DllImport("kernel32.dll")]static extern bool SetEvent(IntPtr handle);
    static int Capacity(int w,int h){
        if(w<20||h<20||w>1280||h>900)throw new InvalidDataException();
        return checked(Header+4*w*h);
    }
    static void CopyHandle(BinaryWriter output,Process parent,Process child,IntPtr handle,uint access){
        IntPtr copy;
        if(!DuplicateHandle(parent.Handle,handle,child.Handle,out copy,access,false,0))throw new IOException("reader-handle");
        output.Write(copy.ToInt64());
    }
    static IntPtr Handle(BinaryReader r){return new IntPtr(r.ReadInt64());}
    internal static void Serve(){
        // Never enumerate the desktop or accept subsequent window changes.
        try{
            if(!Console.IsInputRedirected)return;
            using(var reader=new BinaryReader(Console.OpenStandardInput())){
                var parent=Handle(reader);var work=Handle(reader);var ready=Handle(reader);var file=Handle(reader);
                if(WaitForSingleObject(parent,0)!=258)return;
                var watcher=new Thread(()=>{WaitForSingleObject(parent,UInt32.MaxValue);Environment.Exit(0);}){IsBackground=true};
                watcher.Start();
                int width=reader.ReadInt32(),height=reader.ReadInt32(),cw=reader.ReadInt32(),ch=reader.ReadInt32();
                int bytes=Capacity(width,height);
                var app=Surface.ReadReaderBinding(reader);
                IntPtr buffer=MapViewOfFile(file,WriteMap,0,0,(UIntPtr)(uint)bytes);
                if(buffer==IntPtr.Zero)return;
                Bitmap scratch=null;
                try{
                    Marshal.WriteInt32(buffer,State,1);if(!SetEvent(ready))return;
                    for(int next=1;next>0;next++){
                        if(WaitForSingleObject(work,UInt32.MaxValue)!=0||Marshal.ReadInt32(buffer,Request)!=next)return;
                        long start=Stopwatch.GetTimestamp();
                        long taken=app.PaintReader(ref scratch,IntPtr.Add(buffer,Header),width,height,cw,ch);
                        Marshal.WriteInt64(buffer,Captured,taken);
                        Marshal.WriteInt32(buffer,PaintUs,(int)Math.Min(Int32.MaxValue,(Stopwatch.GetTimestamp()-start)*1000000.0/Stopwatch.Frequency));
                        Thread.MemoryBarrier();Marshal.WriteInt32(buffer,Answer,next);
                        if(!SetEvent(ready))return;
                    }
                }catch{Marshal.WriteInt32(buffer,State,-1);SetEvent(ready);}
                finally{
                    if(scratch!=null)scratch.Dispose();UnmapViewOfFile(buffer);
                    CloseHandle(file);CloseHandle(work);CloseHandle(ready);
                }
            }
        }catch{Environment.ExitCode=2;}
    }
    readonly Surface app;readonly CanvasPixels seed;readonly Action check;
    readonly AutoResetEvent request=new AutoResetEvent(false),ready=new AutoResetEvent(false);
    MemoryMappedFile file;MemoryMappedViewAccessor memory;Process child;int sequence;bool closed;
    internal WindowReader(Surface window,CanvasPixels calibration,Action validate,int bootMs){
        app=window;seed=calibration;check=validate;
        try{
            check();int capacity=Capacity(seed.Width,seed.Height);
            file=MemoryMappedFile.CreateNew(null,capacity);memory=file.CreateViewAccessor(0,capacity);
            double deadline=FlashCamera.Clock()+bootMs;
            using(var parent=Process.GetCurrentProcess()){
                var start=new ProcessStartInfo(parent.MainModule.FileName,"--window-reader"){
                    CreateNoWindow=true,UseShellExecute=false,RedirectStandardInput=true,RedirectStandardOutput=true};
                child=Process.Start(start);
                if(child==null)throw new IOException("reader-start");
                using(var output=new BinaryWriter(child.StandardInput.BaseStream,System.Text.Encoding.UTF8,true)){
                    CopyHandle(output,parent,child,parent.Handle,Sync);
                    CopyHandle(output,parent,child,request.SafeWaitHandle.DangerousGetHandle(),Sync);
                    CopyHandle(output,parent,child,ready.SafeWaitHandle.DangerousGetHandle(),2);
                    CopyHandle(output,parent,child,file.SafeMemoryMappedFileHandle.DangerousGetHandle(),WriteMap);
                    output.Write(seed.Width);output.Write(seed.Height);
                    output.Write(seed.ClientWidth);output.Write(seed.ClientHeight);app.WriteReaderBinding(output);
                }
                child.StandardInput.Close();
            }
            Await(deadline);
        }catch{Dispose();throw;}
    }
    void Await(double deadline){
        while(true){
            check();double left=deadline-FlashCamera.Clock();
            if(left<=0)throw new ProgramMachine.Fault("reader-timeout");
            if(ready.WaitOne(Math.Min(8,(int)Math.Ceiling(left))))break;
            if(child.HasExited)throw new ProgramMachine.Fault("reader-lost");
        }
        check();
        if(FlashCamera.Clock()>deadline)throw new ProgramMachine.Fault("reader-timeout");
        if(memory.ReadInt32(State)!=1)throw new ProgramMachine.Fault("reader-binding");
    }
    internal CanvasPixels Read(int budget,out int paintUs){
        if(closed||budget<1||sequence==Int32.MaxValue)throw new ProgramMachine.Fault("reader-timeout");
        long start=Stopwatch.GetTimestamp();double deadline=FlashCamera.Clock()+budget;
        check();app.Tie();app.CheckReaderSize(seed.ClientWidth,seed.ClientHeight);
        if(FlashCamera.Clock()>=deadline)throw new ProgramMachine.Fault("reader-timeout");
        memory.Write(Request,++sequence);request.Set();Await(deadline);
        if(memory.ReadInt32(Answer)!=sequence)throw new ProgramMachine.Fault("reader-order");
        long taken=memory.ReadInt64(Captured);paintUs=memory.ReadInt32(PaintUs);
        if(taken<start||taken>Stopwatch.GetTimestamp())throw new ProgramMachine.Fault("reader-time");
        // No other request may start until this private snapshot is complete.
        int[] pixels=new int[checked(seed.Width*seed.Height)];
        if(memory.ReadArray<int>(Header,pixels,0,pixels.Length)!=pixels.Length||memory.ReadInt32(Answer)!=sequence)
            throw new ProgramMachine.Fault("reader-order");
        check();app.Tie();app.CheckReaderSize(seed.ClientWidth,seed.ClientHeight);
        if(FlashCamera.Clock()>deadline)throw new ProgramMachine.Fault("reader-timeout");
        return new CanvasPixels(pixels,seed,taken);
    }
    public void Dispose(){
        if(closed)return;closed=true;
        try{
            if(child!=null){
                try{if(memory!=null){memory.Write(Request,-1);request.Set();}}catch{}
                try{if(!child.WaitForExit(12)){child.Kill();child.WaitForExit(100);}}catch(InvalidOperationException){}
                finally{child.Dispose();}
            }
        }finally{
            if(memory!=null)memory.Dispose();if(file!=null)file.Dispose();
            request.Dispose();ready.Dispose();
        }
    }
}
