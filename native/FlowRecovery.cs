using System;
using System.IO;
using System.Linq;
using System.Drawing;
using System.Collections.Generic;
using System.Windows.Forms;

static partial class FlowStore {
    // The transition to pending and removal of its action from the recoverable
    // tail share the same atomic record. A crash can lose a proposal, not replay it.
    internal static string Ref(Ticket t){return t==null?null:t.Run+":"+t.Position+":"+t.Revision;}
    static string[] WindowPins(Ticket t,IEnumerable<Surface.FlowWindow> windows){
        // Old readers must fail their window check before offering a replacement for a fixed role.
        string prefix=t.Batch!=null?"queue/1/":t.ExactBindings?"exact/1/":"";
        return windows.Distinct().OrderBy(w=>w.Slot).Select(w=>t.Mark(prefix+w.Slot+"|"+w.Binding)).ToArray();
    }
    static void ValidateWindows(Ticket ticket,IEnumerable<Surface.FlowWindow> windows){
        if(ticket.Pins==null||!ticket.Pins.SequenceEqual(WindowPins(ticket,windows)))
            throw new InvalidOperationException("请在相同槽位重新选择原窗口和列表。进程重开、改名或窗口关系变化不能继承断点。");
    }
    internal static void SetLanding(Ticket ticket,FlowField field,string expected){
        ticket.AnchorKey=ticket.Mark(field.Window.Identity(field.Item));
        ticket.AnchorValue=expected==null?null:ticket.Mark(expected);
    }
    internal static SelectedPage RestoreLanding(Ticket ticket,List<FlowField> snapshot,Func<bool> current){
        ValidateWindows(ticket,snapshot.Select(f=>f.Window));
        CheckPinnedRows(ticket.Rest,snapshot,current);
        if(ticket.AnchorKey==null)return null;
        var anchor=snapshot.SingleOrDefault(f=>(f.Item.Op=="tab"||f.Item.Op=="scroll")&&ticket.Mark(f.Window.Identity(f.Item))==ticket.AnchorKey);
        if(anchor==null||!current())throw new InvalidOperationException("原页签或列表已改变，请先在原应用核对。");
        string value=FlowField.Read(anchor.Resolve());
        if(ticket.AnchorValue==null||ticket.Mark(value)!=ticket.AnchorValue)
            throw new InvalidOperationException("原页签或滚动位置未确认，不能直接恢复此页。请核对原应用，必要时放弃断点后重建。");
        return new SelectedPage(new FlowStep{Dest=anchor,After=value},snapshot);
    }
    internal static void CheckResume(FlowPlan p,Ticket current){
        if(p.BatchRow&&p.Index==0&&Ref(current)!=p.BatchPredecessor)
            throw new InvalidOperationException("上次批次记录已经改变，请先按原号核对。");
        if(current!=null&&current.Batch!=null){
            if(!p.BatchRow||!p.Persist||current.Batch.Context!=p.BatchContext||current.Batch.Ready||current.State=="reviewed"||
                p.ResumeRef!=Ref(current)||!p.Current.FromColumn||p.Current.Before!=""||current.Rest==null)
                throw new InvalidOperationException("批次需从原编号接续，未决或待下一条时不能重新填写。");
        }else if(p.BatchContext!=null)throw new InvalidOperationException("原加密批次已被处理，请重新核对。");
        if(WaitingBusiness(current))throw new InvalidOperationException("存在待查的业务操作，请先按原号查业务回执。未确认前暂停新写入。");
        if(p.Index==0&&p.ParentRun!=null&&p.StartAt>0&&(current==null||current.Origin!=p.ParentRun||
            current.Ordinal-(current.State=="unsent"?1:0)!=p.StartAt&&!HandingOff(p,current)))
            throw new InvalidOperationException("原任务已由其他窗口推进或清除，请核对上次操作。");
        if(p.Index==0&&p.NavigationRef!=null&&(p.NavigationRef!=Ref(current)||!WebMove(current)||current.State!="matched"||p.Input==null||current.Mark(p.Input.Page)!=current.Value))
            throw new InvalidOperationException("导航原号或页面已变化，请重读后再预演。");
        if(current!=null&&current.Unresolved&&!HandingOff(p,current))throw new InvalidOperationException("请先核对上次操作。未决动作不会自动重发。");
        if(p.ResumeRef!=null&&p.ResumeRef!=Ref(current))throw new InvalidOperationException("断点已被另一窗口推进或清除，请重新读取断点。");
        if(current!=null&&current.Rest!=null&&!p.Persist)throw new InvalidOperationException("原断点不能被新清单覆盖，请先恢复或明确放弃。");
        if(current!=null&&current.Rest!=null&&p.ResumeRef!=Ref(current))
            throw new InvalidOperationException("本机有未完成的断点。请先点「恢复断点」载入或放弃。");
        if(current!=null&&current.Rest!=null){
            ValidateWindows(current,p.Windows);
            if(!(current.Guards??new Carry[0]).Select(g=>g.Signature).SequenceEqual(p.Guards.Select(g=>g.Signature)))
                throw new InvalidOperationException("交接来源校验已改变，请重新载入原断点。");
            CheckRoles(current.Rest,p.UnsentAt(p.Index),p.Guards);
            CheckGather(current,p);
            p.VerifyPins(current.WaitingRows);
            if(!current.Rest.Deferred.SequenceEqual(p.NextPage))
                throw new InvalidOperationException("恢复后的交接动作或后续页已改变，未继续派发。");
            if(TailCount(current)!=p.Steps.Count-p.Index+p.PendingCount)
                throw new InvalidOperationException("余项数量已改变，请重新载入原断点。");
            if(current.AnchorKey!=null&&(current.AnchorValue==null||p.page==null||!p.page.MatchesTicket(current)))
                throw new InvalidOperationException("原页面或滚动位置变更，不能沿用断点。");
        }
    }
    internal static Edition Tail(FlowPlan p,int from){
        if(!p.Persist)return null;
        var steps=p.UnsentAt(from).ToArray();
        if(steps.Length==0){
            if(p.NextPage.Length==0)return null;
            return FlowDesk.DeferredDraft(p.NextPage);
        }
        return new Edition{Revision=1,Saved="未派发步骤",Deferred=p.NextPage.ToArray(),
            Steps=steps.Select(ForResume).ToArray()};
    }
    internal static void ForgetDraft(string expected){
        var t=Previous();if(t==null||Ref(t)!=expected)throw new IOException();
        t.OriginalNumbers=null;t.Batch=null;t.Gather=null;t.Rest=null;t.Guards=null;t.WaitingRows=null;t.AnchorKey=t.AnchorValue=null;t.Pins=null;t.Revision++;Put(Last,t,true);
    }
    internal static int[] Renumber(int[] labels,int count,int[] keep){
        if(labels==null||count>labels.Length||keep.Any(i=>i<0||i>=count))return null;
        return keep.Select(i=>labels[i]).Concat(labels.Skip(count)).ToArray();
    }
    internal static int TailCount(Ticket t){
        if(t==null||t.Rest==null)return 0;
        var d=t.Rest;int count=d.Steps.Length+d.Deferred.Length;
        if(d.Steps.Length<1||count>FlowLimits.Steps||d.Keys().Length==0)throw new InvalidDataException();
        return count;
    }
}

sealed partial class FlowDesk {
    readonly CheckBox protectDraft=new CheckBox();
    string resumeRef,resumeText;int resumeBinding,resumeIntent;
    readonly Button reviewPrevious=new Button();
    bool held,hasTail;
    void ConnectDraft(string key){
        if(key==null&&webProgress!=null)PublishPage(null);
        resumeRef=key;resumeText=key==null?null:editor.Text;resumeBinding=bindings;resumeIntent=intention;
    }
    bool SameDraft {get{return resumeRef!=null&&protectDraft.Checked&&resumeBinding==bindings&&resumeIntent==intention&&resumeText==editor.Text;}}
    string lastHold;
    void PublishHold(string reason){
        if(lastHold==reason)return;lastHold=reason;
        emit(new{kind="flow-hold",reason});
    }
    void RefreshTicket(bool explain=false){
        if(ended||busy)return;
        try{
            FlowStore.Ticket t;bool pending;using(FlowStore.Lock()){t=FlowStore.Previous();pending=FlowStore.WaitingBusiness(t);}
            pendingWebPhase=t==null||t.Gather==null||t.Rest==null?null:t.Gather.Phase;
            if(reviewRequested!=null&&(t==null||t.Business!=null||t.SceneAttempt!=reviewRequested||t.TaskReview!=null))reviewRequested=null;
            held=pending||reviewRequested!=null||t!=null&&t.Unresolved;hasTail=FlowStore.HasRemainder(t);
            hasProtectedQueue=t!=null&&t.Batch!=null;
            if(columnQueue==null)columnAction.Text=t!=null&&t.Batch!=null?"接续批次":"按列转填";
            hasDialog=!pending&&FlowStore.IsWaitingDialog(t);saveExternal.Text=hasDialog?"继续另存":"另存核对";
            PublishHold(pending?"business":FlowStore.WebMove(t)&&t.Unresolved?"web-unknown":hasDialog?"dialog":held?"unknown":hasTail?"checkpoint":null);
            if(resumeRef!=null&&resumeRef!=FlowStore.Ref(t))ConnectDraft(null);
            if(webProgress!=null||t!=null&&t.Gather!=null)PublishPage(t);
            reviewPrevious.Text=held?"待核对上次":hasTail?"核对上次 · 有断点":"核对上次 / 任务记录";
            reviewPrevious.BackColor=held?Color.FromArgb(254,217,204):hasTail?Color.FromArgb(255,237,192):Color.FromArgb(223,233,240);
            if(explain&&pending)notice.Text="有未结业务操作。可只读预演，请点「查业务回执」按原号查询。";
            else if(explain&&FlowStore.WebMove(t)&&t.Unresolved)notice.Text="上次导航可能已发出。请查看原网页，再点「待核对上次」。不会自动重复导航。";
            else if(explain&&hasDialog)notice.Text=remainder!=null||!String.IsNullOrWhiteSpace(editor.Text)?"已有另存弹窗。请先处理或清空左侧草稿，再点「继续另存」。":"上次已打开另存弹窗。点「继续另存」选择新路径，或点「待核对上次」结束。";
            else if(explain&&held)notice.Text="上次结果未决，可以预演。请先点「待核对上次」，本机不会自动重发。";
            else if(explain&&t!=null&&t.Batch!=null&&!SameDraft)notice.Text=t.Batch.Caption+(t.State=="reviewed"&&t.Operation=="grid-scroll"?" 请手动定位原编号，点「接续批次」重读。":t.State=="reviewed"?" 原操作未判成功。请核对原应用，或在恢复断点中放弃剩余批次。":t.Batch.Ready?" 请先确认上一条已保存，再从「接续批次」核对下一条。":" 选回原窗口，再点「接续批次」重读原编号。");
            else if(explain&&hasTail&&!SameDraft)notice.Text=t.ColumnSet?"有按列转填断点，请选回原窗口并从「按列转填」重读原编号。":"有加密断点，请点「恢复断点」重绑或放弃后再开始新清单。";
        }catch{PublishHold("record");held=true;pendingWebPhase=null;if(webProgress!=null)PublishPage(null);hasDialog=false;saveExternal.Text="另存核对";reviewPrevious.Text="记录暂不可用";notice.Text="无法取得当前操作记录，请稍后重试。";}
        Buttons();
    }
    bool ReleaseReady(FlowPlan p){
        try{
            using(FlowStore.Lock())FlowStore.CheckResume(p,FlowStore.Previous());
            return true;
        }catch(Exception e){notice.Text=Reason(e);return false;}
    }
    internal static FlowStore.Edition DeferredDraft(string[] deferred){
        string[] later;var current=Segments(AdvancePage(deferred),out later);
        var result=FutureEdition(current);result.Deferred=later;return result;
    }
    void RecoveryBar(){
        ActionAt(337,46,113,"恢复断点",RecoverTail);
        Place(protectDraft,457,48,154,29,"加密保留余项");
        ActionAt(752,46,204,"核对上次",ReviewLast,reviewPrevious);
        protectDraft.CheckedChanged+=(s,e)=>{
            if(!protectDraft.Checked)ConnectDraft(null);
            if(building||busy||nextTicket!=null){Stop();return;}
            InvalidatePlan(protectDraft.Checked?"加密保留未派发草稿。多条转填须在配对前勾选，将一并保留编号和配对。仅可在本机账户重绑。":"不再为新操作建立断点。已有断点请在「恢复断点」中处理。");
        };
    }
    void SetRecovery(FlowPlan p){
        p.Persist=protectDraft.Checked;p.ResumeRef=SameDraft?resumeRef:null;
        if(!p.Persist)return;
        foreach(var field in p.UnsentAt(0).SelectMany(s=>new[]{s.Dest,s.From}).Where(f=>f!=null).Distinct())field.RequireBinding();
    }
    async void RecoverTail(){
        if(!CanStart(false))return;
        try{
            FlowStore.Ticket previous;using(FlowStore.Lock())previous=FlowStore.Previous();
            int count=FlowStore.TailCount(previous);
            if(count==0&&(previous==null||previous.Batch==null)){notice.Text=previous!=null&&previous.Unresolved?"没有未派发草稿，请点「核对上次」查看未决操作。":"本机没有可恢复的未派发草稿。";return;}
            string expected=FlowStore.Ref(previous);InvalidatePlan("");int rev=revision;
            if(previous.Batch!=null){
                building=true;Buttons();
                try{if(await BatchScope(rev)!=previous.Batch.Context)throw new InvalidOperationException("接续需回到原会话和工作区。无法返回时，请在「本机数据」选择「放弃本机批次余项」。");}
                finally{building=false;if(!ended)Buttons();}
                if(!Current(rev))return;
            }
            string label="操作 "+previous.Origin+" / "+previous.Ordinal+" · "+previous.When;
            if(previous.Gather!=null)label=previous.Gather.Caption+" · 原任务 "+previous.Origin;
            if(previous.Batch!=null)label=previous.Batch.Caption+" · 原任务 "+previous.Origin;
            using(var picker=new Form{Text="本机断点 · 仅恢复草稿",Font=Font,ClientSize=new System.Drawing.Size(680,252),StartPosition=FormStartPosition.CenterParent,MinimizeBox=false,MaximizeBox=false,FormBorderStyle=FormBorderStyle.FixedDialog}){
                var title=new Label{Text=label,UseMnemonic=false};title.SetBounds(18,16,644,35);
                var explain=new Label{Text="有 "+count+" 步未派发。已完成和结果不明的操作不在其中。"+(previous.Unresolved?"上次操作未决，请先返回主面板点「核对上次」。":fields.Count==0?"请返回主面板，选原窗口，按原范围点「读取控件」或「浏览列表」。":"按当前窗口重新绑定，恢复时不会执行。"),UseMnemonic=false};explain.SetBounds(18,59,644,89);
                if(previous.Gather!=null&&!previous.Unresolved&&fields.Count>0)explain.Text="有 "+count+" 步未派发，须选择原窗口和原控件。"+
                    (previous.Gather.Phase=="depart"?"重绑后点「继续换网页」，逐次确认导航。":"已保留页面摘要，请在原位置直接预演。不再导航。");
                if(previous.ExactBindings&&!previous.Unresolved)explain.Text="有 "+count+" 步未派发。请按原范围重读窗口；列表用「浏览列表」选回原滚动区和页面。同名或列表字段只认原件，不沿用旧编号。";
                if(previous.ColumnSet&&!previous.Unresolved)explain.Text=fields.Any(f=>f.Column)?"已重读表格。请核对原编号和接收框，恢复 "+count+" 个未派发步骤。":"表格转填剩余 "+count+" 步。请从「按列转填」重读原窗口和同一编号，核对后只载入未派发项。";
                bool loaded=previous.Batch!=null&&columnQueue!=null&&!columnQueue.Ready&&columnQueue.Last==expected&&columnQueue.Context==previous.Batch.Context&&fields.Any(f=>f.Column);
                if(previous.Batch!=null)explain.Text=previous.Unresolved?"本条操作结果不明，请先核对上次。不会自动重发。":previous.State=="reviewed"&&previous.Operation=="grid-scroll"?"请手动定位本条编号，然后点「接续批次」。上次翻动不再重试。":previous.State=="reviewed"?"人工核对未判成功。请核对原应用后放弃剩余批次，再另建任务。":loaded?"已核对本条来源。只载入剩余 "+count+" 列，后面还有 "+(previous.Batch.Left-1)+" 条。":"请选回原窗口，点「接续批次」核对原编号。也可在此单独放弃整个未派发批次。";
                var discard=new Button{Text="放弃断点…",DialogResult=DialogResult.No};discard.SetBounds(18,184,135,37);
                var cancel=new Button{Text="返回",DialogResult=DialogResult.Cancel};cancel.SetBounds(388,184,108,37);
                var open=new Button{Text="核对并重绑",DialogResult=DialogResult.OK,Enabled=fields.Count>0&&!previous.Unresolved&&(!previous.ColumnSet||fields.Any(f=>f.Column))};open.SetBounds(508,184,154,37);
                if(previous.Batch!=null)open.Enabled=loaded&&!previous.Unresolved&&previous.State!="reviewed"&&count>0;
                picker.Controls.AddRange(new Control[]{title,explain,discard,cancel,open});picker.CancelButton=cancel;picker.ActiveControl=cancel;
                detail=picker;DialogResult choice;try{choice=picker.ShowDialog(this);}finally{detail=null;}
                if(!Current(rev))return;
                if(choice==DialogResult.No){
                    if(!Confirm("放弃本次断点","仅清除未派发草稿。原有操作的核对状态不变。",label+(previous.Batch==null?" · 将清除 "+count+" 步未派发草稿":" · 将移除当前和后续共 "+previous.Batch.Left+" 条队列及未派发列，不撤销已有写入。"),"清除这份草稿"))return;
                    if(!Current(rev))return;
                    if(previous.Batch!=null){
                        building=true;Buttons();
                        try{if(await BatchScope(rev)!=previous.Batch.Context)throw new InvalidOperationException("会话或工作区已改变，批次保留。");}
                        finally{building=false;if(!ended)Buttons();}
                        if(!Current(rev))return;
                    }
                    using(FlowStore.Lock())FlowStore.ForgetDraft(expected);ConnectDraft(null);ForgetRest();DropRows();if(previous.Batch!=null){Edit("");list.Items.Clear();}RefreshTicket();notice.Text="已清除本机断点，原操作记录保留。";return;
                }
                if(choice!=DialogResult.OK&&previous.ColumnSet){State("ready","原断点已保留，未载入步骤。");return;}
                if(choice!=DialogResult.OK||previous.Unresolved||fields.Count==0)return;
            }
            var snapshot=fields;SelectedPage landing;building=true;Buttons();
            try{landing=await System.Threading.Tasks.Task.Run(()=>FlowStore.RestoreLanding(previous,snapshot,()=>Current(rev)));}
            finally{building=false;if(!ended)Buttons();}
            if(!Current(rev)||snapshot!=fields)return;
            using(var mapping=new SkillWindow("恢复未派发步骤",new[]{previous.Rest},fields,Font,true)){
                detail=mapping;try{
                    if(mapping.ShowDialog(this)!=DialogResult.OK||!Current(rev)||mapping.Draft==null){
                        if(Current(rev)&&previous.ColumnSet)State("ready","原断点已保留，未载入步骤。");
                        return;
                    }
                }finally{detail=null;}
                using(FlowStore.Lock())if(FlowStore.Ref(FlowStore.Previous())!=expected)throw new InvalidOperationException("断点已变更，请重新恢复。");
                Remember();ForgetRest();loadedName=loadedStamp=null;mode.SelectedIndex=0;
                restoredPartial=true;restoredOffset=previous.Ordinal-(previous.State=="unsent"?1:0);recipes.Text="";
                selectedPage=landing;
                protectDraft.Checked=true;Edit(String.Join(Environment.NewLine,mapping.Draft));draftNumbers=previous.OriginalNumbers;ConnectDraft(expected);RefreshTicket();
            State("staged",previous.Gather==null?"已重绑 "+count+" 步。请核对当前页面和字段，再预演。没有继承许可。":GatherTip(previous.Gather),0,count);
            }
        }catch(Exception e){notice.Text=Reason(e);}
    }
}
