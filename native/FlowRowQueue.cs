using System;
using System.Collections.Generic;
using System.Linq;
using System.Windows.Forms;

sealed partial class FlowPlan {
    internal string BatchPredecessor,BatchContext;
    internal bool BatchRow;
    internal string BatchName;
}

sealed partial class FlowDesk {
    readonly Button columnAction=new Button();
    // Only a user-protected queue can be reconstructed from the operation journal.
    sealed class RowQueue {
        internal string[] Numbers,Headers,Destinations;
        internal string Slot,Header,Source,Last,Binding,Context,PendingSeek;
        internal int Position,Started;
        internal bool Ready;
        internal FlowStore.BatchState Checkpoint(){
            return new FlowStore.BatchState{Context=Context,Slot=Slot,Header=Header,Source=Source,Binding=Binding,
                Numbers=Numbers,Headers=Headers,Destinations=Destinations,Position=Position};
        }
        internal string Label {get{return "本批第 "+(Position+1)+" / "+Numbers.Length+" 条";}}
        internal string Code {get{return Numbers[Position];}}
        internal ColumnRequest Request(){
            return new ColumnRequest{Slot=Slot,Scope=new Surface.ColumnScope(Header,Code),Numbers=Numbers};
        }
        internal void Remember(Surface.ColumnScope scope,FlowStep[] steps){
            if(steps.Any(s=>!s.FromColumn||s.Dest.Exact&&!s.Dest.Item.CanBind||s.Dest.Item.Ambiguous))
                throw new InvalidOperationException("批量接收框须有唯一名称。重名时请一次只处理一条记录。");
            Binding=scope.Signature;Source=scope.Table;
            Headers=steps.Select(s=>s.From.Item.Label).ToArray();
            Destinations=steps.Select(s=>s.Dest.ResumeKey).ToArray();Started=0;Ready=false;
        }
        internal bool Matches(FlowPlan p){
            if(Ready||p.NextPage.Length!=0||p.Steps.Count+Started!=Headers.Length)return false;
            for(int i=0;i<p.Steps.Count;i++){
                var step=p.Steps[i];int j=i+Started;
                if(!step.FromColumn||step.From.Window.Columns.Signature!=Binding||step.From.Item.Label!=Headers[j]||
                    step.Dest.ResumeKey!=Destinations[j]||step.Before!="")return false;
            }
            return true;
        }
    }
    RowQueue columnQueue;
    string publishedBatch;
    bool hasProtectedQueue;
    void PublishBatch(){
        var q=columnQueue;int total=q==null?0:q.Numbers.Length,done=q==null?0:q.Position;
        string state=q==null?"off":q.Ready?"next":"mapped";
        string key=state+"/"+done+"/"+total;if(ended||key==publishedBatch)return;
        publishedBatch=key;emit(new{kind="flow-batch",state,total,done});
    }
    void DropRows(){columnQueue=null;columnAction.Text=hasProtectedQueue?"接续批次":"按列转填";PublishBatch();}
    static string[] BatchNumbers(string raw,out string issue){
        issue=null;var parts=raw.Replace("\r\n","\n").Replace('\r','\n').TrimEnd('\n').Split('\n');
        if(parts.Length>64){issue="每批最多 64 个编号。";return null;}
        for(int i=0;i<parts.Length;i++){
            issue=ColumnIssue("第 "+(i+1)+" 个编号",parts[i]);if(issue!=null)return null;
        }
        if(parts.Distinct(StringComparer.OrdinalIgnoreCase).Count()!=parts.Length){issue="同批编号不能重复。";return null;}
        return parts;
    }
    ColumnRequest NextRow(FlowStore.Ticket prior,RowQueue q){
        if(q==null||!q.Ready||prior==null||q.Last!=FlowStore.Ref(prior)||prior.Rest!=null||prior.State!="matched"&&!(prior.Operation=="grid-scroll"&&(prior.State=="reviewed"||prior.State=="unsent")))
            throw new InvalidOperationException("上一条记录已变化或未完成核对。请先核对上次操作，不能自动推进。");
        string details=q.Label+" · "+q.Header+" = "+q.Code+Environment.NewLine+
            "请先在原应用核对并保存上一条，打开空白接收表单，本条编号不可见时可另行确认向下查找。"+Environment.NewLine+
            "只复用上次的列对应关系，重新读取值。保存、提交和下一条都不在上次确认内。";
        return Confirm("核对下一条记录","上一条仅核对了输入框。请自行确认业务保存结果。",details,"读取本条并配对")?q.Request():null;
    }
    void BindQueue(FlowPlan p){
        var q=columnQueue;if(q==null)return;
        if(!q.Matches(p))throw new InvalidOperationException("批次只允许已配对的列，接收框须为空。请确认上一条已经保存并打开空白表单。要改配对可清空步骤后另建批次。");
        if(q.Context!=null&&(!p.Persist||p.ResumeRef!=q.Last))throw new InvalidOperationException("请从原加密批次重读，不得脱离断点续填。");
        p.BatchContext=q.Context;
        p.BatchRow=true;p.BatchName=q.Label;p.BatchPredecessor=q.Last;
    }
    void AdvanceQueue(FlowPlan p,int start){
        var q=columnQueue;if(q==null||!p.BatchRow||q.Ready)return;
        if(p.Dispatched){DropRows();notice.Text="本条写入结果未确认，已停止后续批次。请先核对上次操作，未自动补发。";return;}
        if(p.Index<=start){
            if(p.ResumeRef!=null&&p.ResumeRef!=q.Last){
                if(p.ResumeRef.StartsWith(p.RunId+":",StringComparison.Ordinal))q.Last=p.ResumeRef;
            }
            return;
        }
        q.Started+=p.Index-start;q.Last=p.ResumeRef;
        if(p.Index<p.Steps.Count)return;
        if(q.Started!=q.Headers.Length||q.Last==null){DropRows();return;}
        q.Position++;
        if(q.Position==q.Numbers.Length){
            notice.Text="本批 "+q.Position+" 条的输入框已分别读回。请在原应用核对最后一条的保存和业务状态。";DropRows();return;
        }
        q.Ready=true;columnAction.Text="下一条 "+(q.Position+1);
        PublishBatch();
        notice.Text="已核对 "+q.Position+" / "+q.Numbers.Length+" 条输入框。请在原应用保存并打开空白表单，点「下一条」复用配对。"+(q.Context==null?"清空步骤可结束本批。":"清空步骤不删除加密断点。");
    }
}
