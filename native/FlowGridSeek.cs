using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Automation;

sealed partial class Surface {
    internal sealed class ColumnNotVisible : InvalidOperationException {
        internal ColumnNotVisible():base("没有完整可见的匹配编号。请定位原记录再重读。"){}
    }
    internal sealed class ColumnPage {
        internal string Owner,Table,Mark,Horizontal;
        internal int Height,Width;internal double At;internal bool Found;
        internal AutomationElement Grid;
        internal readonly Dictionary<int,string> Ids=new Dictionary<int,string>();
        internal void Compare(ColumnPage prior,bool moved){
            if(Owner!=prior.Owner||Table!=prior.Table||Height!=prior.Height||Width!=prior.Width||Horizontal!=prior.Horizontal)
                throw new InvalidOperationException("原窗口、表格或编号列已变化，停止查找。");
            if(!moved&&(Mark!=prior.Mark||At!=prior.At))throw new InvalidOperationException("可见记录或滚动位置不稳定。请稍后重读。");
            if(moved&&(At<=prior.At||Ids.Keys.Max()<prior.Ids.Keys.Max()||Ids.Keys.Min()>prior.Ids.Keys.Max()+1||
                Ids.Keys.Min()<prior.Ids.Keys.Min()))throw new InvalidOperationException("向下翻动后未能核对连续的行范围。请按上次操作号核对当前位置。");
        }
        internal void Include(Dictionary<int,string> known){
            foreach(var row in Ids){
                string older;
                if(known.TryGetValue(row.Key,out older)&&older!=row.Value||known.Any(p=>p.Key!=row.Key&&p.Value==row.Value))
                    throw new InvalidOperationException("翻动期间行号与编号不再一一对应。请检查原表，不会转填。");
                known[row.Key]=row.Value;
            }
        }
    }
    internal ColumnPage ObserveColumnPage(ColumnScope scope){
        var page=new ColumnPage{Owner=Tie()};
        try{VisibleColumns(scope,page);}catch(RecordPause e){throw new InvalidOperationException(e.Message);}
        if(Tie()!=page.Owner)throw new InvalidOperationException("读取期间来源窗口已变化。");
        return page;
    }
    internal FlowStore.Ticket ScrollColumns(ColumnScope scope,ColumnPage expected,FlowStore.Ticket prior,string slot,string run,Func<bool> live){
        var fresh=ObserveColumnPage(scope);fresh.Compare(expected,false);
        if(fresh.Found||fresh.At>=100||!live())throw new OperationCanceledException();
        var scroll=(ScrollPattern)fresh.Grid.GetCurrentPattern(ScrollPattern.Pattern);
        using(FlowStore.Lock()){
            var last=FlowStore.Previous();
            if(FlowStore.Ref(last)!=FlowStore.Ref(prior)||FlowStore.WaitingBusiness(last)||last!=null&&(last.Unresolved||last.Rest!=null||last.Batch!=null&&!last.Batch.Ready))
                throw new InvalidOperationException("原操作已变化。未翻动表格。");
            if(!live()||Tie()!=expected.Owner||scroll.Current.VerticalScrollPercent!=expected.At)throw new OperationCanceledException();
            var ticket=FlowStore.BeforeSeek(last,slot,expected.Mark,run);
            if(!live()||Tie()!=expected.Owner||scroll.Current.VerticalScrollPercent!=expected.At||!live()){FlowStore.Finish(ticket,"unsent");return ticket;}
            // Keep the original pending ticket until the form has two consistent landing reads.
            scroll.Scroll(ScrollAmount.NoAmount,ScrollAmount.LargeIncrement);
            return ticket;
        }
    }
}

static partial class FlowStore {
    internal static void MatchSeekWindows(Ticket last,Dictionary<string,Surface> chosen,string table){
        var batch=last.Batch;var pin=new Ticket{Run="batch-owners/1"};
        var owners=chosen.OrderBy(x=>x.Key).Select(x=>pin.Mark(x.Key+"/"+x.Value.Tie()+"/"+(x.Key==batch.Slot?"source/"+table:"recipient")));
        if(!batch.Owners.SequenceEqual(owners))throw new InvalidOperationException("请先选回原表和全部接收窗口。未翻动表格。");
    }
    internal static Ticket BeforeSeek(Ticket last,string slot,string mark,string id){
        bool follow=last!=null&&(last.Batch!=null||last.Operation=="grid-scroll"&&last.State=="matched");
        var next=new Ticket{Run=id,Origin=follow?last.Origin:id,Position=1,Count=1,Ordinal=follow?checked(last.Ordinal+1):1,
            Operation="grid-scroll",State="pending",Window=slot,When=DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"),Revision=1};
        next.Target=next.Mark(mark);
        if(last!=null&&last.Batch!=null){
            next.Batch=last.Batch;next.ColumnSet=next.ExactBindings=true;next.Pins=last.Pins;
        }
        ArchiveFile(last);KeepReceipt(last);JoinTrail(next,last);Put(Last,next,true);return next;
    }
}

sealed partial class FlowDesk {
    static void FinishSeekReference(RowQueue q,FlowStore.Ticket t){
        if(q==null||!q.Ready||t.Operation!="grid-scroll"||t.Unresolved||t.Window!=q.Slot||q.PendingSeek!=t.Run)return;
        q.Last=FlowStore.Ref(t);q.PendingSeek=null;
    }
    async Task<FlowStore.Ticket> SeekRecord(Dictionary<string,Surface> chosen,ColumnRequest request,FlowStore.Ticket prior,RowQueue q,string context,int rev){
        if(!Current(rev)||prior!=null&&prior.Operation=="grid-scroll"&&prior.State=="reviewed")
            throw new InvalidOperationException("上次翻动归属未确认，请手动让编号可见，再重新读取。");
        var app=chosen[request.Slot];
        var scope=request.Scope;var page=await Task.Run(()=>app.ObserveColumnPage(scope));
        if(!Current(rev))throw new OperationCanceledException();
        if(q!=null&&q.Source!=page.Table)throw new InvalidOperationException("来源已换表，请核对原窗口。");
        if(prior!=null&&prior.Batch!=null)FlowStore.MatchSeekWindows(prior,chosen,page.Table);
        scope.Table=page.Table;
        if(page.Found){scope.Landing=page.Mark;return prior;}
        if(page.At>=100)throw new InvalidOperationException("已到表格末尾，未匹配完整编号。请核对原表。");
        string message=request.Slot+" · "+app.RelationLabel()+Environment.NewLine+scope.Header+" = "+scope.Code+Environment.NewLine+
            "只向下查找，不选中行、填写或提交。每次翻动单独记录并两次读回。可见行断开、重复或不稳立即停止，停在当前页。";
        if(!Confirm("当前页没有完整的匹配项","允许在这张原生表格内向下查找最多 6 屏？只对本次查找有效。",message,"向下查找最多 6 屏")||!Current(rev))throw new OperationCanceledException();
        var history=new Dictionary<int,string>();page.Include(history);
        var age=System.Diagnostics.Stopwatch.StartNew();Func<bool> live=()=>Current(rev)&&age.ElapsedMilliseconds<15000;
        for(int i=0;i<6&&live()&&!page.Found&&page.At<100;i++){
            if(context!=null&&await BatchScope(rev)!=context)throw new InvalidOperationException("工作区变化，未继续查找。");
            if(prior!=null&&prior.Batch!=null)FlowStore.MatchSeekWindows(prior,chosen,page.Table);
            if(!live())throw new OperationCanceledException();
            State("reading","正在向下查找第 "+(i+1)+" / 6 屏；尚未填写。");
            string run=Guid.NewGuid().ToString("N");
            if(q!=null)q.PendingSeek=run;
            if(q!=null&&columnQueue!=null&&q.Last==columnQueue.Last)columnQueue.PendingSeek=run;
            var sent=await Task.Run(()=>app.ScrollColumns(scope,page,prior,request.Slot,run,live));
            if(sent.State=="unsent"){
                FinishSeekReference(q,sent);FinishSeekReference(columnQueue,sent);
                throw new OperationCanceledException();
            }
            Surface.ColumnPage first=null,second=null;var settling=System.Diagnostics.Stopwatch.StartNew();
            // Wait for a move, then compare two separate reads of the same new page.
            do{
                if(!live())throw new OperationCanceledException();
                var current=await Task.Run(()=>app.ObserveColumnPage(scope));
                if(!live())throw new OperationCanceledException();
                if(current.Owner!=page.Owner||current.Table!=page.Table||current.Width!=page.Width||current.Height!=page.Height||current.Horizontal!=page.Horizontal)
                    throw new InvalidOperationException("原窗口、表格或编号列已变化，停止查找。");
                if(first!=null&&current.Mark==first.Mark&&current.At==first.At){second=current;break;}
                first=current.At>page.At?current:null;
                var left=300-(int)settling.ElapsedMilliseconds;if(left<=0)break;
                await Task.Delay(Math.Min(left,first==null?16:32));
            }while(live());
            if(!live()||second==null)throw new InvalidOperationException("滚动位置未稳定，请按原号核对。");
            second.Compare(first,false);second.Compare(page,true);second.Include(history);
            using(FlowStore.Lock()){
                var actual=FlowStore.Previous();
                if(!live()||actual==null||FlowStore.Ref(actual)!=FlowStore.Ref(sent)||actual.Operation!="grid-scroll"||actual.State!="pending"||actual.Target!=actual.Mark(page.Mark))
                    throw new InvalidOperationException("本次翻动没有独立核对，未继续查找。");
                actual.Value=actual.Mark(second.Mark);FlowStore.Finish(actual,"matched");prior=actual;
            }
            FinishSeekReference(q,prior);FinishSeekReference(columnQueue,prior);page=second;
        }
        if(!live()||!page.Found)throw new InvalidOperationException("本次查找范围内没有完整匹配。未填写，原表留在当前位置。");
        scope.Landing=page.Mark;
        return prior;
    }
}
