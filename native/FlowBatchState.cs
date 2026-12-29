using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Threading.Tasks;

static partial class FlowStore {
    // A batch and its current tail share the atomic DPAPI record. No second cursor can lag a write.
    internal sealed class BatchState {
        public string Context,Slot,Header,Source,Binding;
        public string[] Numbers,Headers,Destinations,Owners;
        public int Position;
        public bool Ready;
        public BatchState(){}
        internal int Left {get{return Numbers.Length-Position;}}
        internal string Caption {get{return "表格批次 · 第 "+(Position+1)+" / "+Numbers.Length+" 条";}}
        internal void Validate(Ticket t){
            if(Owners==null||Owners.Length<2||Owners.Length>FlowLimits.Letters.Length||!t.ColumnSet||!t.ExactBindings||t.Gather!=null||t.Business!=null||t.Pins==null||
                Context==null||Context.Length!=64||!FlowLimits.Slot(Slot)||
                !Surface.ColumnText(Header)||String.IsNullOrEmpty(Source)||String.IsNullOrEmpty(Binding)||
                Numbers==null||Numbers.Length<2||Numbers.Length>64||Position<0||Position>=Numbers.Length||
                !Numbers.All(Surface.ColumnText)||Numbers.Distinct(StringComparer.OrdinalIgnoreCase).Count()!=Numbers.Length||
                Headers==null||Headers.Length<1||Headers.Length>32||!Headers.All(Surface.ColumnText)||
                Headers.Distinct(StringComparer.OrdinalIgnoreCase).Count()!=Headers.Length||Destinations==null||
                Destinations.Length!=Headers.Length||Destinations.Any(d=>!FixedRole(d)||Operation(d)!="fill")||
                Destinations.Distinct().Count()!=Headers.Length)throw new InvalidDataException();
            if(Ready){
                if(t.State!="matched"&&!(t.Operation=="grid-scroll"&&(t.State=="pending"||t.State=="reviewed"||t.State=="unsent"))||t.Rest!=null||Position==0)throw new InvalidDataException();
                return;
            }
            if(t.Rest==null){if(!t.Unresolved&&t.State!="reviewed")throw new InvalidDataException();return;}
            int offset=Headers.Length-TailCount(t);
            if(offset<0||t.Rest.Deferred.Length!=0||t.Rest.Steps.Where((s,i)=>s.Destination!=Destinations[offset+i]||
                !FixedRole(s.Source)||Operation(s.Source)!="cell"||!String.IsNullOrEmpty(s.Literal)).Any())throw new InvalidDataException();
        }
    }
    internal static bool HasRemainder(Ticket t){return t!=null&&(t.Rest!=null||t.Batch!=null);}
    static string[] BatchOwners(List<FlowField> fields){
        var pin=new Ticket{Run="batch-owners/1"};
        return fields.Select(f=>f.Window).Distinct().OrderBy(w=>w.Slot).Select(w=>pin.Mark(w.Slot+"/"+w.QueueBinding)).ToArray();
    }
    internal static void MatchBatchWindows(Ticket t,List<FlowField> fields){
        if(t==null||t.Batch==null||!t.Batch.Owners.SequenceEqual(BatchOwners(fields)))
            throw new InvalidOperationException("原表或接收窗口已变化。请按原槽位选择相同的窗口，再重读记录。");
    }
    internal static Ticket StageBatch(string expected,BatchState next,FlowStep[] steps,List<FlowField> snapshot,Func<bool> live){
        using(Lock()){
            var previous=Previous();
            if(Ref(previous)!=expected||WaitingBusiness(previous)||previous!=null&&(previous.Unresolved||previous.Rest!=null))
                throw new InvalidOperationException("原任务已变化，请重新核对上次操作。");
            var prior=previous==null?null:previous.Batch;
            if(prior!=null)MatchBatchWindows(previous,snapshot);
            next.Owners=BatchOwners(snapshot);
            if(prior!=null&&(!prior.Ready||prior.Context!=next.Context||prior.Slot!=next.Slot||prior.Source!=next.Source||
                prior.Header!=next.Header||prior.Position!=next.Position||!prior.Numbers.SequenceEqual(next.Numbers))||
                prior==null&&next.Position!=0||next.Ready||steps.Length!=next.Headers.Length||steps.Any(s=>!s.FromColumn))
                throw new InvalidOperationException("当前编号或上次批次的范围已变化，未替换原记录。");
            if(!live())throw new OperationCanceledException();
            var run=Guid.NewGuid().ToString("N");
            var t=new Ticket{Run=run,Origin=prior==null?run:previous.Origin,Ordinal=prior==null?1:checked(previous.Ordinal+1),
                State="unsent",Operation="batch-draft",Window=next.Slot,Position=1,Count=steps.Length,Revision=1,
                When=DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"),ColumnSet=true,ExactBindings=true,Batch=next,
                Rest=new Edition{Revision=1,Saved="本条未派发列",Steps=steps.Select(ForResume).ToArray()}};
            t.Pins=WindowPins(t,snapshot.Select(f=>f.Window));next.Validate(t);
            if(prior==null){ArchiveFile(previous);KeepReceipt(previous);}else JoinTrail(t,previous);
            if(!live())throw new OperationCanceledException();
            Put(Last,t,true);return t;
        }
    }
    internal static void CompleteColumn(Ticket t,string state){
        if(!t.ColumnTransfer||t.Batch==null||t.Rest!=null||state!="matched")return;
        if(t.Batch.Position+1==t.Batch.Numbers.Length){t.Batch=null;return;}
        t.Batch.Position++;t.Batch.Ready=true;
    }
}

sealed partial class FlowDesk {
    async Task<string> BatchScope(int rev){
        if(!linked)throw new InvalidOperationException("加密批次需在原 DSH 会话和工作区使用。");
        var reply=await Exchange(rev,new{action="batch-scope"},"无法核对原会话和工作区，未继续批次。");
        var scope=LinkText(reply,"scope",64);
        if(scope.Length!=64||!Current(rev))throw new OperationCanceledException();
        return scope;
    }
    async Task<bool> CheckBatchScope(FlowPlan p,int rev){
        if(p.BatchContext==null)return true;
        building=true;Buttons();
        try{
            string scope=await BatchScope(rev);
            if(scope!=p.BatchContext)throw new InvalidOperationException("会话或工作区已变。请回到原会话核对加密批次。");
            return Current(rev)&&plan==p&&!p.Expired&&!HasWords;
        }catch(Exception ex){if(Current(rev))notice.Text=Reason(ex);return false;}
        finally{building=false;if(!ended)Buttons();}
    }
    static RowQueue QueueFrom(FlowStore.Ticket prior,string context){
        var b=prior.Batch;
        if(b==null||b.Context!=context)throw new InvalidOperationException("这份批次属于其他会话或工作区。请回原处继续；无法返回时可在「本机数据」单独放弃批次余项。");
        if(prior.Unresolved||prior.State=="reviewed"&&prior.Operation!="grid-scroll")throw new InvalidOperationException("存在归属未确认的写入。请核对原号；不能由人工结束核对推定整条完成。");
        return new RowQueue{Context=context,Slot=b.Slot,Header=b.Header,Source=b.Source,Binding=b.Binding,Numbers=b.Numbers,
            Headers=b.Headers,Destinations=b.Destinations,Position=b.Position,Last=FlowStore.Ref(prior),Ready=b.Ready,
            Started=b.Ready?0:b.Headers.Length-FlowStore.TailCount(prior)};
    }
}
