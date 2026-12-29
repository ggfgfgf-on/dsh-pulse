using System;
using System.Diagnostics;
using System.Runtime.InteropServices;

// Reuse the host’s process-loopback activation. No default endpoint fallback:
// one confirmed action is scoped to this exact process tree for its wait only.
sealed partial class Surface {
    internal CanvasSound OpenSignalSound(int threshold,Func<bool> live){
        Check();Tie();long birth=Birth(this);
        return new CanvasSound(pid,birth,threshold,()=>live()&&ActiveCanvas&&!SignalStop());
    }
}

sealed class CanvasSound : IDisposable {
    const int Chunk=480;
    readonly short[] samples=new short[9600];
    readonly double threshold;
    readonly Process target;
    Client client;Capture reader;bool started,armed;
    ulong tail;double expected=-1,energy;int count,quiet,strong;
    internal int Blocks,Gaps;internal double Edge=-1;
    internal CanvasSound(int pid,long birth,int db,Func<bool> live){
        if(db< -50||db> -8)throw new ArgumentException();
        threshold=32768.0*32768*Math.Pow(10,db/10.0);
        target=Process.GetProcessById(pid);
        try{
            var handle=target.Handle;
            if(!live()||target.HasExited||target.StartTime.ToUniversalTime().Ticks!=birth)throw new OperationCanceledException();
            client=PulseCapture.ForProcess(pid,live);
            if(!live()||target.HasExited)throw new OperationCanceledException();
            Wave fmt=Wave.Pcm();client.Initialize(0,0x20000u,1000000,0,ref fmt,IntPtr.Zero);
            object source;var iid=typeof(Capture).GUID;client.Service(ref iid,out source);reader=(Capture)source;
        }catch(OperationCanceledException){Dispose();throw;}
        catch{Dispose();throw new SignalIssue("audio-source","无法读取窗口 A 对应应用的声音。请检查系统进程回环支持，不会改用麦克风或系统混音。");}
    }
    internal void Begin(){
        if(target.HasExited)throw new OperationCanceledException();
        client.Start();started=true;
    }
    void QuietReset(){Gaps++;quiet=strong=count=0;energy=0;armed=false;Edge=-1;}
    // 120 ms of measured quiet, then two 10 ms blocks over threshold.
    // Missing frames are not silence. Only a timestamp and block count escape.
    void Feed(int left,int right,double at){
        energy+=(double)left*left+(double)right*right;
        if(++count<Chunk)return;
        double level=energy/(2*Chunk);count=0;energy=0;Blocks++;
        if(!armed){
            quiet=level<=threshold*.16?quiet+1:0;
            if(quiet>=12){armed=true;strong=0;}
        }else{
            strong=level>=threshold?strong+1:0;
            if(strong>=2){Edge=at;armed=false;quiet=strong=0;}
        }
    }
    internal void Read(double start,Func<bool> live){
        if(target.HasExited)throw new OperationCanceledException();
        for(int i=0;i<10&&live();i++){
            uint pending;reader.Pending(out pending);if(pending==0)return;
            uint n,flags;IntPtr data;ulong pos,tick;
            int hr=reader.Get(out data,out n,out flags,out pos,out tick);
            Marshal.ThrowExceptionForHR(hr);if(hr!=0)return;
            try{
                if(n==0||n>4800||(flags&4)!=0||tick==0||tick>long.MaxValue)
                    throw new SignalIssue("audio-gap","应用声音时间戳不可靠，已停止等待。");
                double first=tick/10000.0,end=first+n/48.0,now=FlashCamera.Clock();
                if(end>now+5||now-first>180||first<start-1){QuietReset();expected=-1;continue;}
                if(expected>=0&&((flags&1)!=0||tail!=pos||Math.Abs(first-expected)>3))QuietReset();
                expected=end;tail=checked(pos+n);
                int total=(int)n*2;
                if((flags&2)==0){
                    if(data==IntPtr.Zero)throw new InvalidOperationException("应用声音缓冲不可读。");
                    Marshal.Copy(data,samples,0,total);
                }
                for(int j=0;j<total;j+=2)Feed(samples[j],samples[j+1],first+(j/2+1)/48.0);
            }finally{Array.Clear(samples,0,samples.Length);reader.Release(n);}
        }
    }
    public void Dispose(){
        if(started)try{client.Stop();}catch{}
        started=false;Array.Clear(samples,0,samples.Length);
        try{if(reader!=null)Marshal.ReleaseComObject(reader);}
        finally{try{if(client!=null)Marshal.ReleaseComObject(client);}finally{target.Dispose();}}
        reader=null;client=null;
    }
}
