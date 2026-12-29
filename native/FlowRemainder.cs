using System;
using System.Collections.Generic;
using System.Linq;
using System.Windows.Forms;

// One panel-local remainder. Never replay a prefix, including any call whose
// outcome is not known. A different layout must be shown for explicit rebinding.
sealed partial class FlowDesk {
    sealed class Remainder {
        internal string[] Lines,OriginalPage;
        internal int[] DisplayNumbers;
        internal string[] Deferred=new string[0];
        internal bool ByName;
        internal SelectedPage Landing;
        internal int Intention;
        internal int Binding,Done;
        internal bool Unknown;
        internal FlowStore.Edition Labels;
        internal Comparison Check;
        internal string Skill,Stamp,Checkpoint;
        internal FlowStore.Carry[] Guards;internal string Origin;internal int Completed;
        internal FlowStore.WebPin[] WebLeft;
        internal bool Collecting;
        internal bool Pinned {get{return Collecting||Guards!=null&&Guards.Length>0||WebLeft!=null&&WebLeft.Length>0;}}
    }
    Remainder remainder;
    readonly Button rest=new Button();
    void RestButton(){
        rest.Enabled=!busy&&!building&&remainder!=null;
        diagnose.Enabled=!busy&&!building&&!held&&!HasWords&&!SpeechPending&&remainder!=null&&!remainder.Collecting&&remainder.Check!=null&&remainder.Binding==bindings&&remainder.Intention==intention;
        rest.Text=remainder==null?"续做剩余":"续做剩余 "+(remainder.Lines.Length+remainder.Deferred.Length)+" 步";
        ask.Text=remainder==null?"规划固定清单":"仅重排剩余";
    }
    void ForgetRest(){correctionVersion=null;remainder=null;RestButton();}
    void KeepRest(FlowPlan p,int generation,List<FlowField> original,string skill,string stamp,bool restore,int originalIntent){
        var remaining=p.UnsentAt(p.Index+(p.Dispatched?1:0)).Select(s=>s.Script).ToArray();
        var deferred=p.NextPage;bool byName=remaining.Length==0&&deferred.Length>0;
        if(byName)remaining=Segments(AdvancePage(deferred),out deferred);
        correctionVersion=null;remainder=null;
        if(remaining.Length>0){
            remainder=new Remainder{Intention=originalIntent,Lines=remaining,Deferred=deferred,ByName=byName,Binding=generation,Done=p.Index,Unknown=p.Dispatched,Skill=skill,Stamp=stamp};
            remainder.Guards=p.Guards;remainder.Origin=p.ParentRun??p.RunId;
            remainder.Collecting=p.Collecting&&p.Index+(p.Dispatched?1:0)<p.Inputs.Length+p.LaterWeb.Length;
            remainder.Completed=p.StartAt+p.Index+(p.Dispatched?1:0);
            remainder.DisplayNumbers=p.TailNumbers(p.Index+(p.Dispatched?1:0));
            remainder.WebLeft=p.WebTail(p.Index+(p.Dispatched?1:0));
            if(byName&&p.PageChanged&&!p.Dispatched)remainder.OriginalPage=p.NextPage.ToArray();
            if(p.PageChanged){
                int targetStep=p.Dispatched?p.Index:p.Index-1;
                if(targetStep>=0&&targetStep<p.Steps.Count&&p.Steps[targetStep].After!=null&&(p.Steps[targetStep].Op=="tab"||p.Steps[targetStep].Op=="scroll"))remainder.Landing=new SelectedPage(p.Steps[targetStep],original);
            }
            if(!byName)try{remainder.Labels=FlowStore.Temporary(remaining,original);}catch(ArgumentException){remainder.Labels=null;}
            if(!byName&&!p.PageChanged){
                remainder.Check=new Comparison{Binding=generation,Baseline=new Dictionary<FlowField,string>(p.Expected)};
            }
        }
        if(restore&&!byName&&generation==bindings&&String.IsNullOrWhiteSpace(editor.Text))Edit(String.Join(Environment.NewLine,remaining.Concat(deferred)));
        if(remaining.Length>0&&!restore&&!p.PageChanged)stage.Text="旧方案没有自动载入。可用「续做剩余」取回未派发步骤。";
        RestButton();
    }
    void ContinueRemaining(){
        if(!CanStart(false)||remainder==null)return;
        var pending=remainder;
        try{
            using(FlowStore.Lock()){
                var last=FlowStore.Previous();
                if(last!=null&&last.Unresolved){notice.Text="原操作结果未决，请先点「核对上次」。不会自动重发。";return;}
                if(pending.Checkpoint!=null&&pending.Checkpoint!=FlowStore.Ref(last))throw new InvalidOperationException("断点已改变，请重新恢复。");
            }
            bool conflict=pending.Intention!=intention||!String.IsNullOrWhiteSpace(editor.Text)&&editor.Text!=String.Join(Environment.NewLine,pending.Lines.Concat(pending.Deferred));
            if(conflict){
                if(!Confirm("继续原来的未派发步骤？","任务描述或草稿已改变。保留现有描述，只将下列旧步骤载入为草稿。",String.Join(Environment.NewLine,pending.Lines.Concat(pending.Deferred)),"载入旧余项"))return;
                Remember();
            }
            InvalidatePlan("");int rev=revision;
            if(pending.Landing!=null){
                if(!pending.Landing.Matches(CurrentWindows()))throw new InvalidOperationException("请重新选择原来的窗口，再续做该页。");
                AfterBoundary(pending.Landing,rev,bindings);return;
            }
            if(fields.Count==0)throw new InvalidOperationException("请先读取窗口控件。");
            string[] lines=pending.Lines;
            if(pending.ByName){
                if(selectedPage==null)throw new InvalidOperationException("请先确认原标签页再继续。");
                lines=ResolveNamedPage(lines,fields);
            }else if(pending.Binding!=bindings){
                if(pending.Labels==null)throw new InvalidOperationException("原窗口存在重名字段，不能按旧编号续做。请按新窗口重建剩余步骤。");
                using(var window=new SkillWindow("未派发的步骤",new[]{pending.Labels},fields,Font,pending.Checkpoint!=null)){
                    detail=window;
                    try{
                        if(window.ShowDialog(this)!=DialogResult.OK||!Current(rev)||window.Draft==null)return;
                        lines=window.Draft;
                    }finally{detail=null;}
                }
            }
            AttachRemaining(pending,lines);
            State("staged","已排除 "+pending.Done+" 个核对完成的步骤"+(pending.Unknown?"和 1 个已派发待核对的步骤":"")+(pending.Pinned?"。保持原交接关系，请直接预演；切换任务先清空步骤。":"。请按新目标修改后重新预演。"),0,lines.Length);
        }catch(Exception e){notice.Text=Reason(e);}
    }
    string[] requestedOrder;
    void RequestOrder(){
        var snapshot=remainder;
        if(snapshot!=null&&snapshot.Collecting){notice.Text="跨页取值期间保留原顺序。请先完成当前网页段。";return;}
        if(snapshot!=null&&(snapshot.ByName||snapshot.Deferred.Length>0)){notice.Text="跨页计划不交给模型重排。请手工修改当前页，或等待下一页重新定位。";return;}
        if(snapshot==null||snapshot.Binding!=bindings||snapshot.Intention!=intention||snapshot.Landing!=null){notice.Text="请先点「续做剩余」核对当前目标。";return;}
        if(snapshot.Lines.Length<2){notice.Text="只剩一步。请直接续做或编辑后预演。";return;}
        if(editor.Text.Length>0&&!editor.Lines.Where(x=>!String.IsNullOrWhiteSpace(x)).SequenceEqual(snapshot.Lines)){
            notice.Text="草稿已有手动改动。请直接预演修改，或点「续做剩余」再重排。";return;
        }
        try{
            using(FlowStore.Lock()){
                var last=FlowStore.Previous();
                if(last!=null&&last.Unresolved)throw new InvalidOperationException("先核对上次操作，再请求重排。");
                if(snapshot.Checkpoint!=null&&(!protectDraft.Checked||FlowStore.Ref(last)!=snapshot.Checkpoint)||snapshot.Checkpoint==null&&last!=null&&last.Rest!=null)
                    throw new InvalidOperationException("断点已改变，请先恢复未派发清单。");
            }
            string objective=String.IsNullOrWhiteSpace(goal.Text)?"保留读写依赖，在可行时减少独立步骤之间的窗口切换。":goal.Text;
            var items=snapshot.Lines.Select(s=>FlowStep.Parse(s,fields)).ToArray();
            if(items.Any(s=>s.NativeSource))throw new InvalidOperationException("列表或表格转填只按原顺序在本机逐步核对，不能交给模型重排。");
            var order=items.Select((s,i)=>"S"+(i+1)+" · "+s.Dest.Caption+" · "+(s.From==null?s.Action:"转填自 "+s.From.Caption)).ToArray();
            InvalidatePlan("");
            if(!Confirm("仅重排未派发步骤","只发送下列目标、操作和标签。模型只能重排这些编号，不能添加操作或替换内容。",objective+Environment.NewLine+String.Join(Environment.NewLine,order),"请求重排"))return;
            mode.SelectedIndex=0;requestedOrder=snapshot.Lines.ToArray();token=Guid.NewGuid().ToString("N");until=clock.ElapsedMilliseconds+20000;
            State("planning","模型仅重排剩余编号。不会执行，可按 Esc 停止。");
            emit(new{kind="flow-order",token,goal=objective,order});
        }catch(Exception e){notice.Text=Reason(e);}
    }
    static bool Coupled(FlowStep a,FlowStep b){
        if(a.NativeSource||b.NativeSource||a.Bridge!=null||b.Bridge!=null||a.Op=="scroll"||a.Op=="tab"||a.Op=="press"||b.Op=="scroll"||b.Op=="tab"||b.Op=="press")return true;
        if(a.Dest==b.Dest||a.Dest==b.From||b.Dest==a.From)return true;
        return a.Dest.Window==b.Dest.Window&&ControlState.Choice(a.Op)&&ControlState.Choice(b.Op);
    }
    void ReceiveOrder(string reply){
        var source=requestedOrder;
        if(source==null||remainder==null||bindings!=remainder.Binding||!source.SequenceEqual(remainder.Lines))throw new InvalidOperationException();
        var ids=Enumerable.Range(1,source.Length).Select(i=>"S"+i).ToArray();
        var indices=reply.Split(' ').Select(x=>Array.IndexOf(ids,x)).ToArray();
        if(indices.Length!=source.Length||indices.Any(i=>i<0)||indices.Distinct().Count()!=source.Length)throw new InvalidOperationException();
        var parsed=source.Select(s=>FlowStep.Parse(s,fields)).ToArray();
        for(int i=0;i<indices.Length;i++)for(int j=i+1;j<indices.Length;j++){
            if(indices[i]>indices[j]&&Coupled(parsed[indices[i]],parsed[indices[j]])){
                InvalidatePlan("重排会改变转填来源、选项或界面先后，已拒绝。原清单可点「续做剩余」恢复。");return;
            }
        }
        var next=indices.Select(i=>source[i]).ToArray();
        InvalidatePlan("");
        if(next.SequenceEqual(source)){notice.Text="建议顺序与原清单相同，点「续做剩余」查看。";return;}
        string changes=String.Join(Environment.NewLine,indices.Select((i,k)=>"原 "+(i+1)+" → 新 "+(k+1)+"   "+source[i]));
        if(!Confirm("检查剩余步骤的顺序","操作和填写内容均未改变。采纳后更新余项及其已关联的加密断点，重新预演。",changes,"采纳并预演"))return;
        AcceptOrder(remainder,indices);
        Preview();
    }
}
