using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;

static partial class FlowStore {
    internal static string MoveTail(string expected,string[] original,string[] suffix,int[] order,List<FlowField> fields){
        var t=Previous();
        if(t==null||t.Unresolved||t.Rest==null||Ref(t)!=expected)throw new InvalidOperationException("断点状态已变，请先重新读取。");
        if(t!=null&&t.Gather!=null)throw new InvalidOperationException("跨页取值期间不能重排断点。");
        ValidateWindows(t,fields.Select(f=>f.Window));
        var draft=Temporary(original.Concat(suffix),fields);var stored=t.Rest;
        if(!draft.Deferred.SequenceEqual(stored.Deferred)||draft.Steps.Length!=stored.Steps.Length||
            !order.OrderBy(i=>i).SequenceEqual(Enumerable.Range(0,draft.Steps.Length)))throw new InvalidDataException();
        for(int i=0;i<draft.Steps.Length;i++){
            var a=draft.Steps[i];var b=stored.Steps[i];
            if(a.Source!=b.Source||a.Destination!=b.Destination||a.Literal!=b.Literal)
                throw new InvalidOperationException("断点的目标、顺序或内容与本页不符，请恢复原断点再调整。");
        }
        t.OriginalNumbers=Renumber(t.OriginalNumbers,stored.Steps.Length,order);
        stored.Steps=order.Select(i=>stored.Steps[i]).ToArray();t.Revision=checked(t.Revision+1);Put(Last,t,true);return Ref(t);
    }
}

sealed partial class FlowDesk {
    sealed class Comparison {
        internal Dictionary<FlowField,string> Baseline;
        internal int Binding;
        internal static Dictionary<FlowField,string> Snapshot(IEnumerable<FlowField> fields,Func<bool> live){
            var state=new Dictionary<FlowField,string>();
            foreach(var group in fields.GroupBy(f=>f.Window)){
                if(!live())throw new OperationCanceledException();
                var rows=group.Key.Fresh();
                foreach(var field in group){
                    if(!live())throw new OperationCanceledException();
                    state.Add(field,FlowField.Read(group.Key.Locate(field.Item,rows)));
                }
            }
            return state;
        }
        internal static bool Equal(Dictionary<FlowField,string> a,Dictionary<FlowField,string> b){
            return a.Count==b.Count&&a.All(pair=>b.ContainsKey(pair.Key)&&pair.Value==b[pair.Key]);
        }
    }
    readonly Button diagnose=new Button();
    static int[] RepairOrder(FlowStep[] steps,HashSet<FlowField> changes){
        var delayed=new bool[steps.Length];var left=new HashSet<int>(Enumerable.Range(0,steps.Length));
        var result=new List<int>();
        // Changes taint their dependants. Choose ready, unaffected operations first
        // without moving any operation across a read/write or navigation boundary.
        for(int i=0;i<steps.Length;i++){
            delayed[i]=changes.Contains(steps[i].Dest)||steps[i].From!=null&&changes.Contains(steps[i].From)||
                Enumerable.Range(0,i).Any(j=>delayed[j]&&Coupled(steps[j],steps[i]));
        }
        while(left.Count>0){
            int next=left.Where(i=>!left.Any(j=>j<i&&Coupled(steps[j],steps[i]))).OrderBy(i=>delayed[i]).ThenBy(i=>i).First();
            result.Add(next);left.Remove(next);
        }
        return result.ToArray();
    }
    void AcceptOrder(Remainder tail,int[] order){
        if(tail!=remainder||tail.Binding!=bindings||tail.ByName||tail.Landing!=null||tail.Intention!=intention||HasWords||SpeechPending)
            throw new InvalidOperationException("余项或任务已改变，请核对原清单。");
        if(!String.IsNullOrWhiteSpace(editor.Text)&&!editor.Lines.SequenceEqual(tail.Lines.Concat(tail.Deferred)))throw new InvalidOperationException("清单已有修改，请重新核对。");
        var original=tail.Lines;var steps=original.Select(s=>FlowStep.Parse(s,fields)).ToArray();
        if(!order.OrderBy(i=>i).SequenceEqual(Enumerable.Range(0,steps.Length)))throw new InvalidOperationException();
        for(int i=0;i<order.Length;i++)for(int j=i+1;j<order.Length;j++)
            if(order[i]>order[j]&&Coupled(steps[order[i]],steps[order[j]]))throw new InvalidOperationException("此排序会改变操作依赖。");
        var next=order.Select(i=>original[i]).ToArray();
        var lines=String.Join(Environment.NewLine,next.Concat(tail.Deferred));
        if(lines.Length>editor.MaxLength)throw new InvalidOperationException("草稿过长，请分段。");
        using(FlowStore.Lock()){
            var last=FlowStore.Previous();
            if(last!=null&&(last.Unresolved||FlowStore.HasRemainder(last)&&tail.Checkpoint==null))throw new InvalidOperationException("原操作待核对或另有断点。");
            if(tail.Checkpoint!=null){
                if(!protectDraft.Checked)throw new InvalidOperationException("请先恢复加密断点。");
                tail.Checkpoint=FlowStore.MoveTail(tail.Checkpoint,original,tail.Deferred,order,fields);
            }
        }
        ForgetBackup();Edit(lines);mode.SelectedIndex=0;tail.Lines=next;tail.Check=null;
        tail.DisplayNumbers=FlowStore.Renumber(tail.DisplayNumbers,original.Length,order);
        try{tail.Labels=FlowStore.Temporary(next,fields);}catch(ArgumentException){tail.Labels=null;}
        ConnectDraft(tail.Checkpoint);
    }
    sealed class Consequence {
        internal string Before,After;internal int Input=-1;
    }
    // Forecast both suffixes on detached state. No field is read or written here.
    static Consequence[] ProjectTail(FlowStep[] steps,Dictionary<FlowField,string> observed){
        var state=new Dictionary<FlowField,string>(observed);
        var result=new Consequence[steps.Length];var lastWrite=new Dictionary<FlowField,int>();
        for(int i=0;i<steps.Length;i++){
            var s=steps[i];var item=result[i]=new Consequence{Before=state[s.Dest]};
            if(s.Op=="fill"){
                int origin;item.After=s.From==null?s.Value:state[s.From];
                if(s.From!=null&&lastWrite.TryGetValue(s.From,out origin))item.Input=origin;
            }else if(s.Op=="toggle")item.After=s.Value;
            else if(s.Op=="range"){
                var copy=new FlowStep{Dest=s.Dest,Value=s.Value,Before=item.Before};
                item.After=ControlState.Predict(copy);
            }else throw new InvalidOperationException("动作需要独立核对。");
            state[s.Dest]=item.After;lastWrite[s.Dest]=i;
        }
        return result;
    }
    static void ExplainChange(FlowStep[] steps,Dictionary<FlowField,string> before,Dictionary<FlowField,string> after,List<string> lines){
        if(!steps.All(CanRoute)||steps.Any(s=>!before.ContainsKey(s.Dest)||s.From!=null&&!before.ContainsKey(s.From)))return;
        var old=ProjectTail(steps,before);var fresh=ProjectTail(steps,after);
        int changed=0,skipped=0;var detail=new List<string>();
        for(int i=0;i<steps.Length;i++){
            var step=steps[i];var a=old[i];var b=fresh[i];
            if(step.Op=="fill"&&String.IsNullOrWhiteSpace(b.After))throw new InvalidOperationException("余项 "+(i+1)+" 的转填来源变空。请恢复原来源，不能重排后直接写入。");
            bool skip=b.Before==b.After;if(skip)skipped++;
            if(a.Before==b.Before&&a.After==b.After)continue;
            if(a.After!=b.After)changed++;
            string source=b.Input>=0?"，来自余项 "+(b.Input+1):step.From==null?"":"，来自 "+step.From.Key;
            detail.Add("  余项 "+(i+1)+" · "+step.Dest.Caption+source+"：原预期「"+ControlState.Display(step.Op,a.After)+"」 → 新预期「"+ControlState.Display(step.Op,b.After)+"」"+(skip?"，预计跳过":"，需核对写入"));
        }
        lines.Add("按当前值推算："+changed+" 步的预期结果改变，"+skipped+" 步已同值。仍须重新预演。");lines.AddRange(detail);
    }
    async void DiagnoseRemaining(){
        if(!CanStart()||HasWords)return;RefreshTicket(true);if(held)return;
        var tail=remainder;var check=tail==null?null:tail.Check;
        if(check==null||check.Binding!=bindings||tail.ByName||tail.Landing!=null||tail.Intention!=intention){
            notice.Text="本次没有同页的原始预演对照，请重新核对未派发清单。";return;
        }
        string[] original=tail.Lines.ToArray();var anchor=selectedPage;
        if(!String.IsNullOrWhiteSpace(editor.Text)&&!editor.Lines.SequenceEqual(original.Concat(tail.Deferred))){notice.Text="草稿已有修改，请重新预演。";return;}
        InvalidatePlan("",true);int rev=revision;bool passed=false;building=true;State("reading","正在将本页新读数与原预演逐项比较…");
        try{
            var snapshot=fields;var steps=original.Select(s=>FlowStep.Parse(s,snapshot)).ToArray();
            Func<bool> live=()=>Current(rev);
            Func<Dictionary<FlowField,string>> read=()=>{
                if(anchor!=null)anchor.Verify();var values=Comparison.Snapshot(check.Baseline.Keys,live);
                if(anchor!=null)anchor.Verify();return values;
            };
            var one=await Task.Run(read);await Task.Delay(100);if(!live())return;
            var two=await Task.Run(read);if(!live())return;
            if(!Comparison.Equal(one,two))throw new InvalidOperationException("原应用读数仍在变化。等待稳定后重查。");
            var changed=new HashSet<FlowField>(two.Keys.Where(k=>two[k]!=check.Baseline[k]));
            if(changed.Count==0){State("partial","本页当前值与原对照相符。仍须检查原应用回执，再点「续做剩余」。");return;}
            var order=RepairOrder(steps,changed);var lines=new List<string>();
            ExplainChange(steps,check.Baseline,two,lines);
            foreach(var field in changed){
                string reason=steps.Any(s=>s.From==field)?"转填来源":steps.Any(s=>s.Dest==field)?"目标原值":"已处理字段";
                lines.Add(reason+" · "+field.Caption+"："+ControlState.Display(field.Item.Op,check.Baseline[field])+" → "+ControlState.Display(field.Item.Op,two[field]));
            }
            lines.Add("");lines.Add("未派发动作 · 保留来源、覆盖和换页顺序");
            for(int j=0;j<order.Length;j++){var s=steps[order[j]];lines.Add("原 "+(order[j]+1)+" → "+(j+1)+" · "+s.Dest.Caption+" · "+s.Action);}
            bool moved=!order.SequenceEqual(Enumerable.Range(0,steps.Length));
            string summary=(moved?"建议先处理不受影响的独立步骤。":"存在依赖或顺序已合适，保留原顺序。")+(tail.Checkpoint==null?"":"采纳会更新加密断点。")+"仅重新预演。";
            if(!Confirm("核对预演偏差",summary,String.Join(Environment.NewLine,lines),moved?"采用顺序并预演":"按新值预演")||!live())return;
            var final=await Task.Run(read);if(!live())return;
            if(!Comparison.Equal(two,final))throw new InvalidOperationException("确认期间原应用又有变化，本次建议已撤销。");
            AcceptOrder(tail,order);building=false;passed=true;Preview();
        }catch(Exception ex){if(Current(rev))State("stopped",Reason(ex));}
        finally{if(!passed){building=false;if(!ended)Buttons();}}
    }
}
