using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Security.Cryptography;
using System.Collections.Generic;
using System.Threading.Tasks;
using System.Windows.Forms;

static partial class FlowStore {
    internal sealed class BusinessEntry {
        public string Issuer,Operation,Seal,Outcome,Dispatch,Reason;
        public BusinessEntry(){}
    }
    // This encrypted set stores no names or record values. It is independent of
    // the last ticket so even a manually closed operation cannot be offered again.
    static string UsedPath {get{return Path.Combine(Folder,"operations.bin");}}
    static string ReceiptPath {get{return Path.Combine(Folder,"receipts.bin");}}
    static T[] ListData<T>(string path){
        try{File.GetAttributes(path);}catch(FileNotFoundException){return new T[0];}catch(DirectoryNotFoundException){return new T[0];}
        var entries=Load<T[]>(path);if(entries==null)throw new InvalidDataException();return entries;
    }
    internal static bool NeedsProof(Ticket t){
        return t!=null&&t.Business!=null&&t.State!="unsent"&&t.Business.Outcome!="applied"&&t.Business.Outcome!="refused";
    }
    internal static bool WaitingBusiness(Ticket current){
        return NeedsProof(current)||ArchivedReceipts().Any(t=>NeedsProof(t)&&(current==null||t.Run!=current.Run));
    }
    static string OperationKey(BusinessEntry e){
        using(var h=SHA256.Create())return Convert.ToBase64String(h.ComputeHash(Encoding.UTF8.GetBytes(e.Issuer+"|"+e.Operation)));
    }
    static string[] CheckUnused(BusinessEntry e){
        var used=ListData<string>(UsedPath);
        if(used.Any(s=>s==null||s.Length!=44))throw new InvalidDataException();
        if(used.Contains(OperationKey(e))||ReceiptList().Any(t=>t.State!="unsent"&&t.Business.Issuer==e.Issuer&&t.Business.Operation==e.Operation))
            throw new InvalidOperationException("该业务操作号已有记录，请查原操作。未重复调用。");
        if(used.Length>=2500)throw new InvalidOperationException("本机操作号索引已满，未继续派发。");
        return used;
    }
    // Additional producer-side check: a permission to prepare is never itself a post.
    internal static bool ReturnedInbox(string op){
        try{
            var last=Previous();var e=last==null?null:last.Business;
            return e!=null&&e.Issuer=="local-inbox"&&e.Operation==op&&e.Dispatch=="returned"&&last.State=="dispatched";
        }catch{return false;}
    }
    internal static bool InboxDispatch(string operation,string seal){
        var ticket=Previous();var e=ticket==null?null:ticket.Business;
        return ticket!=null&&ticket.Unresolved&&ticket.Operation=="press"&&e!=null&&e.Issuer=="local-inbox"&&
            e.Operation==operation&&e.Seal==seal&&(e.Dispatch=="reserved"||e.Dispatch=="returned")&&
            ListData<string>(UsedPath).Contains(OperationKey(e));
    }
    internal static void ReserveOperation(BusinessEntry e){
        var used=ListData<string>(UsedPath);string key=OperationKey(e);
        if(used.Contains(key)||used.Length>=2500)throw new InvalidOperationException("原操作已经登记或索引已满。");
        Put(UsedPath,used.Concat(new[]{key}).ToArray(),true);e.Dispatch="reserved";
    }
    internal static void ReleaseUnsent(BusinessEntry e){
        if(e==null||e.Dispatch!="reserved")return;
        string key=OperationKey(e);var used=ListData<string>(UsedPath);
        if(used.Count(s=>s==key)!=1)throw new InvalidDataException();
        Put(UsedPath,used.Where(s=>s!=key).ToArray(),true);e.Dispatch="not-called";
    }
    static Ticket[] Retain(IEnumerable<Ticket> input){
        var all=input.ToArray();
        var pending=all.Where(NeedsProof);
        var settled=all.Where(t=>!NeedsProof(t)&&t.State!="unsent").Take(20);
        var unsent=all.Where(t=>t.State=="unsent").Take(10);
        return pending.Concat(settled).Concat(unsent).ToArray();
    }
    static Ticket[] ArchivedReceipts(){
        var list=ListData<Ticket>(ReceiptPath);
        if(list.Any(t=>t==null||t.Business==null||t.Rest!=null||t.Unresolved))throw new InvalidDataException();
        return list;
    }
    internal static Ticket[] ReceiptList(){
        var last=Previous();var list=ArchivedReceipts();
        return last==null||last.Business==null?Retain(list):Retain(new[]{last}.Concat(list.Where(t=>t.Run!=last.Run)));
    }
    static void KeepReceipt(Ticket prior){
        if(prior==null||prior.Business==null||prior.Unresolved)return;
        // A pre-call stop can leave an encrypted tail. Never copy it into history.
        var history=ReceiptList();
        foreach(var t in history){t.Trail=null;t.Earlier=false;t.Rest=null;t.Pins=null;t.Guards=null;t.WaitingRows=null;t.Gather=null;t.AnchorKey=t.AnchorValue=null;}
        Put(ReceiptPath,history,true);
    }
    static string InboxReason(BusinessEntry e,string fallback){
        if(e.Outcome=="applied")return "已登记本机待办（原号流水与两次读回相符）";
        if(e.Outcome=="pending")return e.Reason=="reopen"?
            "未见登记流水。请在原会话、原工作区用 /pulse inbox 重开收件箱，再点「查业务回执」按原号核对。勿重复登记":
            "待办预留仍待查，请稍后按原号核对。若应用已退出请在原会话重开 /pulse inbox";
        if(e.Outcome!="refused")return fallback;
        switch(e.Reason){
            case "duplicate":return "拒绝重复登记。请在收件箱按来源编号查找已有待办，以下是本次拒绝号";
            case "interrupted":return "上次预留在中断后已由收件箱撤销，没有新增待办";
            case "edited":return "确认后草稿改变，已拒绝登记";
            case "expired":return "确认已过期，未新增待办";
            case "closed":case "cancelled":return "确认已撤销，未新增待办";
            default:return "收件箱拒绝登记，未新增待办";
        }
    }
    internal static string BusinessText(Ticket t){
        var entry=t.Business;string result=entry.Outcome=="applied"?"业务已生效（独立流水与两读相符）":entry.Outcome=="refused"?"应用明确拒绝":
            entry.Outcome=="pending"?"业务仍在处理":t.State=="unsent"?"未派发":"业务结果未知";
        string dispatch=t.State=="unsent"?"明确未调用。":entry.Dispatch=="returned"?"本机按钮调用已返回。":"按钮调用可能已发出。";
        if(entry.Issuer=="local-inbox")result=InboxReason(entry,result);
        return result+"。"+dispatch+Environment.NewLine+"原任务 "+t.Origin+" · 第 "+t.Ordinal+" 步"+Environment.NewLine+"本机操作 "+t.Run+" · "+t.When+Environment.NewLine+"业务来源 "+entry.Issuer+" · 操作号 "+entry.Operation;
    }
    internal static void SaveVerdict(Ticket t,string status,string reason){
        if(t.Business==null||t.State=="unsent"||!new[]{"applied","refused","pending","unknown"}.Contains(status))throw new InvalidDataException();
        if(t.Business.Outcome=="applied"||t.Business.Outcome=="refused"){
            if(status!=t.Business.Outcome||t.Business.Reason!=null&&t.Business.Reason!=reason)throw new InvalidOperationException("新读数与已核对记录冲突，保留原记录。请检查原应用。");
            return;
        }
        var current=Previous();bool final=status=="applied"||status=="refused";
        if(current!=null&&current.Run==t.Run){
            if(Ref(current)!=Ref(t)||current.Business==null||current.Business.Seal!=t.Business.Seal)throw new IOException();
            t.Business.Outcome=status;t.Business.Reason=reason;Finish(t,final?"reviewed":t.State);return;
        }
        var saved=ListData<Ticket>(ReceiptPath);var record=saved.SingleOrDefault(x=>Ref(x)==Ref(t));
        if(record==null||record.Business==null||record.Business.Seal!=t.Business.Seal||record.Unresolved)throw new IOException();
        record.Business.Reason=t.Business.Reason=reason;record.Business.Outcome=status;record.Revision++;Put(ReceiptPath,Retain(saved),true);t.Business.Outcome=status;
    }
}

sealed partial class FlowDesk {
    const string unknownBusiness="没有取得可归属的业务回执。请核对原应用，不能根据当前值或超时重发。";
    static string BusinessStage(FlowStore.Ticket ticket){
        if(ticket.Business.Issuer=="local-inbox"){
            var b=ticket.Business;
            if(b.Outcome=="applied")return "inbox-registered";
            if(b.Outcome=="refused")return b.Reason=="duplicate"?"inbox-duplicate":"inbox-refused";
            if(b.Outcome=="pending"&&b.Reason=="reopen")return "inbox-reopen";
        }
        return "business-"+(ticket.Business.Outcome??"unknown");
    }
    async Task<string> ResolveReceipt(FlowStore.Ticket t,int rev){
        if(t==null||t.Business==null||t.State=="unsent")throw new InvalidOperationException("没有可核对的已派发业务操作。");
        var known=t.Business;
        var reply=await Exchange(rev,new{action="resolve",issuer=known.Issuer,operation=known.Operation,seal=known.Seal},unknownBusiness);
        if(!Current(rev)||LinkText(reply,"operation")!=known.Operation||LinkText(reply,"seal")!=known.Seal)throw new InvalidOperationException(unknownBusiness);
        string status=LinkText(reply,"verdict");
        string reason=known.Issuer=="local-inbox"?LinkText(reply,"reason",20):null;
        if(reason!=null&&!(status=="applied"&&reason=="created"||status=="pending"&&(reason=="waiting"||reason=="reopen")||
            status=="refused"&&new[]{"duplicate","interrupted","edited","expired","cancelled","closed","failed"}.Contains(reason)))
            throw new InvalidOperationException(unknownBusiness);
        using(FlowStore.Lock()){if(!Current(rev))throw new OperationCanceledException();FlowStore.SaveVerdict(t,status,reason);}
        if(t.SceneAttempt!=null)emit(new{kind="flow-scene-business",id=t.SceneAttempt,verdict=status});
        return FlowStore.BusinessText(t);
    }
    static string NativeButton(FlowField field,bool future=false){
        var row=field.Window.Locate(field.Item,field.Window.Fresh(),future);var id=row.Node.Current.AutomationId;
        if(row.Op!="press"||row.InvokeRole!=null||String.IsNullOrWhiteSpace(id)||!System.Text.RegularExpressions.Regex.IsMatch(id,@"^[A-Za-z0-9_.:-]{1,120}$")||
            field.Window.Fresh().Count(q=>q.Op=="press"&&q.Node.Current.AutomationId==id)!=1)
            throw new InvalidOperationException("业务按钮必须公开唯一的原生控件标识。");
        return id;
    }
    static string InboxPreview(FlowField field,string operation,string digest,FlowPlan forecast=null){
        var rows=field.Window.Fresh();
        var values=new[]{"待办标题","来源编号","经办人","截止日","备注"}.Select(label=>{
            var found=rows.Where(x=>x.Op=="fill"&&x.Label==label).ToArray();
            if(found.Length!=1)throw new InvalidOperationException("未能识别唯一的收件箱字段，请重读原窗口。");
            if(forecast!=null){
                var last=forecast.Steps.Skip(forecast.Index).LastOrDefault(s=>s.Op=="fill"&&s.Dest.Window==field.Window&&s.Dest.Item.Key==found[0].Key);
                if(last!=null)return last.After;
            }
            return FlowField.Read(field.Window.Locate(found[0],rows));
        }).ToArray();
        var card=new InboxStore.Card{Title=values[0],Reference=values[1],Assigned=values[2],Due=values[3],Note=values[4]};
        card.Validate();
        if(forecast==null&&card.Digest(operation)!=digest)throw new InvalidOperationException("待办内容已变化，请核对后重新预演。");
        return card.Details();
    }
    async Task<Func<bool>> AuthorizeReceipt(FlowPlan work,FlowField field,int rev,int selectionAt,Func<bool> same){
        const string unavailable="没有支持该原生按钮的业务回执来源，或原操作已改变。未调用按钮。";
            var issuers=await ReceiptSources(rev,field);
            if(field.Item.InitiallyDisabled){
                try{await Task.Run(()=>field.Resolve());}
                catch(InvalidOperationException){throw new InvalidOperationException("原业务按钮仍未启用或已换件。请核对应用，勿重复填写。");}
            }
            if(!same())throw new OperationCanceledException();
            var issuer=issuers.Length==1&&issuers[0]=="local-inbox"?issuers[0]:ChooseLink("业务按钮 · 选择回执来源","只读核对 "+field.Caption+" 的原生控件标识、所属窗口及业务操作号。只有应用提供匹配的未派发意图时才会进入单步确认。",issuers,rev);
            if(issuer==null||!same()){if(same())notice.Text="已取消选择，未调用业务按钮。";return null;}
            var control=await Task.Run(()=>NativeButton(field));if(!same())throw new OperationCanceledException();
            var owner=field.Window.App.MotionWindow();
            var response=await Exchange(rev,new{action="prepare",issuer,owner,control},unavailable);
            if(!same())throw new OperationCanceledException();
            var ticket=LinkText(response,"ticket",40);var linkedIntent=new FlowStore.BusinessEntry{Issuer=issuer,Operation=LinkText(response,"operation",80),Seal=LinkText(response,"seal",64)};
            string review=field.Window.App.RelationLabel()+Environment.NewLine+field.Caption+" · "+control+Environment.NewLine+
                issuer+" · 操作号 "+linkedIntent.Operation+Environment.NewLine+"记录 "+LinkText(response,"target")+"："+LinkText(response,"before")+" → "+LinkText(response,"wanted");
            bool local=issuer=="local-inbox";
            if(local){
                string link=LinkText(response,"link",64);
                string values=await Task.Run(()=>InboxPreview(field,linkedIntent.Operation,link));
                if(!same())throw new OperationCanceledException();
                review=values+Environment.NewLine+Environment.NewLine+field.Window.App.RelationLabel()+Environment.NewLine+"登记操作号："+linkedIntent.Operation;
            }
            if(!Confirm(local?"登记本机待办":"业务操作 · 仅调用一次",local?"只在本机登记。预留时移除已保存草稿，不发通知或提交外部平台。":"按钮可能产生实际业务效果。调用后查询原操作流水；不确认时保留未决。",review,local?"确认登记这条待办":"核对并调用一次")||!same()){if(same())notice.Text="已取消确认，未调用业务按钮。";return null;}
            var checkAt=clock.ElapsedMilliseconds;
            var checkedIntent=await Exchange(rev,new{action="confirm",issuer,ticket,owner,control},unavailable,true);
            if(!same()||LinkText(checkedIntent,"ticket")!=ticket||LinkText(checkedIntent,"operation")!=linkedIntent.Operation||LinkText(checkedIntent,"seal")!=linkedIntent.Seal)throw new InvalidOperationException(unavailable);
            if(local&&LinkText(checkedIntent,"link",64)!=LinkText(response,"link",64))throw new InvalidOperationException(unavailable);
            long end=checkAt+Math.Min(1200,Convert.ToInt32(checkedIntent["remaining"]));
            work.Linked=linkedIntent;work.ReceiptButton=control;
            return ()=>SourceFresh(rev,selectionAt,end);
    }
    // The task engine knows only the scene attempt and verdict. The existing
    // application adapter owns the operation number, intent and sealed receipt.
    async Task DispatchSceneReceipt(FlowPlan work,int rev){
        var scope=sharedScene;var field=work.Current.Dest;int selected=targetGeneration;
        Func<bool> valid=()=>Current(rev)&&plan==work&&ValidScene(scope)&&work.SceneLease==scope.Id&&
            !work.Expired&&mode.SelectedIndex==2&&!HasWords&&selected==targetGeneration;
        if(!valid()||!ReleaseReady(work)||!Review(work,work.Steps.ToArray(),false)||!valid()){
            if(plan==work)InvalidatePlan("本次业务操作未执行。请重新观察。");return;
        }
        if(!await CheckSceneOwner(work,rev)||!valid())return;
        building=true;EnterTransfer();bool progress=false;
        try{
            var permit=await AuthorizeReceipt(work,field,rev,selected,valid);
            if(permit==null||!valid()||!permit())throw new OperationCanceledException();
            work.LinkArmed=true;busy=true;applyingScene=work;ForgetBackup();
            RememberSceneResult(work.SceneRequest,"已关联业务回执 · "+field.Caption+Environment.NewLine+work.SceneConditions);
            SceneProgress(work,"started");progress=true;
            State("running","核对原生按钮和业务号，仅调用一次。",0,1);
            await Task.Run(()=>{using(FlowStore.Lock()){
                Func<bool> live=()=>Current(rev)&&ValidScene(scope)&&permit()&&applyingScene==work;
                if(!live()||NativeButton(field)!=work.ReceiptButton)throw new OperationCanceledException();
                if(work.SceneJournal!=null)FlowStore.AdvanceGraph(work.SceneJournal,work.SceneRequest);
                work.Execute(live,false,false);
            }});
            EndLease();SceneProgress(work,"sent");progress=false;
            if(!Current(rev))return;
            var linked=work.Linked;FlowStore.Ticket t;using(FlowStore.Lock())t=FlowStore.Previous();
            if(t==null||t.SceneAttempt!=work.SceneRequest||t.Run!=work.RunId||FlowStore.Ref(t)!=work.ResumeRef||
                !t.Unresolved||t.Business==null||t.Business.Seal!=linked.Seal)throw new InvalidOperationException(unknownBusiness);
            State("uncertain","已调用，正在按原号检查业务流水。",0,1,"business-wait");
            string text=await ResolveReceipt(t,rev);if(!Current(rev))return;
            bool applied=t.Business.Outcome=="applied";
            State(applied?"partial":t.Unresolved?"uncertain":"stopped",text+(applied?" 请重新观察预期界面。":""),0,1,BusinessStage(t));
        }catch(Exception e){
            if(!ended&&Current(rev))State(work.Dispatched?"uncertain":"stopped",Reason(e)+(work.Dispatched?" 请查原业务回执，勿重复提交。":" 尚未调用。"));
        }finally{
            if(progress)SceneProgress(work,work.Dispatched?"unknown":"unsent");
            else if(!work.Dispatched)SceneProgress(work,"cancelled");
            if(plan==work)plan=null;work.LinkArmed=false;work.Linked=null;work.ReceiptButton=null;
            busy=building=false;applyingScene=null;ExitTransfer();if(!ended){RefreshTicket();Buttons();}
        }
    }
    async void DispatchWithReceipt(){
        FlowField field;if(!SeparateAction("press",out field))return;
        InvalidatePlan("");int rev=revision,selectionAt=targetGeneration;building=true;EnterTransfer();FlowPlan work=null;
        try{
            var page=selectedPage;
            work=await Task.Run(()=>new FlowPlan(new[]{field.Key+"!receipt"},new List<FlowField>{field},()=>Current(rev),page));
            var live=await AuthorizeReceipt(work,field,rev,selectionAt,()=>StillHere(rev,field));
            if(live==null)return;
            if(!live()||!StillHere(rev,field))throw new OperationCanceledException();
            var linkedIntent=work.Linked;work.LinkArmed=true;busy=true;ForgetBackup();State("running","正在核对原操作和按钮…",0,1);
            await Task.Run(()=>{using(FlowStore.Lock()){
                if(NativeButton(field)!=work.ReceiptButton||!live())throw new OperationCanceledException();
                work.Execute(live,false,false);
            }});
            EndLease();
            if(!Current(rev))return;
            State("uncertain","按钮调用已返回，正在独立核对原业务操作号。",0,1,"business-wait");
            FlowStore.Ticket t;using(FlowStore.Lock())t=FlowStore.Previous();
            if(t==null||t.Run!=work.RunId||FlowStore.Ref(t)!=work.ResumeRef||!t.Unresolved||t.Business==null||t.Business.Seal!=linkedIntent.Seal)throw new InvalidOperationException(unknownBusiness);
            string text=await ResolveReceipt(t,rev);if(!Current(rev))return;
            bool applied=t.Business.Outcome=="applied";State(applied?"complete":t.Unresolved?"uncertain":"stopped",text,applied?1:0,1,BusinessStage(t));
        }catch(Exception e){if(Current(rev))State(work!=null&&work.Dispatched?"uncertain":"stopped",Reason(e)+(work!=null&&work.Dispatched?" 请点「查业务回执」。":""));}
        finally{
            bool writing=busy;busy=building=false;ExitTransfer();
            if(!ended){RefreshTicket();if(writing&&!Current(rev))State(held?"uncertain":"stopped","已停止后续操作。请按原号查业务回执，不会重复调用。");}
        }
    }
    async Task<bool> OfferEndReceiptCheck(FlowStore.Ticket t,int rev){
        if(t.SceneAttempt==null||t.Business==null||t.Business.Outcome!="applied"||t.TaskReview!=null||t.Unresolved||!linked)return false;
        var result=await Exchange(rev,new{action="task-proof-status",id=t.SceneAttempt},"无法确认原任务。请在原会话检查任务状态。");
        object active;
        if(!Current(rev)||!result.TryGetValue("active",out active)||!true.Equals(active))return false;
        if(!Confirm("业务已生效 · 仅结束界面核验","保留业务回执，不重发，不放行依赖此步的操作。",
            FlowStore.BusinessText(t)+Environment.NewLine+(localAttempt==t.SceneAttempt?localEffect:"")+Environment.NewLine+
            "界面未判成功。可返回，重新共享原窗口组后仅复读结果；若已有失败信号，请结束本步并修订余项。","结束本步核验")||!Current(rev))return true;
        using(FlowStore.Lock()){
            var current=FlowStore.Previous();
            if(current==null||FlowStore.Ref(current)!=FlowStore.Ref(t)||current.SceneAttempt!=t.SceneAttempt||current.Business==null||
                current.Business.Outcome!="applied"||current.TaskReview!=null||current.Unresolved)throw new InvalidOperationException("原业务记录已变，请重新核对。");
            current.TaskReview="retired";FlowStore.Finish(current,current.State);
        }
        emit(new{kind="flow-scene-reviewed",id=t.SceneAttempt,outcome="retired"});
        notice.Text="已保留生效回执，界面未判成功。请修订余项，不要重新提交。";return true;
    }
    void ShowReceiptDetail(string value,int rev){
        if(!Current(rev))return;
        using(var box=new SceneDialog{Text="核对详情 · 只读",Font=Font,ClientSize=new System.Drawing.Size(638,266),FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,MinimizeBox=false,StartPosition=FormStartPosition.CenterParent}){
            var log=new TextBox{Multiline=true,ReadOnly=true,Text=value,WordWrap=true,ScrollBars=ScrollBars.Vertical,BackColor=System.Drawing.Color.White,AccessibleName="原任务操作和核对结果"};log.SetBounds(16,15,605,179);
            var back=new Button{Text="关闭",DialogResult=DialogResult.Cancel};back.SetBounds(491,210,130,39);box.Controls.AddRange(new Control[]{log,back});box.CancelButton=back;detail=box;
            try{box.ShowDialog(this);}finally{FinishDialog(box);}
        }
    }
    async void LookupBusiness(){
        if(!CanStart(false)||!linked)return;InvalidatePlan("");int rev=revision;building=true;Buttons();
        try{
            FlowStore.Ticket[] stored;using(FlowStore.Lock())stored=FlowStore.ReceiptList();
            var records=stored;
            if(records.Length==0){notice.Text="没有可复查的已关联业务操作。「业务核验」或「业务按钮」建立此类记录。";return;}
            var options=records.Select(t=>t.When+" · "+t.Business.Issuer+" · "+t.Business.Operation+" · "+(t.State=="unsent"?"未调用":t.Business.Outcome=="applied"?"已生效":t.Business.Outcome=="refused"?(t.Business.Reason=="duplicate"?"编号重复":"已拒绝"):t.Business.Outcome=="pending"?"处理中":"未确认")+" · "+t.Run.Substring(0,8)).ToArray();
            var chosen=ChooseLink("查业务回执 · 不会派发","按记录的来源和原操作号复查未决操作、最近 20 份已结案及 10 份未调用记录。旧记录须回到原会话和工作区，来源须能查询历史流水。",options,rev);
            if(chosen==null||!Current(rev))return;var record=records[Array.IndexOf(options,chosen)];
            if(record.State=="unsent"){var reason=FlowStore.BusinessText(record);State("ready",reason);ShowReceiptDetail(reason,rev);return;}
            var result=await ResolveReceipt(record,rev);if(!Current(rev))return;
            ShowReceiptDetail(result,rev);
            if(Current(rev))State(FlowStore.NeedsProof(record)?"uncertain":"ready",result,0,0,BusinessStage(record));
        }catch(Exception e){if(Current(rev))notice.Text=Reason(e);}
        finally{building=false;if(!ended)RefreshTicket();}
    }
}
