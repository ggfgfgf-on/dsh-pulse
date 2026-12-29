using System;
using System.Collections.Generic;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Threading;

// A hover never becomes a click. The separate followTap operation requires
// a second local review and a fresh, unique mark throughout.
sealed class CanvasPursuit {
    internal readonly Rectangle Bounds;
    internal readonly int Duration;
    internal readonly CanvasPatch Mark;
    internal readonly CanvasZone Stop;
    internal bool Reached,Tap;
    internal int Frames,Moves,Corrections,Elapsed;
    internal double Last=-1;
    internal CanvasPursuit(Dictionary<string,object> spec,CanvasPatch mark,CanvasPixels pixels,Rectangle current){
        Mark=mark;Bounds=pixels.Area(spec["area"],false);Duration=(int)spec["durationMs"];
        if(spec.ContainsKey("until"))Stop=new CanvasZone((Dictionary<string,object>)spec["until"],pixels,Bounds,Rectangle.Empty,Rectangle.Empty,mark.Feedback);
        if(Duration<400||Duration>5000||!Bounds.Contains(current)||!Bounds.Contains(mark.Seed)||
            Bounds.IntersectsWith(mark.Feedback))throw new ArgumentException("青框须包含原标记和当前图案，且与固定结果区分开。跟随限 400–5000 毫秒。");
    }
    internal object Timing(){return new{frames=Frames,moves=Moves,corrections=Corrections,elapsedMs=Elapsed,stoppedBy=Reached?"until":null,waitMs=0,lagMs=-1};}
    internal bool Accept(Rectangle from,Rectangle to){
        if(from.Size!=to.Size||!Bounds.Contains(from)||!Bounds.Contains(to))return false;
        int dx=Math.Abs(to.X-from.X),dy=Math.Abs(to.Y-from.Y);
        return dx<=Math.Min(64,from.Width)&&dy<=Math.Min(64,from.Height)&&dx*dx+dy*dy<=64*64;
    }
}

sealed partial class Surface {
    bool SafeHover(IntPtr child,int thread){
        int owner;var focus=new FocusState{size=Marshal.SizeOf(typeof(FocusState))};
        return ActiveCanvas&&!SignalStop()&&!PhysicalInput()&&GetWindowThreadProcessId(child,out owner)==thread&&owner==pid&&
            RootOf(child,2)==hwnd&&GetGUIThreadInfo((uint)thread,ref focus)&&focus.capture==IntPtr.Zero&&focus.move==IntPtr.Zero&&focus.menu==IntPtr.Zero;
    }
    internal void FollowMark(CanvasPursuit p,CanvasPixels initial,Rectangle start,IntPtr child,Func<bool> live,Action started){
        int owner;int thread=GetWindowThreadProcessId(child,out owner);
        double begin=FlashCamera.Clock(),deadline=begin+p.Duration;
        Rectangle prior=start;var lastSent=Rectangle.Empty;
        Func<bool> keep=()=>live()&&FlashCamera.Clock()<deadline&&ActiveCanvas&&!SignalStop()&&!PhysicalInput();
        try{
            if(thread==0||owner!=pid||!SafeHover(child,thread)||!keep()||initial.Age>160)throw new OperationCanceledException();
            int precise=0;
            while(FlashCamera.Clock()<deadline&&p.Frames<240&&p.Moves<120){
                if(!keep()||!SafeHover(child,thread))throw new SignalIssue("track-owner","跟随窗口或焦点已改变，已停止。");
                var image=CanvasRead();Rectangle found;double readAt=FlashCamera.Clock();
                if(readAt>=deadline)break;
                if(!initial.SameSize(image)||p.Mark.Find(image,keep,out found)!="candidate")
                    throw new SignalIssue("track-lost","无法唯一重找图案，已停止悬停。");
                if(!p.Accept(prior,found)||image.Age>140||p.Last>=0&&readAt-p.Last>200)
                    throw new SignalIssue("track-limit","图案越界、移动过快或读数间隔过长，已停止。");
                if(p.Tap){
                    int dx=Math.Abs(prior.X-found.X),dy=Math.Abs(prior.Y-found.Y);
                    bool aligned=dx<=Math.Max(1,found.Width/8)&&dy<=Math.Max(1,found.Height/8)&&image.Age<=70&&
                        SignalTarget(image,found)==child&&(p.Last<0||readAt-p.Last<110);
                    precise=aligned?precise+1:0;
                }
                p.Last=readAt;p.Frames++;prior=found;
                if(p.Stop!=null){
                    int status=p.Stop.State(image);
                    if(status!=0){
                        if(status<0||p.Moves==0)throw new SignalIssue("drive-gate","停止信号已出现或处于阈值附近，已停止跟随。");
                        p.Reached=true;break;
                    }
                }
                if(p.Tap){
                    if(precise>=3){
                        if(!keep()||image.Age>70||!SafeHover(child,thread)||SignalTarget(image,found)!=child)
                            throw new SignalIssue("track-limit","目标离开本次核对范围。未点击。");
                        SignalInput(image,found,child,"tap",null,null,()=>keep()&&image.Age<=80,started);
                        p.Moves=1;return;
                    }
                }else if(p.Frames>=2&&found!=lastSent){
                    IntPtr position,reply;
                    if(HitClient(image,found,out position)!=child||!SafeHover(child,thread)||!keep()||image.Age>150)
                        throw new SignalIssue("track-owner","图案所在子窗口或输入归属已变。");
                    if(p.Moves==0)started();
                    if(CanvasMessage(child,0x200,IntPtr.Zero,position,0x22,85,out reply)==IntPtr.Zero)
                        throw new InvalidOperationException("原窗口未确认悬停消息。");
                    if(!lastSent.IsEmpty)p.Corrections++;lastSent=found;p.Moves++;
                }
                if(FlashCamera.Clock()+16>=deadline)break;
                Thread.Sleep(16);
            }
            if(p.Moves==0)throw new SignalIssue("track-lost","未持续读到符合要求的目标，本次没有发送输入。");
        }finally{
            p.Elapsed=(int)(FlashCamera.Clock()-begin);
            if(p.Moves>0)p.Mark.Used=true;
        }
    }
}
