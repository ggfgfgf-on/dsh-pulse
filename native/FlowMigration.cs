using System;
using System.Linq;

sealed partial class FlowDesk {
    // The new version retains the untouched prefix and suffix, including pages
    // whose controls no longer exist on screen. Only the reviewed page changes.
    bool SaveMappedPage(string name,FlowPlan p,string stamp){
        var tail=remainder;
        if(tail==null||stamp==null||!String.Equals(tail.Skill,name,StringComparison.OrdinalIgnoreCase))return false;
        if(tail.OriginalPage==null||tail.Binding!=bindings||tail.Stamp!=stamp||tail.ByName||tail.Landing!=null||!p.NextPage.SequenceEqual(tail.Deferred))
            throw new InvalidOperationException("当前只剩部分步骤，请另存新名称，避免覆盖完整技能。");
        var history=FlowStore.Versions(name);var old=history[0];var source=tail.OriginalPage;
        int at=old.Deferred.Length-source.Length;
        if(at<0||source.Length==0||!PageStart(source[0])||!source.SequenceEqual(old.Deferred.Skip(at)))
            throw new InvalidOperationException("原技能的后续页面与当前任务不符。请重新载入或另存新名称。");
        string[] later;var prior=Segments(AdvancePage(source),out later);
        if(prior.Length!=p.Steps.Count||!later.SequenceEqual(p.NextPage))throw new InvalidOperationException("页内数量改变，请另存独立技能。");
        var updated=p.Steps.Select(LabelStep).ToArray();
        for(int i=0;i<prior.Length;i++){
            var left=FutureStep(prior[i]);var right=FutureStep(updated[i]);
            if(FlowStore.LinkKind(left.Destination)!=FlowStore.LinkKind(right.Destination)||FlowStore.Operation(left.Destination)!=FlowStore.Operation(right.Destination)||(left.Source==null)!=(right.Source==null))
                throw new InvalidOperationException("动作或来源类型改变，请另存独立技能。");
        }
        if(prior.SequenceEqual(updated))throw new InvalidOperationException("本页和已保存版本相同，不必重复保存。");
        var diff=String.Join(Environment.NewLine,prior.Select((v,i)=>(i+1)+". "+v+"  →  "+updated[i]));
        updated[0]=PageTag+updated[0];
        var full=old.Deferred.Take(at).Concat(updated).Concat(later).ToArray();
        string[] suffix;Segments(new[]{"起始页"}.Concat(full).ToArray(),out suffix);
        if(!Confirm("保存完整技能 · "+name,"只更新本页。保留前 "+(old.Steps.Length+at)+" 步，后 "+later.Length+" 步。固定文字也会加密保存。",Eviction(history)+diff,"保存为新版本"))return true;
        if(plan!=p||p.Expired||p.Index!=0)throw new InvalidOperationException("预演已改变，请重新预演。");
        int version;using(FlowStore.Lock()){
            version=FlowStore.SaveRevision(name,stamp,old.Steps.Select(s=>s.Flat()).ToArray(),full,old.Lesson);
            tail.Stamp=loadedStamp=FlowStore.Stamp(name);tail.OriginalPage=full.Skip(at).ToArray();
        }
        notice.Text="完整技能已保存第 "+version+" 版。本页改绑已保留，未重复执行先前步骤。";return true;
    }
}
