using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;

// Persist the kind in the role, not as special text in a user-editable value.
// A reader without these roles must reject a linked recipe, not render it as a click.
static partial class FlowStore {
    internal static string LinkKind(string key){
        if(key==null)return null;
        var s=key.Split(new[]{" / "},3,StringSplitOptions.None);
        if(s.Length!=3)return null;
        return s[1]=="web"||s[1]=="web-next"||s[1]=="receipt"||s[1]=="save"?s[1]:null;
    }
    internal static string RoleForMatch(string key){
        string kind=LinkKind(key);if(kind==null)return key;
        var s=key.Split(new[]{" / "},3,StringSplitOptions.None);
        return s[0]+" / "+(kind=="web"||kind=="web-next"?"fill":"press")+" / "+s[2];
    }
    internal static SavedStep DescribeStep(FlowStep s){
        return new SavedStep{Destination=s.StoredRole,Source=s.From==null?null:s.From.RoleKey,Literal=s.Bridge==null?s.Value:""};
    }
    internal sealed class Carry {
        public string Seed,Role,Target,Value;
        public Carry(){}
        internal bool HasRole(string value){return Role==new Ticket{Run=Seed}.Mark(value);}
        internal bool Is(FlowField f){var ticket=new Ticket{Run=Seed};return Role==ticket.Mark(f.ResumeKey)&&Target==ticket.Mark(f.Window.Identity(f.Item));}
        internal bool Matches(FlowField f,string now){return Is(f)&&Value==new Ticket{Run=Seed}.Mark(now);}
        internal static Carry Make(FlowField f,string value){
            var t=new Ticket{Run=Guid.NewGuid().ToString("N")};
            return new Carry{Seed=t.Run,Role=t.Mark(f.ResumeKey),Target=t.Mark(f.Window.Identity(f.Item)),Value=t.Mark(value)};
        }
        internal string Signature {get{return Seed+":"+Role+":"+Target+":"+Value;}}
    }
    internal static void CheckRoles(Edition source,IEnumerable<FlowStep> next,Carry[] guards){
        var steps=next.ToArray();
        if(source.Steps.Length!=steps.Length)throw new InvalidOperationException("未派发的步骤数量已改变，请重新核对。");
        for(int i=0;i<steps.Length;i++){
            var before=source.Steps[i];var step=steps[i];
            if(LinkKind(before.Destination)!=step.StoredBridge||Operation(before.Destination)!=step.Op||
                (before.Source==null)!=(step.From==null)||(before.Literal??"")!=(step.Value??""))
                throw new InvalidOperationException("动作、转填关系或填写值已改变。请重新恢复原断点。");
            CheckField(RoleForMatch(before.Destination),step.Dest);
            CheckField(before.Source,step.From);
            if(step.From!=null&&Operation(before.Source)!=step.From.Item.Op)
                throw new InvalidOperationException("转填来源类型已改变，不能续做原任务。");
            foreach(var g in guards){
                if(before.Source!=null&&g.HasRole(before.Source)!=g.Is(step.From)||
                    g.HasRole(RoleForMatch(before.Destination))!=g.Is(step.Dest))
                    throw new InvalidOperationException("不能改绑已读回的交接字段。请在原窗口继续，或明确开始新任务。");
            }
        }
    }
    internal static Carry[] CarryFor(string expected,out string origin,out int offset,out WebPin[] pins,out WebStage stage){
        origin=null;offset=0;pins=null;stage=null;
        if(expected==null)return new Carry[0];
        using(Lock()){
            var t=Previous();if(Ref(t)!=expected||t==null||t.Rest==null||t.Unresolved)throw new InvalidOperationException("原断点待核对或已变化，请重新恢复。");
            origin=t.Origin;offset=t.Ordinal-(t.State=="unsent"?1:0);pins=t.WaitingRows;
            stage=t.Gather;
            return t.Guards??new Carry[0];
        }
    }
}

sealed partial class FlowPlan {
    internal FlowStore.Carry[] Guards;
    internal bool LinkArmed;
    internal string ReceiptButton,OpenRef;
    internal string ParentRun;internal int StartAt;
    internal FlowStore.Carry[] Consequences(FlowStep step){
        if(step.Op!="fill")return Guards;
        bool carries=step.NativeSource||step.Bridge=="web"||step.From!=null&&Guards.Any(g=>g.Is(step.From));
        var next=Guards.Where(g=>!g.Is(step.Dest)).ToList();
        if(carries)next.Add(FlowStore.Carry.Make(step.Dest,step.After));
        return next.ToArray();
    }
    void AttachGuards(List<FlowField> fields){
        if(Guards.Length>FlowLimits.Steps)throw new InvalidDataException();
        foreach(var pin in Guards){
            var match=fields.Where(pin.Is).ToArray();
            if(match.Length!=1)throw new InvalidOperationException("交接来源已换件、隐藏或窗口改变。请重新核对，不能沿用未派发步骤。");
            var field=match[0];string value;
            if(!Expected.TryGetValue(field,out value)){value=FlowField.Read(field.Resolve());Expected.Add(field,value);}
            if(!pin.Matches(field,value))throw new InvalidOperationException(field.Key+" 的交接值已不同，请核对原任务。不会用新值代替先前读回。");
        }
    }
}

sealed partial class FlowDesk {
    const string LostRow="网页来源已改变、过期或不可用。请重新读取网页并预演，未重复填写。";
    async Task<FlowPlan> ProjectChain(string[] current,List<FlowField> snapshot,int rev,SelectedPage page,string[] later){
        if(hasTail&&pendingWebPhase!=null&&!SameDraft)throw new InvalidOperationException("请先点「恢复断点」核对跨页余项，不能直接重新配对或覆盖。");
        var steps=current.Select(s=>FlowStep.Parse(s,snapshot)).ToArray();
        var fixedFields=steps.SelectMany(s=>new[]{s.Dest,s.From}).Where(f=>f!=null&&f.Exact).Distinct().ToArray();
        if(fixedFields.Length!=0){
            if(protectDraft.Checked)foreach(var f in fixedFields)f.RequireBinding();
            await Task.Run(()=>FlowStore.ConfirmSnapshot(fixedFields,()=>Current(rev)));
            if(!Current(rev)||fields!=snapshot)throw new OperationCanceledException();
        }
        if(snapshot.Any(f=>f.Column)&&steps.Any(s=>s.Bridge=="web"))throw new ArgumentException("当前是按列转填。请先完成本行再开始网页取值。");
        var imports=steps.TakeWhile(s=>s.Bridge=="web").ToArray();
        if(steps.Skip(imports.Length).Any(s=>s.Bridge=="web"))throw new ArgumentException("取网页行可连续添加，请全部放在本段开头。");
        if(imports.Select(s=>s.Dest).Distinct().Count()!=imports.Length)throw new ArgumentException("网页行请分别指定不同输入框。需要一行多用时请在后面添加转填。");
        if(steps.Any(s=>s.Bridge=="receipt")&&!linked)throw new InvalidOperationException("业务核验需要在当前会话连接可核验的原应用。");
        if(steps.Any(s=>s.Bridge=="save"&&!SaveLauncher(s.Dest.Item.Label)))throw new ArgumentException("请为打开另存为选择标有「另存为」或「Save As」的原生按钮。");
        FlowStore.WebPin[] pins;FlowStore.WebStage prior;string origin;int completed;
        var guards=FlowStore.CarryFor(SameDraft?resumeRef:null,out origin,out completed,out pins,out prior);
        if(remainder!=null&&remainder.Pinned){
            if(remainder.Intention!=intention||remainder.Binding!=bindings||remainder.ByName||remainder.Landing!=null||
                !current.SequenceEqual(remainder.Lines)||!later.SequenceEqual(remainder.Deferred))
                throw new InvalidOperationException("交接余项已改变，请先续做原清单，或清空后开始新任务。");
            if(origin==null){guards=remainder.Guards;pins=remainder.WebLeft;}
        }
        if(origin==null&&remainder!=null&&remainder.Binding==bindings&&remainder.Intention==intention&&current.SequenceEqual(remainder.Lines)&&later.SequenceEqual(remainder.Deferred)){
            origin=remainder.Origin;completed=remainder.Completed;
        }
        int part,total;var cut=SplitWeb(steps,imports,later,prior,snapshot,out part,out total);
        var group=imports.Take(cut).ToArray();
        var inputs=group.Length>0?await ReadWebInputs(rev,group,pins,prior,total>1):null;
        if(!Current(rev))throw new OperationCanceledException();
        var p=await Task.Run(()=>new FlowPlan(current.Take(cut),snapshot,()=>Current(rev),page,later,inputs,guards));
        p.LaterWeb=steps.Skip(cut).ToArray();p.WebPart=part;p.WebParts=total;
        p.ParentRun=origin;p.StartAt=completed;p.VerifyPins(pins);FlowStore.AttachWebMove(p);return p;
    }
    async Task<Func<bool>> VerifyWebStep(FlowPlan p,int rev,int generation){
        var input=p.Input;if(input==null||input.Token==null||!input.Fresh())throw new InvalidOperationException(LostRow);
        int at=p.Index;string ticket=input.Token;input.Token=null;long start=clock.ElapsedMilliseconds;
        var proof=await Exchange(rev,new{action="web-use",ticket,slot=at},LostRow,true);
        if(!Current(rev)||p!=plan||p.Index!=at||!input.Fresh()||Convert.ToInt32(proof["slot"])!=at||LinkText(proof,"ticket",40)!=ticket||
            LinkText(proof,"row",14)!=input.Row||LinkText(proof,"page",64)!=input.Page||LinkText(proof,"segment",64)!=input.Segment||LinkText(proof,"mark",64)!=input.Mark||
            LinkText(proof,"value",84)!=p.Current.After||!true.Equals(proof["available"]))throw new InvalidOperationException(LostRow);
        bool more=at+1<p.Inputs.Length;
        if(more)p.Inputs[at+1].Token=LinkText(proof,"next",40);
        else if(proof["next"]!=null)throw new InvalidOperationException(LostRow);
        long end=start+Math.Min(1400,Convert.ToInt32(proof["remaining"]));
        return ()=>SourceFresh(rev,generation,end)&&input.Fresh();
    }
    static bool RequiresReceipt(FlowPlan p){
        return p.UnsentAt(0).Any(s=>s.Bridge=="receipt")||p.NextPage.Any(line=>
            FlowStore.LinkKind(FutureStep((PageStart(line)?line.Substring(PageTag.Length):line).Trim()).Destination)=="receipt");
    }
    async Task<string[]> ReceiptSources(int rev,FlowField final=null){
        if(!linked)throw new InvalidOperationException("请在当前 DSH 会话中打开连续任务并连接业务来源。");
        object request=new{action="issuers"};
        if(final!=null){
            string control=await Task.Run(()=>NativeButton(final,true));
            request=new{action="issuers",owner=final.Window.App.MotionWindow(),control};
        }
        var options=await Exchange(rev,request,"无法核对业务来源。已停止本次操作。");
        var issuers=((System.Collections.IEnumerable)options["issuers"]).Cast<string>().ToArray();
        if(issuers.Length==0)throw new InvalidOperationException("没有可用来源匹配这个按钮。登记本机待办时，请先 /pulse inbox 并选「登记待办」。其他应用需要自己的适配器。");
        return issuers;
    }
    async Task<bool> ReadyForReceipt(FlowPlan p,int rev){
        int choice=mode.SelectedIndex,at=p.Index;building=true;Buttons();
        try{
            var final=p.UnsentAt(0).Last();
            var sources=await ReceiptSources(rev,final.Bridge=="receipt"?final.Dest:null);
            if(p.LaterWeb.Length==0&&final.Bridge=="receipt"&&sources.Contains("local-inbox"))await Task.Run(()=>InboxPreview(final.Dest,null,null,p));
            return Current(rev)&&plan==p&&at==p.Index&&choice==mode.SelectedIndex&&!p.Expired&&!HasWords;
        }catch(Exception ex){if(Current(rev))State("stopped",Reason(ex),at,p.Steps.Count);return false;}
        finally{building=false;if(!ended)Buttons();}
    }
    internal static void CheckLauncher(FlowField field,Surface.Target row){
        if(row.Op!="press"||!SaveLauncher(row.Label)||field.Window.Fresh().Count(x=>x.Op=="press"&&SaveLauncher(x.Label))!=1)
            throw new InvalidOperationException("另存为需要唯一的原生按钮。请在原窗口重新选定。");
        if(!field.Window.App.EnabledNow||Surface.List().Any(w=>w.IsOwnedBy(field.Window.App)))
            throw new InvalidOperationException("原窗口已阻塞或已有从属窗口。请先核对现有窗口。");
    }
    static bool SaveLauncher(string label){
        string name=(label??"").Replace("&","").Trim().TrimEnd('.','…').Trim();
        return name=="另存为"||name=="另存为(A)"||String.Equals(name,"Save As",StringComparison.OrdinalIgnoreCase);
    }
}

sealed partial class FlowDesk {
    void ReconcileImport(FlowPlan p,int start){
        for(int i=start;i<p.Index&&i<list.Items.Count;i++){
            var step=p.Steps[i];
            list.Items[i].SubItems[3].Text=step.Before==step.After?"同值跳过":"已回读相符";
        }
        MarkRemaining(p.Index,p.Dispatched);
        if(p.Index<list.Items.Count)list.Items[p.Index].SubItems[3].Text=p.Dispatched?"已派发待核对":"未派发";
        HideReadings();
    }
    async Task WriteWebRows(FlowPlan p,int limit,int rev,int generation,Func<bool> first){
        int start=p.Index,skipped=0;
        for(int i=start;i<limit;i++){
            if(!Current(rev)||p!=plan||p.Expired||p.Index!=i||p.Input==null||generation!=targetGeneration||HasWords)throw new OperationCanceledException();
            if(i>start&&RequiresReceipt(p))await ReceiptSources(rev,p.UnsentAt(0).Last().Bridge=="receipt"?p.UnsentAt(0).Last().Dest:null);
            var source=p.Input;var step=p.Current;
            State("running","正在重新核对网页行及第 "+(i+1)+" 步的原生输入框。",i,p.Steps.Count,"web-checking");
            if(i<list.Items.Count){list.Items[i].SubItems[3].Text="复核中";list.Items[i].EnsureVisible();}
            try{
                var valid=i==start?first:await VerifyWebStep(p,rev,generation);
                if(!Current(rev)||p!=plan||HasWords||!valid())throw new OperationCanceledException();
                var result=await Task.Run(()=>{using(FlowStore.Lock())return p.Execute(valid,false,false);});
                if(!Current(rev))return;
                if(i<list.Items.Count){
                    list.Items[i].SubItems[2].Text="已核对";list.Items[i].SubItems[3].Text=result;list.Items[i].ToolTipText="";
                }
                if(step.Before==step.After)skipped++;
            }finally{EndLease();source.Token=source.Text=null;}
            await Task.Yield();
        }
        if(!Current(rev))return;
        if(p.Index==p.Steps.Count){plan=null;HideReadings();}
        else stage.Text="下一步："+p.Current.Preview;
        if(plan==null&&p.LaterWeb.Length>0){
            State("partial",p.PartName+" 已核对。点「继续换网页」，确认下一次导航后重新配对。余下 "+p.LaterWeb.Length+" 步未派发。",
                p.Index,p.Steps.Count,"web-boundary");return;
        }
        var finish=plan==null?"仅核对字段，未证明提交。":p.Input!=null?"下一行仍需确认。":"网页转填到此结束，后续步骤请重新核对。";
        State(plan==null?"complete":"partial","本次核对 "+(limit-start)+" 项，写后相符 "+(limit-start-skipped)+" 项，原值相符跳过 "+skipped+" 项。"+finish,
            p.Index,p.Steps.Count,skipped==limit-start?"field-equal":"field-match");
    }
    async Task DispatchBridge(FlowPlan p,int rev){
        var step=p.Current;int at=p.Index,selectionAt=targetGeneration,generation=bindings,task=intention;
        int modeAt=mode.SelectedIndex,limit=WebBatch?p.Inputs.Length:at+1;
        if(WebBatch&&step.Bridge!="web")return;
        var original=fields;var name=loadedName;var stamp=loadedStamp;
        Func<bool> same=()=>Current(rev)&&plan==p&&p.Index==at&&!p.Expired&&mode.SelectedIndex==modeAt&&(modeAt==2||WebBatch)&&
            generation==bindings&&selectionAt==targetGeneration&&task==intention&&!HasWords&&fields.Contains(step.Dest);
        if(!same()||!ReleaseReady(p))return;
        building=true;EnterTransfer();bool started=false,attempted=false;
        try{
            Func<bool> permit=null;
            if(step.Bridge=="receipt"){
                permit=await AuthorizeReceipt(p,step.Dest,rev,selectionAt,same);
                if(permit==null)return;
            }else{
                if(!Review(p,p.Steps.Skip(at).Take(limit-at).ToArray(),false)){if(Current(rev))notice.Text="已返回，未执行所选步骤。";return;}
                if(!same())throw new OperationCanceledException();
                if(step.Bridge=="web"){attempted=true;permit=await VerifyWebStep(p,rev,selectionAt);}
                else if(step.Bridge=="save"){
                    if(!SaveLauncher(step.Dest.Item.Label))throw new InvalidOperationException("请重新选择另存为按钮。");
                    permit=()=>Current(rev)&&targetGeneration==selectionAt;
                }else throw new InvalidOperationException("交接类型无效。");
            }
            if(!same()||!permit())throw new OperationCanceledException();
            busy=true;started=true;p.LinkArmed=true;ForgetBackup();Edit("");
            if(step.Bridge=="web"){await WriteWebRows(p,limit,rev,selectionAt,permit);return;}
            State("running","正在核对第 "+(at+1)+" 步："+step.Action,p.Index,p.Steps.Count);
            var result=step.Bridge=="save"?await OpenAndObserve(p,permit):await Task.Run(()=>{using(FlowStore.Lock()){
                if(step.Bridge=="receipt"&&NativeButton(step.Dest)!=p.ReceiptButton)throw new InvalidOperationException("原生按钮已改变。");
                if(!permit())throw new OperationCanceledException();
                return p.Execute(permit,false,false);
            }});
            EndLease();if(!Current(rev))return;
            if(at<list.Items.Count)list.Items[at].SubItems[3].Text=result;
            HideReadings();
            plan=null;FlowStore.Ticket t;using(FlowStore.Lock())t=FlowStore.Previous();
            if(t==null||t.Run!=p.RunId||t.Position!=at+1||FlowStore.Ref(t)!=p.ResumeRef||!t.Unresolved)throw new InvalidOperationException("原操作票据已变化，请按原号复核。");
            if(step.Bridge=="receipt"){
                if(t.Business==null||p.Linked==null||t.Business.Seal!=p.Linked.Seal)throw new InvalidOperationException(unknownBusiness);
                State("uncertain","按钮已派发，正在按原操作号独立复核。",at,p.Steps.Count,"business-wait");
                var evidence=await ResolveReceipt(t,rev);if(!Current(rev))return;
                bool ok=t.Business.Outcome=="applied";
                if(at<list.Items.Count)list.Items[at].SubItems[3].Text=ok?"业务生效":t.Business.Outcome=="refused"?"已拒绝":"业务待查";
                State(ok?"complete":t.Unresolved?"uncertain":"stopped",evidence,ok?at+1:at,p.Steps.Count,BusinessStage(t));
            }else await FollowSaveDialog(t,step.Dest.Window.App,rev,at,p.Steps.Count);
        }catch(Exception ex){
            if(Current(rev)){
                if(started||attempted)plan=null;
                if(started||attempted){MarkRemaining(p.Index,p.Dispatched);HideReadings();}
                State(p.Dispatched?"uncertain":"stopped",Reason(ex)+(p.Dispatched?(step.Bridge=="receipt"?" 请点「查业务回执」，不要重新调用。":" 请点「待核对上次」，未自动重发。"):(attempted?" 本项未写入。已核对项保留，余项请重读原页再预演。":" 本步未派发。")),p.Index,p.Steps.Count);
            }
        }finally{
            if(attempted&&(!Current(rev)||plan!=p))p.ForgetInputs();
            if(!ended&&attempted&&(!Current(rev)||plan!=p&&p.Index<p.Steps.Count))ReconcileImport(p,at);
            p.LinkArmed=false;p.Linked=null;p.ReceiptButton=null;busy=building=false;ExitTransfer();
            if(!ended){
                if(started){
                    KeepRest(p,generation,original,name,stamp,Current(rev)&&!p.Dispatched,task);
                    if(p.Persist&&remainder!=null){
                        remainder.Checkpoint=p.ResumeRef;
                        if(Current(rev)&&generation==bindings&&task==intention&&!p.Dispatched)ConnectDraft(p.ResumeRef);
                    }
                }
                RefreshTicket();
                if(!Current(rev)&&started)State(held?"uncertain":"stopped",AfterStop(),p.Index,p.Steps.Count);
            }
        }
    }
}
