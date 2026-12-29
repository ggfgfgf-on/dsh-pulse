using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using System.Threading;

// All anchors are fixed before review. Feedback belongs only to the
// immediately preceding gesture; it never grants a retry or a new target.
sealed class CanvasSequenceDrive {
    internal sealed class Part {
        internal string Gesture,Description,Ref,Label;
        internal CanvasPatch Mark;internal Rectangle Box;internal IntPtr Child;internal int Thread,Number;
        internal int Wait;
        internal Dictionary<string,object> Condition;
    }
    internal readonly List<Part> Parts=new List<Part>();
    internal int Settled,Active,StageMs;
    internal bool Multiple {get{return Parts.Any(p=>p.Ref!=null);}}
    internal void Bind(List<CanvasPatch> marks,Dictionary<string,Rectangle> boxes,CanvasPatch first,Rectangle effect){
        var unique=new List<Part>();
        foreach(var p in Parts){
            p.Mark=p.Ref==null?first:marks.SingleOrDefault(m=>m.Id==p.Ref);
            if(p.Mark==null||p.Mark.Used||!boxes.TryGetValue(p.Mark.Id,out p.Box)||p.Ref!=null&&(p.Mark==first||p.Label!=p.Mark.Label)||
               Multiple&&p.Box.IntersectsWith(effect))throw new ArgumentException("请核对每项的固定标记，须与主橙框分离。");
            var known=unique.FirstOrDefault(x=>x.Mark==p.Mark);
            if(known==null){
                if(unique.Any(x=>x.Box.IntersectsWith(p.Box)||x.Mark.Label==p.Mark.Label))throw new ArgumentException("各锚点须分开且不同名。");
                unique.Add(p);p.Number=unique.Count;
            }else p.Number=known.Number;
            if(Multiple)p.Description+=" · 位置 "+p.Number+"："+p.Mark.Label;
        }
        if(unique.Count!=marks.Count)throw new ArgumentException("请仅保留序列用到的标记。");
    }
    internal void Draw(Bitmap image){
        using(var g=Graphics.FromImage(image))using(var pen=new Pen(Color.Lime,3))using(var font=new Font(FontFamily.GenericSansSerif,15,FontStyle.Bold)){
            foreach(var p in Parts.GroupBy(x=>x.Number).Select(x=>x.First())){
                g.DrawRectangle(pen,p.Box);
                int x=Math.Max(0,Math.Min(image.Width-30,p.Box.Left)),y=p.Box.Top>=30?p.Box.Top-30:Math.Min(image.Height-30,p.Box.Bottom);
                g.FillRectangle(Brushes.Black,x,y,30,30);g.DrawString(p.Number.ToString(),font,Brushes.Lime,x,y);
            }
        }
    }
    internal readonly string FocusKey;
    internal string Overview {get{return String.Join("   ",Parts.Select((p,i)=>(i+1)+"."+ShortName(p.Gesture)+(Multiple?"@"+p.Number:"")));}}
    static string ShortName(string key){
        switch(key){
            case "ArrowLeft":return "向左";case "ArrowRight":return "向右";
            case "ArrowUp":return "向上";case "ArrowDown":return "向下";
            case "wheelUp":return "上滚";case "wheelDown":return "下滚";
            case "PageUp":return "上翻页";case "PageDown":return "下翻页";
            default:return key;
        }
    }
    internal string Description {get{return String.Join(Environment.NewLine,Parts.Select(p=>p.Description));}}
    internal string Review(int attempts){
        return String.Join(Environment.NewLine,Parts.Select((part,i)=>
            (i<Settled?"【已见反馈】":i<attempts?"【已尝试，未核实】":"【未尝试】")+part.Description));
    }
    internal CanvasSequenceDrive(Dictionary<string,object> spec,CanvasPixels seed,Rectangle anchor,Rectangle area){
        if(spec.Count!=3)throw new ArgumentException("序列请只指定 actions、mode 和 maxMs。");
        foreach(var raw in (IEnumerable)spec["actions"]){
            var data=(Dictionary<string,object>)raw;
            var part=new Part{Gesture=(string)data["gesture"],Wait=(int)data["waitMs"],Condition=(Dictionary<string,object>)data["until"]};
            if(data.ContainsKey("anchor")){
                var link=(Dictionary<string,object>)data["anchor"];
                if(Parts.Count==0||!part.Gesture.StartsWith("wheel")||link.Count!=4||(string)link["slot"]!="A"||(string)link["role"]!="canvas")
                    throw new ArgumentException("附加锚点只用于后续滚轮。");
                part.Ref=(string)link["ref"];part.Label=(string)link["label"];
                if(String.IsNullOrWhiteSpace(part.Ref)||String.IsNullOrWhiteSpace(part.Label))throw new ArgumentException("缺少锚点。");
            }
            if(Parts.Count>=16||data.Count!=(part.Ref==null?3:4)||part.Wait<200||part.Wait>2000||
               Array.IndexOf(new[]{"ArrowLeft","ArrowRight","ArrowUp","ArrowDown","PageUp","PageDown","Home","End","wheelUp","wheelDown"},part.Gesture)<0)
                throw new ArgumentException("每项只用方向、翻页、Home、End 或滚轮，反馈等待 200–2000 毫秒。");
            if(!part.Gesture.StartsWith("wheel"))FocusKey=part.Gesture;
            // Future gates cannot be armed against the original image.
            var preview=new CanvasZone(part.Condition,seed,anchor,Rectangle.Empty,Rectangle.Empty,area,true);
            part.Description=(Parts.Count+1)+". "+Surface.InputLabel(part.Gesture)+" → "+preview.Label+"，等候上限 "+part.Wait+" 毫秒";
            Parts.Add(part);
        }
        if(Parts.Count<2)throw new ArgumentException("请列出至少两项，逐项核对反馈。");
    }
}

sealed partial class Surface {
    internal void CheckSeries(CanvasSequenceDrive series,CanvasPixels frame,bool bind){
        if(series==null||!series.Multiple)return;
        foreach(var p in series.Parts){
            var child=SignalTarget(frame,p.Box);int owner,thread=GetWindowThreadProcessId(child,out owner);
            if(thread==0||owner!=pid||!SameInput(child,thread,p.Gesture,false)||!bind&&(child!=p.Child||thread!=p.Thread))
                throw new SignalIssue("drive-anchor","序列锚点的输入归属或焦点变化。");
            if(bind){p.Child=child;p.Thread=thread;}
        }
    }
    void DriveSequence(CanvasDrive drive,CanvasPixels initial,Rectangle anchor,IntPtr child,int thread,
        CanvasSignal trigger,Func<bool> ready,Func<CanvasPixels> sample,Action sent,Func<double> remaining){
        var seq=drive.Series;var area=drive.Stop.Area;var prior=initial;CanvasZone satisfied=null;
        var seen=new List<int[]>{DriveSample(initial,area)};
        for(int index=0;index<seq.Parts.Count;index++){
            var part=seq.Parts[index];seq.Active=index+1;seq.StageMs=0;
            IntPtr active=seq.Multiple?part.Child:child;int source=seq.Multiple?part.Thread:thread;
            Func<bool> valid=()=>ready()&&SameInput(active,source,part.Gesture,false);
            if(remaining()<180){drive.Halt("timeout");return;}
            if(!valid())throw new OperationCanceledException();
            var fresh=sample();
            if(fresh.Change(prior,area)>.01||satisfied!=null&&satisfied.State(fresh)!=1||
               index==0&&trigger!=null&&trigger.State(fresh)!=1){drive.Halt("gate");return;}
            var gate=new CanvasZone(part.Condition,fresh,anchor,Rectangle.Empty,Rectangle.Empty,area,true);
            if(gate.State(fresh)!=0){drive.Halt("gate");return;}
            if(remaining()<180){drive.Halt("timeout");return;}
            double start=FlashCamera.Clock();
            SignalInput(fresh,seq.Multiple?part.Box:anchor,active,part.Gesture,null,trigger,()=>valid()&&FlashCamera.Clock()-start<part.Wait,sent);
            drive.Elapsed=(int)(drive.MaxMs-remaining());
            seq.StageMs=(int)(FlashCamera.Clock()-start);
            drive.Notify(trigger);CanvasPixels last=null;bool changed=false;
            while(remaining()>45&&FlashCamera.Clock()-start+45<part.Wait){
                Thread.Sleep(45);
                if(!valid())throw new OperationCanceledException();
                var next=sample();drive.Frames++;seq.StageMs=(int)(FlashCamera.Clock()-start);
                if(seq.StageMs>=part.Wait||remaining()<=0)break;
                int state=gate.State(next);
                if(next.Change(fresh,area)>=.01)changed=true;
                if(state!=1){last=null;continue;}
                if(last!=null&&last.Age-next.Age<=225&&next.Change(last,area)<.01){
                    var stamp=DriveSample(next,area);
                    if(seen.Exists(x=>SimilarDrive(x,stamp))){drive.Halt("cycle");return;}
                    if(!valid()||FlashCamera.Clock()-start>=part.Wait)break;
                    seen.Add(stamp);satisfied=gate;prior=next;seq.Settled++;
                    drive.Elapsed=(int)(drive.MaxMs-remaining());drive.Notify(trigger);break;
                }
                last=next;
            }
            if(seq.Settled!=index+1){
                seq.StageMs=(int)(FlashCamera.Clock()-start);
                drive.Halt(remaining()<=45?"timeout":!changed?"stalled":last==null?"stage":"unclear");return;
            }
        }
        drive.Halt("complete");
    }
}
