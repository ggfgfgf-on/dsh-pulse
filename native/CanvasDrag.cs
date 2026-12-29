using System;
using System.Diagnostics;
using System.Drawing;
using System.Threading;

// A drag is one reviewed operation with one receipt, not a series of taps.
sealed class CanvasDrag {
    internal readonly CanvasPatch Destination;
    internal readonly Rectangle End;
    internal int Moves;internal bool ReleaseUncertain;
    internal CanvasDrag(CanvasPatch destination,Rectangle end,Rectangle start){
        if(end.IsEmpty||start.IntersectsWith(end)||destination==null||destination.Used)
            throw new InvalidOperationException("拖动需要两个分开的、未使用的标记。");
        Destination=destination;End=end;
    }
    internal void Draw(Bitmap view,Rectangle start){
        using(var g=Graphics.FromImage(view))using(var arrow=new Pen(Color.Magenta,4)){
            g.DrawRectangle(arrow,End);arrow.EndCap=System.Drawing.Drawing2D.LineCap.ArrowAnchor;
            g.DrawLine(arrow,start.X+start.Width/2,start.Y+start.Height/2,End.X+End.Width/2,End.Y+End.Height/2);
        }
    }
}

sealed partial class Surface {
    static bool PhysicalInput(){
        foreach(int key in new[]{1,2,4,16,17,18,91,92})if(GetAsyncKeyState(key)<0)return true;
        return false;
    }
    void DragInput(CanvasPixels frame,Rectangle box,CanvasDrag drag,CanvasSignal signal,IntPtr child,int thread,
                   IntPtr origin,Func<bool> live,Action started){
        var end=drag.End;IntPtr stop;
        if(HitClient(frame,end,out stop)!=child)throw new InvalidOperationException("拖动起点和终点必须在同一个子窗口。");
        int x=box.X+box.Width/2,y=box.Y+box.Height/2,dx=end.X+end.Width/2-x,dy=end.Y+end.Height/2-y;
        int count=Math.Max(8,Math.Min(32,1+Math.Max(Math.Abs(dx),Math.Abs(dy))/18));
        var path=new Rectangle[count];var positions=new IntPtr[count];
        for(int i=0;i<count;i++){
            if(!live()||SignalStop()||PhysicalInput())throw new OperationCanceledException();
            path[i]=new Rectangle(x+dx*(i+1)/count-3,y+dy*(i+1)/count-3,6,6);
            if(HitClient(frame,path[i],out positions[i])!=child)throw new InvalidOperationException("拖动路径跨过其他窗口或控件，未按下。");
        }
        if(stop!=positions[count-1]||!live()||frame.Age>600||!ActiveCanvas||PhysicalInput()||SignalStop())throw new OperationCanceledException();
        IntPtr last=origin,reply;int owner;var elapsed=Stopwatch.StartNew();
        Func<bool> current=()=>live()&&ActiveCanvas&&!SignalStop()&&!PhysicalInput()&&elapsed.ElapsedMilliseconds<1400;
        started();
        try{
            if(CanvasMessage(child,0x201,new IntPtr(1),origin,0x22,180,out reply)==IntPtr.Zero)throw new OperationCanceledException();
            for(int i=0;i<count;i++){
                if(!current())throw new OperationCanceledException();
                if(i==count/2||i==count-1){
                    var image=CanvasRead();Rectangle observed;
                    if(!frame.SameSize(image)||drag.Destination.Find(image,current,out observed)!="candidate"||observed!=end)
                        throw new InvalidOperationException("拖动终点不再稳定。");
                    if(signal!=null)signal.CheckVeto(image);
                }
                IntPtr next;
                if(HitClient(frame,path[i],out next)!=child||next!=positions[i]||!current()||
                   GetWindowThreadProcessId(child,out owner)!=thread||owner!=pid)throw new OperationCanceledException();
                last=next;
                if(CanvasMessage(child,0x200,new IntPtr(1),next,0x22,100,out reply)==IntPtr.Zero)throw new OperationCanceledException();
                drag.Moves++;if(i+1<count)Thread.Sleep(11);
            }
            if(!current())throw new OperationCanceledException();
        }finally{
            // Release only on the same child; lack of acknowledgement keeps the action unresolved.
            drag.Destination.Used=true;drag.ReleaseUncertain=true;
            if(GetWindowThreadProcessId(child,out owner)!=thread||owner!=pid||RootOf(child,2)!=hwnd||
               CanvasMessage(child,0x202,IntPtr.Zero,last,0x22,200,out reply)==IntPtr.Zero)
                throw new InvalidOperationException("无法核实原窗口是否已收到释放消息。请人工核对。");
            drag.ReleaseUncertain=false;
        }
    }
}
