using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;

// A single reviewed operation. The orange feedback area is never an input target.
sealed class CanvasDrive {
    internal readonly CanvasZone Stop;
    internal readonly CanvasSequenceDrive Series;
    internal bool NoteMissing;
    internal readonly string Gesture;
    internal readonly bool Hold;
    internal readonly int MaxMs,Limit;
    internal int Count,Frames,Elapsed,PressMs;
    internal Action<int,object> Progress;
    internal string Reason="precondition";
    internal string Caption {get{
        if(Series!=null)return "反馈序列 · "+Limit+" 项，合计上限 "+MaxMs+" 毫秒";
        string input=Hold?(Gesture=="tap"?"按住左键":"按住 "+(Gesture=="Space"?"空格":Gesture)):Surface.InputLabel(Gesture)+"，最多 "+Limit+" 次";
        return input+"，上限 "+MaxMs+" 毫秒";
    }}
    internal string Description {get{
        if(Series!=null)return Caption+"。每项须在橙框连续两读达标；Esc 或失焦停止，不撤销已发项。"+
            (Series.FocusKey==null?"":"按键仅发给锚点所在的已聚焦子窗口。")+Environment.NewLine+Series.Description;
        return Caption+"。橙框停止条件："+Stop.Label+"。失焦或 Esc 停止，已发生的变化不会撤销。";
    }}
    internal CanvasDrive(Dictionary<string,object> spec,string gesture,CanvasPixels image,Rectangle anchor,Rectangle area){
        Gesture=gesture;Hold=(string)spec["mode"]=="hold";MaxMs=(int)spec["maxMs"];
        if((string)spec["mode"]=="sequence"){
            Series=new CanvasSequenceDrive(spec,image,anchor,area);Limit=Series.Parts.Count;
            if(gesture!=Series.Parts[0].Gesture||MaxMs<Math.Max(600,Limit*200)||MaxMs>18000)
                throw new ArgumentException("请核对首个手势和序列总时限。");
            Stop=new CanvasZone(Series.Parts[0].Condition,image,anchor,Rectangle.Empty,Rectangle.Empty,area);return;
        }
        Limit=Hold?1:(int)spec["steps"];
        bool arrow=Array.IndexOf(new[]{"ArrowUp","ArrowDown","ArrowLeft","ArrowRight"},gesture)>=0;
        bool valid=Hold?MaxMs>=150&&MaxMs<=2000&&!spec.ContainsKey("steps")&&(arrow||gesture=="tap"||gesture=="Space"):
            (string)spec["mode"]=="advance"&&MaxMs>=600&&MaxMs<=18000&&Limit>=2&&Limit<=24&&
            (arrow||gesture=="PageUp"||gesture=="PageDown"||gesture=="wheelUp"||gesture=="wheelDown");
        if(!valid)throw new ArgumentException("反馈动作的手势、时限或步数超出范围。");
        if(anchor.IntersectsWith(area))throw new ArgumentException("请在固定锚点外单独框选橙色反馈区。");
        Stop=new CanvasZone((Dictionary<string,object>)spec["until"],image,anchor,Rectangle.Empty,Rectangle.Empty,area);
    }
    internal object Timing(CanvasSignal trigger){
        return new{frames=trigger==null?0:trigger.FramesRead,waitMs=trigger==null?0:trigger.Waited,lagMs=trigger==null?-1:trigger.LagMs,
            advanceCount=Count,feedbackFrames=Frames,elapsedMs=Elapsed,pressMs=PressMs,stoppedBy=Reason,
            settledCount=Series==null?0:Series.Settled,activeStep=Series==null?0:Series.Active,stageMs=Series==null?0:Series.StageMs};
    }
    internal void Before(CanvasPixels pixels){
        if(Stop.State(pixels)!=0)throw new SignalIssue("drive-unclear","停止条件已出现或读数在阈值附近，未开始动作。");
    }
    internal void Notify(CanvasSignal trigger){
        if(Progress!=null)Progress(Count,Timing(trigger));
    }
    internal void Halt(string why){Reason=why;}
    internal string Review(string message){
        return Caption+"。"+message+(Series==null?"":Environment.NewLine+Series.Review(Count));
    }
    internal string Issue {get{return Reason=="until"||Reason=="complete"?null:"drive-"+Reason;}}
    internal string Attempts {get{return Series!=null?"已尝试 "+Count+" / "+Limit+" 项，反馈达标 "+Series.Settled+" 项，未尝试 "+(Limit-Count)+" 项":Hold?"按住及释放流程历时 "+PressMs+" 毫秒":"已尝试 "+Count+" / "+Limit+" 步";}}
    internal string Report {get{
        string what=Attempts;
        string why=Reason=="complete"?"每项反馈均已读到":Reason=="gate"?"本项初始条件或上项反馈变化":
            Reason=="stage"?"本项等待超时":Reason=="until"?"观察到停止信号":Reason=="stalled"?"未观察到进展":Reason=="unclear"?"反馈不稳定":
            Reason=="cycle"?"反馈与此前画面重复":Reason=="limit"?"已到步数上限":Reason=="timeout"?"已到时限":"已中止";
        return what+"，"+why+"。请核对上次，不自动重发。";
    }}
}

sealed partial class Surface {
    static int[] DriveSample(CanvasPixels pixels,Rectangle area){
        int w=Math.Min(area.Width,72),h=Math.Min(area.Height,48);var sample=new int[w*h];
        for(int y=0;y<h;y++)for(int x=0;x<w;x++)sample[y*w+x]=pixels.ColorData[
            (area.Y+(2*y+1)*area.Height/(2*h))*pixels.Width+area.X+(2*x+1)*area.Width/(2*w)];
        return sample;
    }
    static bool SimilarDrive(int[] a,int[] b){
        int diff=0;for(int i=0;i<a.Length;i++)if(CanvasPixels.Gap(a[i],b[i])>=26&&++diff*100>=a.Length)return false;
        return true;
    }
    bool SameInput(IntPtr child,int thread,string gesture,bool holding){
        int owner,key;var focus=new FocusState{size=Marshal.SizeOf(typeof(FocusState))};
        return ActiveCanvas&&!SignalStop()&&!PhysicalInput()&&GetWindowThreadProcessId(child,out owner)==thread&&owner==pid&&
            RootOf(child,2)==hwnd&&GetGUIThreadInfo((uint)thread,ref focus)&&focus.menu==IntPtr.Zero&&focus.move==IntPtr.Zero&&
            (focus.capture==IntPtr.Zero||holding&&gesture=="tap"&&focus.capture==child)&&
            (!LocalKeys.TryGetValue(gesture,out key)||focus.focus==child&&GetAsyncKeyState(key)>=0);
    }
    internal void DriveInput(CanvasDrive d,CanvasPatch mark,CanvasPixels original,Rectangle anchor,IntPtr child,
            CanvasSignal trigger,Func<bool> live,Action started){
        int owner;int thread=GetWindowThreadProcessId(child,out owner);
        if(thread==0||owner!=pid||!SameInput(child,thread,d.Gesture,false))throw new OperationCanceledException();
        string focusKey=d.Series==null?d.Gesture:d.Series.FocusKey??d.Gesture;
        double begin=-1,deadline=0;d.Halt("running");
        Func<bool> ready=()=>live()&&SameInput(child,thread,focusKey,false)&&
            (begin<0||FlashCamera.Clock()<deadline);
        Func<CanvasPixels> sample=()=>{
            if(!ready())throw new OperationCanceledException();
            var image=CanvasRead();Rectangle found;
            if(!image.SameSize(original)||mark.Find(image,ready,out found)!="candidate"||found!=anchor||
                SignalTarget(image,anchor)!=child||!ready()||image.Age>225)throw new SignalIssue("drive-anchor","固定锚点、焦点或窗口发生变化。");
            if(d.Series!=null&&d.Series.Multiple){
                foreach(var p in d.Series.Parts.GroupBy(x=>x.Number).Select(x=>x.First()))
                    if(p.Mark!=mark&&(p.Mark.Find(image,ready,out found)!="candidate"||found!=p.Box))
                        throw new SignalIssue("drive-anchor","序列中的位置已改变或不再唯一。");
                CheckSeries(d.Series,image,false);
                if(image.Age>225||!ready())throw new SignalIssue("drive-anchor","序列复核超时。");
            }
            if(trigger!=null)trigger.CheckVeto(image);
            return image;
        };
        Action sent=()=>{
            if(begin<0){begin=FlashCamera.Clock();deadline=begin+d.MaxMs;started();}
            d.Count++;
        };
        try{
            if(d.Hold){
                var pin=SignalPin(original);
                using(var cancel=new CancellationTokenSource(3500))using(var camera=OpenCamera(pin,cancel.Token,true)){
                    var client=FlashBounds(pin,camera.Width,camera.Height);var region=d.Stop.Bind(client);
                    if(trigger!=null)region=trigger.IncludeSensors(client,region);
                    double start=FlashCamera.Clock(),until=start+750;camera.Start();bool baseline=false;
                    while(ready()&&FlashCamera.Clock()<until){
                        double got,source;var data=camera.Take(12,until,cancel.Token,region,out got,out source);
                        if(data==null||source<start||source>got+3||got-source>100)continue;
                        if(FlashBounds(pin,camera.Width,camera.Height)!=client||d.Stop.Measure(data,region)!=0)
                            throw new SignalIssue("drive-unclear","按住前橙框读数不一致。");
                        if(trigger!=null)trigger.CheckVeto(data,region);
                        baseline=true;break;
                    }
                    if(!baseline)throw new SignalIssue("drive-unclear","未收到可核对的起始画面，未按下。");
                    var before=sample();d.Before(before);
                    if(before.Change(original,d.Stop.Area)>.01||trigger!=null&&trigger.State(before)!=1)throw new OperationCanceledException();
                    Action during=()=>{
                        int hits=0;double last=begin;
                        while(FlashCamera.Clock()<deadline&&live()&&SameInput(child,thread,d.Gesture,true)){
                            double got,source;var data=camera.Take(10,deadline,cancel.Token,region,out got,out source);
                            if(FlashCamera.Clock()>=deadline)break;
                            if(FlashCamera.Clock()-last>200)throw new SignalIssue("drive-unclear","按住期间缺少新画面，已停止。");
                            if(data==null||source<begin)continue;
                            if(source>got+3||got-source>100||FlashBounds(pin,camera.Width,camera.Height)!=client||
                               SignalTarget(original,anchor)!=child)throw new SignalIssue("drive-anchor","窗口或取帧状态改变，已停止。");
                            if(trigger!=null)trigger.CheckVeto(data,region);
                            last=got;d.Frames++;int state=d.Stop.Measure(data,region);
                            hits=state==1?hits+1:0;
                            if(hits>=2){d.Halt("until");return;}
                        }
                        if(FlashCamera.Clock()>=deadline)d.Halt("timeout");else throw new OperationCanceledException();
                    };
                    try{SignalInput(before,anchor,child,d.Gesture,null,trigger,ready,sent,during,d.MaxMs);}
                    finally{if(begin>=0)d.PressMs=(int)(FlashCamera.Clock()-begin);}
                }
                return;
            }
            if(d.Series!=null){
                DriveSequence(d,original,anchor,child,thread,trigger,ready,sample,sent,
                    ()=>begin<0?d.MaxMs:deadline-FlashCamera.Clock());
                return;
            }
            var previous=original;
            // Keep a compact, in-memory sample to detect a view cycling back.
            var seen=new List<int[]>();seen.Add(DriveSample(original,d.Stop.Area));
            for(int step=0;step<d.Limit;step++){
                if(begin>=0&&FlashCamera.Clock()+180>=deadline){d.Halt("timeout");return;}
                var fresh=sample();int before=d.Stop.State(fresh);
                if(before==1&&d.Count>0){d.Halt("until");return;}
                if(before!=0||fresh.Change(previous,d.Stop.Area)>.01||d.Count==0&&trigger!=null&&trigger.State(fresh)!=1)
                    throw new SignalIssue("drive-unclear","派发前反馈区或启动条件发生变化。");
                SignalInput(fresh,anchor,child,d.Gesture,null,trigger,ready,sent);
                d.Elapsed=(int)(FlashCamera.Clock()-begin);d.Notify(trigger);
                double end=Math.Min(deadline,FlashCamera.Clock()+900);CanvasPixels last=null;bool progress=false;
                while(FlashCamera.Clock()+45<end){
                    Thread.Sleep(45);var next=sample();d.Frames++;int state=d.Stop.State(next);
                    if(state==1){d.Halt("until");return;}
                    if(state<0){d.Halt("unclear");return;}
                    if(next.Change(fresh,d.Stop.Area)<.025){last=null;continue;}
                    if(last!=null&&next.Change(last,d.Stop.Area)<.01){
                        var stamp=DriveSample(next,d.Stop.Area);
                        if(seen.Exists(old=>SimilarDrive(old,stamp))){d.Halt("cycle");return;}
                        seen.Add(stamp);progress=true;previous=next;break;
                    }
                    last=next;
                }
                if(!progress){d.Halt(FlashCamera.Clock()+45>=deadline?"timeout":last==null?"stalled":"unclear");return;}
            }
            d.Halt("limit");
        }finally{
            if(d.Reason=="running")d.Halt(begin>=0&&FlashCamera.Clock()>=deadline?"timeout":"interrupted");
            if(begin>=0)d.Elapsed=(int)(FlashCamera.Clock()-begin);
        }
    }
}
