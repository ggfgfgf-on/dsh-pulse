// x64, .NET Framework. No audio device is opened until this child is explicitly started.
using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

[ComImport,Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class DeviceEnumerator {}
[ComImport,Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface Devices {
    void Enum(int flow, int state, out IntPtr list);
    void Default(int flow, int role, out Device endpoint);
}
[ComImport,Guid("D666063F-1587-4E43-81F1-B948E807363F"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface Device {
    void Activate(ref Guid cls, int context, IntPtr options, [MarshalAs(UnmanagedType.IUnknown)] out object client);
    void Properties(int mode,out IntPtr store);
    void Id([MarshalAs(UnmanagedType.LPWStr)] out string id);
}
[ComImport,Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface Client {
    void Initialize(int mode,uint flags,long duration,long period,ref Wave format,IntPtr session);
    void Size(out uint count);
    void Latency(out long value);
    void Padding(out uint value);
    void Supported(int mode,IntPtr format,IntPtr alternative);
    void Format(out IntPtr format);
    void Period(out long normal,out long min);
    void Start(); void Stop(); void Reset(); void SetEventHandle(IntPtr handle);
    void Service(ref Guid cls,[MarshalAs(UnmanagedType.IUnknown)] out object service);
}
[ComImport,Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface Capture {
    [PreserveSig] int Get(out IntPtr buffer,out uint count,out uint flags,out ulong pos,out ulong time);
    void Release(uint count); void Pending(out uint count);
}
[ComImport,Guid("72A22D78-CDE4-431D-B8CC-843A71199B6D"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface Operation { void Result(out int result,[MarshalAs(UnmanagedType.IUnknown)] out object activated); }
[ComVisible(true),Guid("41D949AB-9862-444A-80F6-C261334DA5EB"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface Completion { [PreserveSig] int ActivateCompleted(Operation operation); }
// ActivateAudioInterfaceAsync dispatches completion to a different MTA thread.
[ComVisible(true),Guid("94EA2B94-E9CC-49E0-C0FF-EE64CA8F5B90"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface Agile {}
[ComVisible(true),ClassInterface(ClassInterfaceType.None)]
public class Ready : Completion, Agile {
    public readonly ManualResetEvent done=new ManualResetEvent(false);
    public object client; public int result;
    public int ActivateCompleted(Operation operation){
        try{operation.Result(out result,out client);}
        catch(Exception e){result=e.HResult;}finally{done.Set();}
        return 0;
    }
}
[StructLayout(LayoutKind.Sequential, Pack=2)]
struct Wave {
    public ushort type, channels; public uint hz,bytes; public ushort stride,bits,extra;
    public static Wave Pcm(){return new Wave{type=1,channels=2,hz=48000,bytes=192000,stride=4,bits=16};}
}
[StructLayout(LayoutKind.Explicit,Size=24)]
struct Prop { [FieldOffset(0)]public ushort type; [FieldOffset(8)]public int size; [FieldOffset(16)]public IntPtr data; }

static class PulseCapture {
    [DllImport("Mmdevapi.dll",ExactSpelling=true,CharSet=CharSet.Unicode)]
    static extern int ActivateAudioInterfaceAsync(string path,ref Guid iid,ref Prop options,Completion handler,out Operation operation);
    static long Clock(){return (long)(Stopwatch.GetTimestamp()*(10000000.0/Stopwatch.Frequency));}
    static string phase="initial";
    internal static Client ForProcess(int pid,Func<bool> keep=null){
        var iid=typeof(Client).GUID;var callback=new Ready();Operation op;
        // AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK, target pid, INCLUDE_TARGET_PROCESS_TREE.
        var options=new Prop{type=65,size=12,data=Marshal.AllocCoTaskMem(12)};
        try {
            Marshal.Copy(new int[]{1,pid,0},0,options.data,3);
            phase="activate";
            int hr=ActivateAudioInterfaceAsync(@"VAD\Process_Loopback",ref iid,ref options,callback,out op);
            Marshal.ThrowExceptionForHR(hr);
            var activation=Stopwatch.StartNew();
            while(!callback.done.WaitOne(25)){
                if(keep!=null&&!keep())throw new OperationCanceledException();
                if(activation.ElapsedMilliseconds>=2300)throw new TimeoutException();
            }
            callback.done.Dispose();
            phase="complete";
            GC.KeepAlive(op);Marshal.ThrowExceptionForHR(callback.result);
            return (Client)callback.client;
        } finally { Marshal.FreeCoTaskMem(options.data); GC.KeepAlive(callback); }
    }
#if !PULSE_LIVE_INPUT
    static Device Default(Devices devices,int flow,out string key){
        Device dev;devices.Default(flow,1,out dev);dev.Id(out key);return dev;
    }
    static string Token(string kind,string id){
        using(var hash=System.Security.Cryptography.SHA256.Create()){
            var key=System.Text.Encoding.UTF8.GetBytes(kind+":"+id);
            return BitConverter.ToString(hash.ComputeHash(key)).Replace("-","");
        }
    }
    static bool stopping;
    static void Listen(string[] args){
        string source=args[0];bool app=source=="app";int flow=source=="mic"?1:0;
        if(!app && source!="mic" && source!="mix")throw new ArgumentException();
        Process target=null;Client client;string bound=null;var devices=(Devices)new DeviceEnumerator();
        Guid iid=typeof(Client).GUID;
        if(app){
            int pid=int.Parse(args[1]);if(pid<=0)throw new ArgumentException();
            target=Process.GetProcessById(pid);var stable=target.Handle;
            if(target.HasExited || target.StartTime.ToUniversalTime().Ticks.ToString()!=args[2])throw new InvalidOperationException("binding");
            client=ForProcess(pid);
        } else {
            phase="endpoint";Device device=Default(devices,flow,out bound);
            if(args.Length!=2 || args[1]!=Token(source,bound))throw new InvalidOperationException("device");
            object obj;device.Activate(ref iid,23,IntPtr.Zero,out obj);client=(Client)obj;
        }
        Wave fmt=Wave.Pcm();
        uint flags=flow==0?0x20000u:0u;
        if(!app)flags|=0x88000000u; // shared-mode automatic PCM conversion and SRC quality
        phase="initialize";
        client.Initialize(0,flags,1000000,0,ref fmt,IntPtr.Zero);
        phase="capture-service";
        object service;iid=typeof(Capture).GUID;client.Service(ref iid,out service);var reader=(Capture)service;
        var thread=new Thread(delegate(){Console.ReadLine();Volatile.Write(ref stopping,true);});thread.IsBackground=true;thread.Start();
        var bytes=new byte[19200];var timer=Stopwatch.StartNew();long check=0;int serial=0;
        phase="start";client.Start();
        try {
            Console.WriteLine("ready "+Clock());
            while(!Volatile.Read(ref stopping) && timer.ElapsedMilliseconds<12000){
                if(app && target.HasExited)throw new InvalidOperationException("binding");
                if(!app && timer.ElapsedMilliseconds>=check){
                    string current;var device=Default(devices,flow,out current);Marshal.ReleaseComObject(device);
                    if(current!=bound)throw new InvalidOperationException("device");
                    check=timer.ElapsedMilliseconds+80;
                }
                phase="read";
                uint pending;reader.Pending(out pending);
                if(pending==0){Thread.Sleep(3);continue;}
                IntPtr data;uint n,status;ulong pos,qpc;int hr=reader.Get(out data,out n,out status,out pos,out qpc);
                Marshal.ThrowExceptionForHR(hr);if(hr!=0)continue;
                int size=checked((int)n*4);
                try {
                    if(size<=0 || size>bytes.Length)throw new InvalidDataException();
                    if((status&2)!=0)Array.Clear(bytes,0,size);else Marshal.Copy(data,bytes,0,size);
                } finally {reader.Release(n);}
                // Some loopback drivers deliver a packet just before its QPC end.
                // Defer a sub-5ms lead; never rewrite the timestamp or bridge a gap.
                long end=checked((long)qpc + (long)n*10000000/48000);
                long ahead=end-Clock();
                if(ahead>0 && ahead<50000)Thread.Sleep((int)((ahead+9999)/10000));
                if(!app){
                    phase="endpoint";string current;var selected=Default(devices,flow,out current);
                    Marshal.ReleaseComObject(selected);if(current!=bound)throw new InvalidOperationException("device");
                }else if(target.HasExited)throw new InvalidOperationException("binding");
                // Neither endpoint identifiers nor titles go over this pipe.
                Console.WriteLine("pcm "+qpc+" "+Clock()+" "+status+" "+(++serial)+" "+pos+" "+Convert.ToBase64String(bytes,0,size));
                Array.Clear(bytes,0,size);
            }
        } finally {client.Stop();if(target!=null)target.Dispose();}
    }
    [MTAThread] static int Main(string[] args){
        CultureInfo.CurrentCulture=CultureInfo.InvariantCulture;
        try {
            if(args.Length==2 && args[0]=="pin" && (args[1]=="mic"||args[1]=="mix")){
                string key;var endpoint=Default((Devices)new DeviceEnumerator(),args[1]=="mic"?1:0,out key);
                Console.WriteLine(Token(args[1],key));Marshal.ReleaseComObject(endpoint);return 0;
            }
            Listen(args);return 0;
        }catch(Exception e){
            Console.WriteLine("error "+e.GetType().Name+"-"+phase+" "+e.HResult.ToString("X8"));return 1;
        }
    }
#endif
}
