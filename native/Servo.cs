using System;
using System.Diagnostics;
using System.Linq;
using System.Threading;
using System.Windows.Automation;

// A user-selected UIA scroll axis only. No pointer, keystroke or click operations.
sealed partial class Surface {
    static bool Percent(double n){return !double.IsNaN(n) && n>=0 && n<=100;}
    public static double ServoStep(double current,double target){
        if(!Percent(current)||!Percent(target))throw new ArgumentOutOfRangeException();
        double error=target-current;
        if(Math.Abs(error)<=1.5)return current;
        // Small residual requests go straight to the closest quantised page.
        return Math.Abs(error)<=5?target:current+Math.Sign(error)*Math.Min(16, .72*Math.Abs(error));
    }
    public sealed class ScrollReceipt {
        public int steps; public double start,final,target; public string status;
        public override string ToString(){return String.Format("{0} · {1:F1}% → {2:F1}% / 目标 {3:F1}% · {4} 步",status,start,final,target,steps);}
    }
    public ScrollReceipt ScrollTo(Target requested,int setpoint,Func<bool> valid){
        if(requested==null || requested.Op!="scroll" || !Percent(setpoint))throw new Exception("仅接受 0–100 的滚动目标");
        var time=Stopwatch.StartNew();
        Action guard=delegate{if(!valid()||time.ElapsedMilliseconds>=3000)throw new OperationCanceledException("已停止或超过 3 秒，请核对当前位置");};
        Func<ScrollPattern> locate=delegate{
            guard(); Check();
            var row=Read().SingleOrDefault(e=>e.Op=="scroll" && e.Key==requested.Key && e.Label==requested.Label);
            if(row==null || row.Node.Current.IsPassword || !row.Node.Current.IsEnabled || row.Node.Current.IsOffscreen)throw new Exception("控件变化，已停止");
            var pattern=(ScrollPattern)row.Node.GetCurrentPattern(ScrollPattern.Pattern);
            Check();guard();return pattern;
        };
        var result=new ScrollReceipt{target=setpoint,status="达到步数上限"};
        double last=-1;
        while(result.steps<12){
            var scroll=locate(); double p=scroll.Current.VerticalScrollPercent;
            if(!Percent(p))throw new Exception("无法读取百分比");
            if(result.steps==0)result.start=p;
            result.final=p;
            if(last>=0 && Math.Abs(last-p)>2){result.status="检测到额外移动，已停止";break;}
            var next=ServoStep(p,setpoint);
            if(p==next){result.status="已到达";break;}
            Check();guard();scroll.SetScrollPercent(ScrollPattern.NoScroll,next);result.steps++;
            double newPos=p, prev=p;int stable=0;long sent=time.ElapsedMilliseconds;
            while(time.ElapsedMilliseconds-sent<260){
                guard(); Thread.Sleep(15);guard(); Check();newPos=scroll.Current.VerticalScrollPercent;
                if(!Percent(newPos))throw new Exception("控件读数失效");
                if(Math.Abs(newPos-p)>.01 && Math.Abs(prev-newPos)<.01)stable++;else stable=0;
                if(stable>=2)break;prev=newPos;
            }
            result.final=last=newPos;
            if(stable<2){result.status="目标未稳定或滚动停滞，已停止";break;}
            if(Math.Abs(newPos-setpoint)<=1.5){result.status="已到达";break;}
            if((newPos-p)*(setpoint-p)<=0 || (setpoint-newPos)*(setpoint-p)<0 || Math.Abs(newPos-p)>18){result.status="越过目标或异常位移，已停止";break;}
        }
        guard();Check();return result;
    }
}
