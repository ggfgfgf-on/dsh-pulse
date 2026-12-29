using System;
using System.Linq;
using System.Collections.Generic;
using System.Threading.Tasks;
using System.Windows.Forms;

sealed partial class FlowDesk {
    internal sealed class PageProgress {
        public int part,total,left;
        public string phase;
    }
    PageProgress webProgress;
    void PublishPage(FlowStore.Ticket t){
        webProgress=t!=null&&t.Rest!=null&&t.Gather!=null&&SameDraft&&FlowStore.Ref(t)==resumeRef?
            new PageProgress{part=t.Gather.Part,total=t.Gather.Parts,left=FlowStore.TailCount(t),phase=t.Unresolved?"unknown":t.Gather.Phase}:null;
        emit(new{kind="flow-web-progress",page=webProgress});
    }
    string pendingWebPhase;
    bool WaitingWebPage {get{return pendingWebPhase=="depart"&&hasTail&&SameDraft;}}
    static string GatherTip(FlowStore.WebStage stage){
        return stage.Caption+(stage.Phase=="depart"?" 待换页。请点「继续换网页」，确认导航后再预演。":
            stage.Phase=="bound"?" 已锁定原配对。请在未变的当前页点「只读预演」。":" 已有落点。请直接点「只读预演」配对当前页，不要重复导航。");
    }
    int SplitWeb(FlowStep[] steps,FlowStep[] imports,string[] later,FlowStore.WebStage prior,List<FlowField> snapshot,out int part,out int total){
        part=total=1;
        if(prior==null&&!steps.Any(s=>s.NewWebPage))return steps.Length;
        if(!protectDraft.Checked)throw new ArgumentException("跨页取值要在换页时保留原任务。请勾选「加密保留余项」后再预演。");
        if(held||hasTail&&!SameDraft)throw new InvalidOperationException("请先核对上次操作或恢复原断点，再继续跨页取值。");
        if(later.Length!=0||selectedPage!=null||steps.Any(s=>s.Op=="tab"||s.Op=="scroll"))
            throw new ArgumentException("多段网页取值请保持原生窗口在同一页。原生滚动或切页请另建任务。");
        if(imports.Length==0||prior==null&&steps[0].NewWebPage)
            throw new ArgumentException("第一段从「取网页行」开始。仅后续段的第一行用「换页取网页行」。");
        if(steps.Take(steps.Length-1).Any(s=>s.Op=="press"))throw new ArgumentException("按钮只能作为最后一步。");
        foreach(var f in steps.SelectMany(s=>new[]{s.Dest,s.From}).Where(f=>f!=null).Distinct())f.RequireBinding();
        if(prior!=null){
            prior.Validate(steps,false);part=prior.Part;total=prior.Parts;
        }else{
            total=1+imports.Count(s=>s.NewWebPage);
            if(total>FlowLimits.Pages)throw new ArgumentException("同一清单最多划分 16 个网页段，共 48 步。请减少换页标记。");
        }
        int cut=Array.FindIndex(steps,1,s=>s.NewWebPage);
        return cut<0?steps.Length:cut;
    }
    sealed class PageDeparture {
        internal FlowStore.Ticket Prior;
        internal FlowStep[] Steps;
        internal List<FlowField> Fields;
        internal string Checkpoint;internal bool Started;
        internal void Check(Func<bool> live){
            if(!live())throw new OperationCanceledException();
            var guards=Prior.Guards??new FlowStore.Carry[0];
            if(guards.Length<1||guards.Length>FlowLimits.Steps)throw new InvalidOperationException("缺少前段原生读回依据，不能换页。");
            foreach(var app in Fields.Select(f=>f.Window.App).Distinct())
                if(!live()||!app.EnabledNow)throw new InvalidOperationException("原窗口已阻塞或失效，请核对弹窗或重读原窗口。");
            var before=guards.Select(g=>Fields.Single(f=>g.Is(f))).ToArray();
            var inspect=Steps.SelectMany(s=>new[]{s.Dest,s.From}).Where(f=>f!=null).Concat(before).Distinct();
            foreach(var group in inspect.GroupBy(f=>f.Window)){
                if(!live()||!group.Key.App.EnabledNow)throw new OperationCanceledException();
                var rows=group.Key.Fresh();
                foreach(var field in group){
                    if(!live())throw new OperationCanceledException();
                    var row=group.Key.Locate(field.Item,rows,field.Item.InitiallyDisabled&&field.Item.Op=="press");
                    foreach(var guard in guards.Where(x=>x.Is(field)))if(!guard.Matches(field,FlowField.Read(row)))
                        throw new InvalidOperationException(field.Key+" 的前段读回值已变化，不能继续换网页。请核对原任务。");
                }
            }
        }
    }
    async Task CheckDeparture(PageDeparture departure,int rev,Func<bool> extra){
        var stop=new System.Threading.CancellationTokenSource();
        try{
            var work=Task.Run(()=>departure.Check(()=>Current(rev)&&!stop.IsCancellationRequested));
            if(await Task.WhenAny(work,Task.Delay(2400))!=work){
                stop.Cancel();ObserveLateFailure(work);throw new InvalidOperationException("复核原窗口超时，未派发导航。");
            }
            await work;
            if(!Current(rev)||!WaitingWebPage||HasWords||departure.Fields!=fields||departure.Checkpoint!=resumeRef||!extra())
                throw new OperationCanceledException();
        }finally{stop.Dispose();}
    }
    async void AdvanceWeb(){
        if(!CanStart()||!WaitingWebPage||held||HasWords)return;
        InvalidatePlan("");int rev=revision;building=true;pendingRoute=null;EnterTransfer();
        try{
            var lines=editor.Lines.Where(l=>!String.IsNullOrWhiteSpace(l)).ToArray();
            var pending=lines.Select(l=>FlowStep.Parse(ParseLocal(l),fields)).ToArray();
            var departure=new PageDeparture{Steps=pending,Checkpoint=resumeRef,Fields=fields};
            using(FlowStore.Lock()){
                var t=departure.Prior=FlowStore.Previous();
                if(t==null||t.Rest==null||t.Unresolved||t.Gather==null||FlowStore.Ref(t)!=resumeRef||FlowStore.WaitingBusiness(t))
                    throw new InvalidOperationException("原任务或断点已变化。请先点「恢复断点」重新核对。");
                t.Gather.Validate(pending,true);FlowStore.CheckRoles(t.Rest,pending,t.Guards??new FlowStore.Carry[0]);
            }
            State("reading","换页前正在核对原窗口和已读回的字段，尚未导航。",0,0,"web-boundary");
            await CheckDeparture(departure,rev,()=>true);
            using(var picker=new WebChooser(this,rev,new FlowStep[0],null,departure)){
                detail=picker;try{picker.ShowDialog(this);}finally{detail=null;}
            }
            if(Current(rev)&&!departure.Started&&resumeRef==departure.Checkpoint)State("partial","未切换网页，原断点保留。可重新点「继续换网页」。",0,0,"web-boundary");
        }catch(Exception e){if(Current(rev))State("stopped",Reason(e));}
        finally{building=false;ExitTransfer();if(!ended)RefreshTicket(true);}
    }
    void ConnectWebMove(FlowStore.Ticket move,string previous){
        if(previous!=null&&SameDraft&&resumeRef==previous){
            if(remainder!=null&&remainder.Checkpoint==previous){
                remainder.Checkpoint=FlowStore.Ref(move);remainder.Completed=move.Ordinal-(move.State=="unsent"?1:0);
            }
            if(restoredPartial)restoredOffset=move.Ordinal-(move.State=="unsent"?1:0);
            ConnectDraft(FlowStore.Ref(move));
        }
        pendingWebPhase=move.Gather.Phase;
    }
}
