using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;

sealed partial class Studio {
    sealed class FlashLease {
        internal readonly CancellationTokenSource stop=new CancellationTokenSource();
        internal readonly object gate=new object();
        internal Surface window;internal Surface.FollowPin pin;internal FastColors detector;
        internal string source,mode;internal int epoch,seconds;internal double origin;
        internal int[] area;
        internal PatchDelta patch;internal bool direct;internal double minimum;
        internal TextureGuard guard;internal bool paired;
        internal Exemplar exemplar;
        internal string outcome="end";
    }
    FlashLease flash;bool flashDraining;
    partial void InspectFlash(byte[] pixels,int width,int height,double at,string state);
    partial void FlashFailure(Exception e);
    partial void FlashStarted(double origin);
    partial void BeforeFlashOpen();
    partial void FlashOpened();
    partial void FlashDrained();
    async void StartFlash(Dictionary<string,object> packet,int epoch,string source){
        if(flashDraining){Send(new{kind="follow-error",id,source,reason="draining"});return;}
        if(story!=null||storyWorking){Send(new{kind="follow-error",id,source,reason=board==null?"storyBusy":"historyBusy"});return;}
        if(flash!=null||follow!=null||followReading||!useClock||alarm==null||!previewAllowed||win==null||
           identityPreview.Checked||waiting||reading||applying||pending!=null||mic.Checked){
            Send(new{kind="follow-error",id,source,reason="unavailable"});return;
        }
        FlashLease f;
        try{
            string route=(string)packet["route"];int seconds=Convert.ToInt32(packet["seconds"]);
            bool direct=route=="direct"||route=="rapid";
            int[] area=null;
            if(packet.ContainsKey("area")){
                var values=(System.Collections.IEnumerable)packet["area"];var coords=new List<int>();
                foreach(object value in values){if(!(value is int)||(int)value<0||(int)value>1000||coords.Count>=4)throw new ArgumentException();coords.Add((int)value);}
                if(!direct||coords.Count!=4||coords[0]>=coords[2]||coords[1]>=coords[3])throw new ArgumentException();
                area=coords.ToArray();
            }
            if((route!="event"&&!direct&&route!="auto"&&route!="60")||seconds<4||seconds>60)throw new ArgumentException();
            PatchDelta patch=null;
            if(packet.ContainsKey("changePct")){
                if(!direct||area==null||!(packet["changePct"] is int)||(string)packet["color"]!="delta"||(string)packet["shape"]!="change")throw new ArgumentException();
                patch=new PatchDelta((int)packet["changePct"]);
            }
            bool paired=packet.ContainsKey("otherColor");
            if(paired!=packet.ContainsKey("otherShape")||paired&&patch!=null||!direct&&(paired||packet.ContainsKey("anchor")))throw new ArgumentException();
            Exemplar exemplar=null;
            if(packet.ContainsKey("exemplar")){
                if(!direct||paired||patch!=null||area!=null||packet.ContainsKey("anchor")||(string)packet["color"]!="pattern"||(string)packet["shape"]!="example")throw new ArgumentException();
                exemplar=new Exemplar((Dictionary<string,object>)packet["exemplar"]);
                if(exemplar.Motion&&route!="rapid")throw new ArgumentException();
            }
            var colors=new List<string>{(string)packet["color"]};var shapes=new List<string>{(string)packet["shape"]};
            if(paired){colors.Add((string)packet["otherColor"]);shapes.Add((string)packet["otherShape"]);}
            f=new FlashLease{epoch=epoch,source=source,window=win,mode=route,direct=direct,patch=patch,area=area,seconds=seconds,
                paired=paired,guard=packet.ContainsKey("anchor")?new TextureGuard(packet["anchor"]):null,
                exemplar=exemplar,detector=patch==null&&exemplar==null?new FastColors(colors.ToArray(),shapes.ToArray(),true,area!=null||paired):null,
                pin=new Surface.FollowPin{processBirth=(string)packet["birth"]}};
        }catch(Exception){Send(new{kind="follow-error",id,source,reason="protocol"});return;}
        ForgetSelection();recallUntil=0;recallHint=null;flash=f;holdPreview=true;flashDraining=true;activeFrame=0;
        image.Image=null;
        info.Text=f.exemplar==null?"短闪观察 · 准备首帧，暂停常规预览。":
            "图案规则 "+(string)packet["exampleName"]+" · 整窗采集，核对选区附近。请确认上方窗口，Esc 停止。";
        double cutoff=ClockMs()+700;
        try{
            while((grabbing||samplingLabels)&&Current(f)&&ClockMs()<cutoff)await Task.Delay(5);
            if(!Current(f))return;
            if(grabbing||samplingLabels){FinishFlash(f,"draining");return;}
            await Task.Factory.StartNew(()=>WatchFlash(f),CancellationToken.None,TaskCreationOptions.LongRunning,TaskScheduler.Default);
        }catch(Exception err){FlashFailure(err);FinishFlash(f,"capture");}
        finally{
            // Resume regular preview only once any capture, copy and timer callbacks are closed.
            if(OwnsFlash(f))FinishFlash(f,f.outcome);
            f.stop.Dispose();flashDraining=false;holdPreview=false;nextGrab=time.ElapsedMilliseconds+80;WakePreview();
            FlashDrained();
        }
    }
    void EndFlash(){
        var active=flash;flash=null;if(active==null)return;
        lock(active.gate)active.stop.Cancel();
    }
    bool OwnsFlash(FlashLease f){return !closing&&id==f.epoch&&win==f.window&&flash==f;}
    bool Current(FlashLease f){return OwnsFlash(f)&&!f.stop.IsCancellationRequested;}
    void FinishFlash(FlashLease f,string reason){
        if(!OwnsFlash(f))return;
        EndFlash();closedEpoch=f.epoch;closedFollow=f.source;
        Send(new{kind="follow-error",id,source=f.source,reason});
    }
    static string FlashBinding(FlashLease f){
        try{int[] ignored;return f.window.FollowIdentity(f.pin,out ignored);}catch{return "binding";}
    }
    static void CopyFrame(Bitmap b,byte[] pixels){
        var bits=b.LockBits(new Rectangle(Point.Empty,b.Size),ImageLockMode.ReadOnly,PixelFormat.Format32bppRgb);
        try{for(int i=0;i<b.Height;i++)Marshal.Copy(IntPtr.Add(bits.Scan0,i*bits.Stride),pixels,i*b.Width*4,b.Width*4);}
        finally{b.UnlockBits(bits);}
    }
    static Rectangle FlashArea(int[] area,Rectangle client){
        if(area==null)return client;
        // Round toward the interior. A crop must not silently read an extra row or column.
        int x=(client.Width*area[0]+999)/1000,y=(client.Height*area[1]+999)/1000;
        int r=client.Width*area[2]/1000,b=client.Height*area[3]/1000;
        if(r-x<20||b-y<20)throw new InvalidOperationException("area");
        return new Rectangle(client.X+x,client.Y+y,r-x,b-y);
    }
    static void SampleClient(byte[] src,int stride,Rectangle client,byte[] dst,int w,int h){
        for(int y=0;y<h;y++){
            int p=(client.Y+(2*y+1)*client.Height/(2*h))*stride+4*client.X;
            if(client.Width==w){Buffer.BlockCopy(src,p,dst,y*w*4,w*4);continue;}
            for(int x=0;x<w;x++){int old=p+4*((2*x+1)*client.Width/(2*w)),i=4*(y*w+x);
                dst[i]=src[old];dst[i+1]=src[old+1];dst[i+2]=src[old+2];dst[i+3]=255;
            }
        }
    }
    // One worker owns capture and detection. Paint signals are not target evidence.
    void WatchFlash(FlashLease f){
        var token=f.stop.Token;FlashCamera camera=null;string reason="end";
        PreviewAlarm timer=null;AutoResetEvent wake=null;
        try{
            token.ThrowIfCancellationRequested();if(!Current(f))return;
            if(FlashBinding(f)!="visual")throw new InvalidOperationException("binding");
            var local=FlashArea(f.area,new Rectangle(0,0,f.pin.width,f.pin.height));
            int srcW=local.Width,srcH=local.Height;double scale=Math.Min(1,Math.Min(640.0/srcW,400.0/srcH));
            int width=(int)Math.Round(srcW*scale),height=(int)Math.Round(srcH*scale);
            if(f.area!=null&&(width<20||height<20))throw new InvalidOperationException("area");
            if(width<20||height<20||srcW>8192||srcH>8192||(long)srcW*srcH>18000000)throw new InvalidOperationException("geometry");
            if(f.guard!=null)f.guard.Bounds(width,height);
            if(f.exemplar!=null)f.exemplar.Prepare(width,height);
            var pixels=new byte[width*height*4];var pace=new PreviewPace();var quiet=new FastColors.Item{region=new[]{0,0,0,0}};
            token.ThrowIfCancellationRequested();BeforeFlashOpen();
            if(f.mode=="event"||f.direct){
                camera=f.window.OpenCamera(f.pin,token,f.direct);
                if(f.mode=="rapid"){
                    try{f.minimum=camera.RequestInterval();}catch{reason="interval";return;}
                }
                f.window.FlashBounds(f.pin,camera.Width,camera.Height);
            }
            else{wake=new AutoResetEvent(false);timer=new PreviewAlarm(()=>wake.Set());}
            // Starting the camera and revoking the selected generation are mutually exclusive.
            lock(f.gate){
                token.ThrowIfCancellationRequested();if(!Current(f))return;
                if(FlashBinding(f)!="visual")throw new InvalidOperationException("binding");
                f.origin=ClockMs();if(camera!=null)camera.Start();FlashOpened();
            }
            double start=f.origin,next=start,deadline=start+f.seconds*1000,previous=0,lastCheck=start;
            f.stop.CancelAfter(Math.Max(1,(int)Math.Floor(deadline-ClockMs())));
            int frames=0,cap=f.seconds*(camera==null?60:120),dropped=0;bool armed=false;
            while(!token.IsCancellationRequested&&ClockMs()<deadline&&frames<cap){
                double acquired,source;
                double frameEnd=frames==0?Math.Min(deadline,start+1200):deadline;
                if(ClockMs()>=frameEnd)break;
                if(ClockMs()-lastCheck>=90){
                    string bound=FlashBinding(f);if(bound!="visual"){reason=bound;break;}
                    lastCheck=ClockMs();
                }
                if(camera!=null){
                    int wait=Math.Min(65,(int)Math.Floor(frameEnd-ClockMs()));if(wait<=0)break;
                    var roi=f.direct?FlashArea(f.area,f.window.FlashBounds(f.pin,camera.Width,camera.Height)):Rectangle.Empty;
                    var raw=camera.Take(wait,frameEnd,token,roi,out acquired,out source);if(raw==null)continue;
                    if(source<start-20||acquired<start){dropped++;continue;}
                    var client=f.window.FlashBounds(f.pin,camera.Width,camera.Height);
                    if(f.direct&&FlashArea(f.area,client)!=roi){dropped++;continue;}
                    if(f.direct)SampleClient(raw,roi.Width*4,new Rectangle(Point.Empty,roi.Size),pixels,width,height);
                    else SampleClient(raw,camera.Width*4,client,pixels,width,height);
                }else{
                    double delay=next-ClockMs();
                    if(delay>0){
                        if(next>=deadline)break;
                        if(!timer.Arm(delay))throw new InvalidOperationException("clock");
                        int action=WaitHandle.WaitAny(new[]{wake,token.WaitHandle},(int)Math.Ceiling(delay)+150);
                        if(action==1)break;if(action!=0)throw new InvalidOperationException("clock");
                    }
                    token.ThrowIfCancellationRequested();
                    acquired=source=ClockMs();if(acquired>=deadline)break;
                    using(var image=f.window.Grab()){
                        string bound=FlashBinding(f);if(bound!="visual"){reason=bound;break;}
                        if(image.Width==width&&image.Height==height)CopyFrame(image,pixels);
                        else using(var scaled=new Bitmap(image,width,height))CopyFrame(scaled,pixels);
                    }
                }
                token.ThrowIfCancellationRequested();double ready=ClockMs();
                if(ready>=frameEnd)break;
                if(ready-Math.Min(acquired,source)>=120){dropped++;continue;}
                string quality=f.exemplar!=null?f.exemplar.CheckReferences(pixels):f.guard==null?null:f.guard.Check(pixels,width,height);
                bool trusted=quality==null||quality=="ok";
                if(!trusted&&frames==0){reason=f.exemplar!=null?"sampleReference":"anchorFlat";dropped++;continue;}
                if(frames==0)reason="end";
                string other="absent";FastColors.Item hit;
                if(!trusted)hit=new FastColors.Item{state="absent"};
                else if(f.exemplar!=null)hit=new FastColors.Item{state=f.exemplar.Match(pixels,source)};
                else if(f.patch!=null)hit=new FastColors.Item{state=f.patch.Measure(pixels)};
                else{
                    FastColors.Item[] items;var failed=f.detector.Analyze(pixels,width,height,acquired-start,out items);
                    if(failed!=null){reason=failed;break;}
                    hit=items[0];
                    if(f.paired)other=items[1].state;
                }
                bool edge=armed&&hit.state=="present";armed=trusted&&hit.state=="absent";
                int rate=60;
                if(f.mode=="auto"){var advice=pace.Next(new[]{hit.region==null?quiet:hit},acquired-start,ClockMs()-acquired);rate=advice.rate;}
                if(camera==null){double period=1000.0/rate;next+=period;while(next<ClockMs())next+=period;}
                if(previous>=acquired){reason="protocol";break;}previous=acquired;
                if(frames==0){
                    token.ThrowIfCancellationRequested();if(!Current(f)||ClockMs()>=frameEnd)break;
                    FlashStarted(f.origin);
                    if(f.exemplar!=null&&f.exemplar.Record)Send(new{kind="follow-started",id=f.epoch,source=f.source,origin=f.origin,minimum=f.minimum,owner=f.window.MotionWindow()});
                    else if(f.mode=="rapid")Send(new{kind="follow-started",id=f.epoch,source=f.source,origin=f.origin,minimum=f.minimum});
                    else Send(new{kind="follow-started",id=f.epoch,source=f.source,origin=f.origin});
                }
                if(ClockMs()>=deadline)break;
                InspectFlash(pixels,width,height,acquired,hit.state);token.ThrowIfCancellationRequested();
                if(f.guard!=null||f.paired||f.exemplar!=null){
                    var report=new Dictionary<string,object>{
                        {"kind","follow-flash"},{"id",f.epoch},{"source",f.source},{"ordinal",++frames},{"acquired",acquired},
                        {"stamp",source},{"ready",ready},{"state",hit.state},{"edge",edge},{"signals",camera.Arrivals},
                        {"screened",trusted&&f.detector!=null&&f.detector.Screened},{"skip",dropped+camera.Skipped}
                    };
                    if(f.paired)report.Add("other",other);
                    if(quality!=null)report.Add("quality",quality);
                    if(f.exemplar!=null&&quality!=null)report.Add("refMask",f.exemplar.FailedReferences);
                    if(trusted&&f.exemplar!=null&&f.exemplar.RejectedBy!=null)report.Add("rejectedBy",f.exemplar.RejectedBy);
                    if(f.exemplar!=null&&f.exemplar.Graded)report.Add("grade",trusted?f.exemplar.Grade:"other");
                    if(f.exemplar!=null&&f.exemplar.Staged)report.Add("stage",trusted?f.exemplar.Stage:0);
                    if(f.exemplar!=null&&f.exemplar.Motion)report.Add("travel",trusted?f.exemplar.Travel:"none");
                    if(f.exemplar!=null&&f.exemplar.Record&&trusted&&f.exemplar.Stage>0)report.Add("hitBox",f.exemplar.CurrentBox(width,height));
                    report.Add("sent",ClockMs());Send(report);continue;
                }
                if(f.direct){
                    Send(new{kind="follow-flash",id=f.epoch,source=f.source,ordinal=++frames,acquired,stamp=source,ready,sent=ClockMs(),
                        state=hit.state,edge,screened=f.detector!=null&&f.detector.Screened,skip=dropped+camera.Skipped,signals=camera.Arrivals});
                    continue;
                }
                Send(new{kind="follow-flash",id=f.epoch,source=f.source,ordinal=++frames,acquired,stamp=source,ready,sent=ClockMs(),
                    state=hit.state,edge,skip=dropped+(camera==null?0:camera.Skipped),signals=camera==null?0:camera.Arrivals});
            }
            if(frames==0&&reason=="end")reason="noFrame";
        }catch(OperationCanceledException){}
        catch(Exception e){FlashFailure(e);reason=e.Message=="sampleGeometry"?"sampleGeometry":e.Message=="anchorSize"?"anchorSize":e.Message=="area"?"area":e.Message=="clock"?"clock":e.Message=="geometry"?"geometry":e.Message=="binding"?"binding":f.direct?"captureDirect":f.mode=="event"?"captureEvent":"capture";}
        finally{
            if(camera!=null)try{camera.Dispose();}catch{}
            if(timer!=null)timer.Shutdown();if(wake!=null)wake.Dispose();
            f.outcome=reason;
        }
    }
}
