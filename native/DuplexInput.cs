using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

// Shared microphone stream with optional render reference for the flow window only. Both clients are owned by
// the same MTA worker. A source change ends this stream and its permissions.
sealed class DuplexInput : Stream {
    sealed class Endpoint : IDisposable {
        readonly int flow;readonly string key;readonly Devices devices;
        Client client;Capture capture;bool running;
        internal readonly short[] Samples=new short[3200];
        internal int Count;internal long Start;internal bool Gap;
        long last=-1;ulong tail;
        static void Release(object x){if(x!=null&&Marshal.IsComObject(x))Marshal.ReleaseComObject(x);}
        internal Endpoint(int route,Devices hub){
            flow=route;devices=hub;Device node=null;
            try{
                hub.Default(flow,1,out node);node.Id(out key);
                Guid iid=typeof(Client).GUID;object obj;node.Activate(ref iid,23,IntPtr.Zero,out obj);client=(Client)obj;
                var wave=new Wave{type=1,channels=1,hz=16000,bytes=32000,stride=2,bits=16};
                uint mode=0x88000000u|(flow==0?0x20000u:0u);
                client.Initialize(0,mode,1000000,0,ref wave,IntPtr.Zero);
                iid=typeof(Capture).GUID;client.Service(ref iid,out obj);capture=(Capture)obj;
            }catch{Dispose();throw;}finally{Release(node);}
        }
        internal void Verify(){
            Device node=null;try{
                string now;devices.Default(flow,1,out node);node.Id(out now);
                if(now!=key)throw new InvalidOperationException();
            }finally{Release(node);}
        }
        internal void Begin(){client.Start();running=true;}
        internal bool Pull(){
            uint pending;capture.Pending(out pending);if(pending==0)return false;
            IntPtr ptr;uint n,status;ulong pos,tick;
            int hr=capture.Get(out ptr,out n,out status,out pos,out tick);
            Marshal.ThrowExceptionForHR(hr);if(hr!=0)return false;
            try{
                if(n==0||n>Samples.Length||(status&4)!=0||tick==0||tick>long.MaxValue)throw new InvalidDataException();
                Count=(int)n;long raw=checked((long)tick+312)/625;
                long age=Now()-raw;
                if(age< -800||age>4800)throw new InvalidDataException();
                Gap=last>=0&&((status&1)!=0||Math.Abs(raw-last)>48||pos!=tail);
                if(Gap&&flow==1)throw new InvalidDataException();
                Start=last<0||Gap||Math.Abs(raw-last)>4?raw:last;
                last=Start+n;tail=checked(pos+n);
                if((status&2)!=0)Array.Clear(Samples,0,Count);else Marshal.Copy(ptr,Samples,0,Count);
                return true;
            }finally{capture.Release(n);}
        }
        public void Dispose(){
            if(running)try{client.Stop();}catch{}
            running=false;Release(capture);Release(client);capture=null;client=null;Array.Clear(Samples,0,Samples.Length);
        }
    }
    static long Now(){return (long)(Stopwatch.GetTimestamp()*(16000.0/Stopwatch.Frequency));}
    readonly object gate=new object();
    readonly Action failed;readonly Action<long> onset;
    internal readonly bool Paired;
    volatile bool guarding,broken;long lastArrival;int lastFlags,events;
    int overlaps;internal int Overlaps {get{return Volatile.Read(ref overlaps);}}
    volatile bool settling;internal bool Settling {get{return settling;}}
    internal bool Holding {get{return guarding;}}
    internal bool Fresh {get{long at=Interlocked.Read(ref lastArrival);return !closed&&!broken&&at>0&&Now()-at<=3200;}}
    internal int Recent {get{return Volatile.Read(ref lastFlags);}}
    internal int Onsets {get{return Volatile.Read(ref events);}}
    readonly byte[] queue=new byte[320*80];
    // Keep evidence flags, never audio, for the last 30 seconds of SAPI positions.
    readonly int[] facts=new int[3000];
    int put,used;long chunks,consumed;volatile bool closed;
    internal DuplexInput(bool paired,Action error,Action<long> interrupted){Paired=paired;failed=error;onset=interrupted;}
    Thread worker;
    internal bool Released {get{return worker==null||!worker.IsAlive;}}
    internal void Begin(){
        worker=new Thread(Pump){IsBackground=true,Name=Paired?"Pulse microphone and reference":"Pulse microphone"};
        worker.SetApartmentState(ApartmentState.MTA);worker.Start();
    }
    void Pump(){
        var filter=new DuplexFilter();filter.Clear();var block=new short[DuplexFilter.Block];var pcm=new byte[block.Length*2];
        var front=new VoiceFront();bool latched=false;long previousArrival=0;
        Devices devices=null;
        try{
            if(closed)return;devices=(Devices)new DeviceEnumerator();
            using(var output=Paired?new Endpoint(0,devices):null)using(var mic=new Endpoint(1,devices)){
                if(closed)return;if(output!=null)output.Begin();if(closed)return;mic.Begin();
                long check=0,arrived=Now(),start=0;int fill=0;bool first=true;
                while(!closed){
                    long now=Now();
                    if(now>=check){mic.Verify();if(output!=null)output.Verify();check=now+1600;}
                    for(int pass=0;pass<24&&!closed&&output!=null&&output.Pull();pass++){
                        if(output.Gap)filter.Clear();
                        filter.ReferenceBlock(output.Samples,output.Count,output.Start);
                        Array.Clear(output.Samples,0,output.Count);
                    }
                    if(closed)return;
                    if(!mic.Pull()){
                        if(now-arrived>(first?48000:3200))throw new TimeoutException();
                        Thread.Sleep(3);continue;
                    }
                    first=false;arrived=Now();
                    if(previousArrival!=0&&arrived-previousArrival>3200)throw new TimeoutException();
                    previousArrival=arrived;
                    for(int i=0;i<mic.Count&&!closed;i++){
                        if(fill==0)start=mic.Start+i;
                        block[fill++]=mic.Samples[i];mic.Samples[i]=0;
                        if(fill!=block.Length)continue;
                        int flags=front.Observe(block);
                        if(Now()-start>3200)throw new InvalidDataException();
                        long position=chunks*100000L;
                        if(front.Edge&&!latched&&(!Paired||!filter.RenderActive||!filter.HasReference(start))){
                            guarding=latched=true;Interlocked.Increment(ref events);onset(position);
                        }
                        // Loopback may arrive later than the microphone. A gap stays unknown, not silent.
                        while(!closed&&output!=null&&!filter.HasReference(start)&&Now()-start<640){
                            if(!output.Pull()){Thread.Sleep(2);continue;}
                            if(output.Gap)filter.Clear();
                            filter.ReferenceBlock(output.Samples,output.Count,output.Start);
                            Array.Clear(output.Samples,0,output.Count);
                        }
                        if(closed)return;
                        if(Now()-start>3200)throw new InvalidDataException();
                        if(output==null)Buffer.BlockCopy(block,0,pcm,0,pcm.Length);
                        else flags|=filter.Reduce(block,start,pcm,(flags&(VoiceFront.MultipleVoices|VoiceFront.Clipped))!=0);
                        fill=0;flags=front.Protect(flags,Paired);
                    if(!settling&&front.Settling)Interlocked.Increment(ref overlaps);
                    settling=front.Settling;
                    bool active=front.Holding||filter.Near||settling;
                        if(!latched&&(filter.Onset||front.Holding&&(flags&(DuplexFilter.Mixed|DuplexFilter.Missing|VoiceFront.MultipleVoices|VoiceFront.Clipped))!=0)){
                            guarding=latched=true;Interlocked.Increment(ref events);onset(position);
                        }
                        if(!active)guarding=latched=false;
                        // Preserve sample positions without passing disputed audio to SAPI.
                        if((flags&(VoiceFront.MultipleVoices|VoiceFront.Contested|VoiceFront.Clipped|DuplexFilter.Mixed|DuplexFilter.Missing|DuplexFilter.Reference))!=0)
                            Array.Clear(pcm,0,pcm.Length);
                        Volatile.Write(ref lastFlags,flags);Interlocked.Exchange(ref lastArrival,start);
                        lock(gate){
                            if(closed)return;
                            if(used>queue.Length-pcm.Length)throw new InvalidDataException();
                            Buffer.BlockCopy(pcm,0,queue,put,pcm.Length);put=(put+pcm.Length)%queue.Length;used+=pcm.Length;
                            facts[chunks%facts.Length]=flags;chunks++;Monitor.PulseAll(gate);
                        }
                    }
                }
            }
        }catch(Exception){if(!closed){broken=true;failed();}}
        finally{
            Shutdown();filter.Clear();front.Clear();Array.Clear(block,0,block.Length);Array.Clear(pcm,0,pcm.Length);
            if(devices!=null)Marshal.ReleaseComObject(devices);
        }
    }
    internal long CapturedTicks {get{lock(gate)return chunks*100000L;}}
    internal int FlagsSince(long ticks){
        lock(gate){
            long to=chunks*100000L;
            return to<=ticks?DuplexFilter.Uncertain:During(Math.Max(ticks,to-150000000L),Math.Min(to-ticks,150000000L));
        }
    }
    internal int During(long startTicks,long durationTicks){
        if(startTicks<0||durationTicks<=0||startTicks>long.MaxValue-durationTicks)return DuplexFilter.Uncertain;
        long first=Math.Max(0,startTicks/100000-3),last=(startTicks+durationTicks-1)/100000;
        lock(gate){
            if(closed||first<chunks-facts.Length||last>=chunks||last<first)return DuplexFilter.Uncertain;
            int flags=0;for(long n=first;n<=last;n++)flags|=facts[n%facts.Length];return flags;
        }
    }
    internal void Shutdown(){
        lock(gate){closed=true;used=0;Array.Clear(queue,0,queue.Length);Array.Clear(facts,0,facts.Length);Monitor.PulseAll(gate);}
    }
    public override int Read(byte[] buffer,int offset,int count){
        if(buffer==null||offset<0||count<0||buffer.Length-offset<count)throw new ArgumentException();
        if(count==0)return 0;
        lock(gate){
            while(!closed&&used==0)Monitor.Wait(gate);
            if(closed)return 0;
            int begin=(put+queue.Length-used)%queue.Length,n=Math.Min(count,used),first=Math.Min(n,queue.Length-begin);
            Buffer.BlockCopy(queue,begin,buffer,offset,first);Array.Clear(queue,begin,first);
            if(n>first){Buffer.BlockCopy(queue,0,buffer,offset+first,n-first);Array.Clear(queue,0,n-first);}
            consumed+=n;used-=n;return n;
        }
    }
    protected override void Dispose(bool disposing){if(disposing)Shutdown();base.Dispose(disposing);}
    public override bool CanRead {get{return !closed;}}
    public override bool CanSeek {get{return false;}}
    public override bool CanWrite {get{return false;}}
    public override long Position {get{lock(gate)return consumed;}set{throw new NotSupportedException();}}
    public override long Length {get{return Int64.MaxValue;}}
    public override void Flush(){}
    public override long Seek(long offset,SeekOrigin origin){if(offset==0&&origin==SeekOrigin.Current)return Position;throw new NotSupportedException();}
    public override void SetLength(long n){throw new NotSupportedException();}
    public override void Write(byte[] data,int offset,int count){throw new NotSupportedException();}
}
