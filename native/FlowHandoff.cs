using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;

sealed partial class FlowDesk {
    internal Action<string> SpeakProgress;
    bool CanReviewGuide(FlowPlan p){
        return p!=null&&!p.Expired&&p.Index==0&&!p.Dispatched&&!p.PageChanged&&p.page==selectedPage&&
            !p.Collecting&&!held&&!HasWords&&(!hasTail||SameDraft)&&OpenRoute(p.Steps.ToArray(),remainder)&&
            !p.Steps.Any(s=>p.Guards.Any(g=>g.Is(s.Dest)));
    }
    bool CanHandOff(FlowPlan p){
        return CanReviewGuide(p)&&remainder==null&&!restoredPartial&&p.ParentRun==null&&p.Guards.Length==0&&!hasTail;
    }
    static Dictionary<FlowField,string> ReadGuide(FlowPlan p,Func<bool> live){
        if(p.page!=null)p.page.Verify();
        var values=Comparison.Snapshot(p.Expected.Keys,live);
        foreach(var g in p.Guards)if(!values.Any(item=>g.Matches(item.Key,item.Value)))
            throw new InvalidOperationException("已确认的前缀或交接值已改变，核对停止。请回原应用检查。");
        if(!live())throw new OperationCanceledException();
        if(p.page!=null)p.page.Verify();
        return values;
    }
    async void HandoffGuide(FlowPlan original,int start){
        if(!CanStart()||pointer==null||pointer.IsDisposed||guided!=start+1||mode.SelectedIndex!=1||plan!=original||!CanHandOff(original)||start<0||start>=original.Steps.Count){
            notice.Text="已接手的余项只可引导核对和更正，不能再次接手。新任务请先预演普通表单。";return;
        }
        var prefix=original.Steps.Take(start).ToArray();var snapshot=fields;
        if(prefix.Any(s=>s.Dest.Exact)||prefix.Select(s=>s.Dest).Distinct().Count()!=prefix.Length){
            notice.Text="前面存在同名目标或重复写入。请从第一步开始逐项核对。";return;
        }
        var tail=original.Steps.Skip(start).ToArray();
        if(tail.Any(s=>prefix.Any(x=>x.Dest==s.Dest))){notice.Text="后续还会改写前面的目标，请从第一步开始逐项核对。";return;}
        int rev=revision;building=true;Buttons();
        Func<bool> live=()=>Current(rev)&&!original.Expired;
        var guideWindow=pointer;
        try{
            var checkedFields=original.Expected.Keys.ToArray();
            var firstRead=await Task.Run(()=>ReadGuide(original,live));
            if(!live()||original!=plan||snapshot!=fields||pointer!=guideWindow||guided!=start+1)return;
            foreach(var step in prefix)if(firstRead[step.Dest]!=step.After)
                throw new ArgumentException(step.Dest.Key+" 尚未达到原预期，不能跳过。请先完成该步或从这一步接手。");
            foreach(var f in checkedFields.Where(x=>prefix.All(s=>s.Dest!=x)))if(firstRead[f]!=original.Expected[f])
                throw new ArgumentException(f.Key+" 的原值已变。请重新预演，不能沿用上次引导。");
            string detailText=String.Join(Environment.NewLine,original.Steps.Select((s,i)=>(i<start?"已核对现值，不重复：":"待执行：")+s.Preview));
            if(original.NextPage.Length>0)detailText+=Environment.NewLine+"原换页动作保留。后续 "+original.NextPage.Length+" 步须换页后再定位和确认。";
            if(!Confirm("从第 "+(start+1)+" 步开始接手","只把后面的 "+tail.Length+" 步转入逐步预演。已相符的前缀不再执行，也不推断由谁完成。",detailText,"只读核对并接手")||!live())return;
            var secondRead=await Task.Run(()=>ReadGuide(original,live));
            if(!live()||original!=plan||snapshot!=fields||pointer!=guideWindow||guided!=start+1||HasWords)return;
            if(!Comparison.Equal(firstRead,secondRead))throw new InvalidOperationException("确认期间有字段变化，未接手。请重新预演。");
            using(FlowStore.Lock()){
                var t=FlowStore.Previous();if(t!=null&&(t.Unresolved||FlowStore.HasRemainder(t)||FlowStore.WaitingBusiness(t)))
                    throw new InvalidOperationException("原任务状态已改变，请先核对上次操作。");
            }
            if(!live())return;
            var scripts=tail.Select(s=>s.Script).ToArray();
            var remaining=scripts.Concat(original.NextPage).ToArray();
            if(start>0){
                var pins=prefix.Select(s=>FlowStore.Carry.Make(s.Dest,s.After)).ToArray();
                var labels=FlowStore.Temporary(remaining,snapshot);
                remainder=new Remainder{Intention=intention,Binding=bindings,Lines=scripts,Deferred=original.NextPage.ToArray(),Guards=pins,Done=start,Completed=0};
                remainder.Labels=labels;
                remainder.DisplayNumbers=original.TailNumbers(start);
                loadedName=loadedStamp=null;restoredPartial=true;restoredOffset=start;recipes.Text="";
            }
            ForgetBackup();InvalidatePlan("");Edit(String.Join(Environment.NewLine,remaining));draftNumbers=original.TailNumbers(start);mode.SelectedIndex=2;
        }catch(Exception e){if(Current(rev))notice.Text=Reason(e);return;}
        finally{building=false;if(!ended)Buttons();}
        if(!ended&&!SpeechPending)Preview();
    }
    bool HandleGuideWords(string words){
        words=words.TrimEnd('？','?').TrimEnd();
        if(GuideQuery(words))return true;
        if(words=="从这里接手"||words=="从这里接着做"||words=="你来接手"){
            if(mode.SelectedIndex==1&&pointer!=null&&plan!=null&&guided>0&&!SpeechPending)HandoffGuide(plan,guided-1);
            else notice.Text="请先用引导标出需要接手的那一步，再点「从这步接手」。";
            return true;
        }
        bool read=words=="播报进度"||words=="读一下进度";
        if(!read&&words!="还剩几步"&&words!="做到哪了"&&words!="下一步是什么")return false;
        string message;
        if(busy||building||detail!=null)message="正在等当前操作返回。请先核对上次结果。";
        else if(held)message="有待核对的操作，请按原操作号确认。";
        else{
            try{
                var left=CorrectionRows();
                if(left.Length==0)message=hasTail?"请先恢复原断点。":"没有可确认的待办步骤。";
                else{
                    int at=mode.SelectedIndex==1&&pointer!=null&&guided>0&&plan!=null?Math.Max(0,guided-1-plan.Index):0;
                    if(at>=left.Length)at=0;
                    var s=left[at];
                    message="当前页还有 "+left.Length+" 步。"+(at>0?"引导第 "+(at+1)+" 步：":"下一步：")+s.Dest.Key+"，"+s.Action+"。";
                }
            }catch{message="当前草稿需要重新核对。";}
        }
        notice.Text=message;
        if(read&&SpeakProgress!=null&&!SpeechPending&&!busy&&!building&&detail==null){
            if(micLease==null||micLease.Pair==null||!micLease.Pair.Paired)notice.Text+=" 播报请先关麦，再勾选降回声并开麦。";
            else SpeakProgress(message);
        }
        return true;
    }
}
