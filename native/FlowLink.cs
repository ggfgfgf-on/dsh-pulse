using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;

sealed partial class FlowDesk {
    readonly Button webFill=new Button(),business=new Button(),lookupReceipt=new Button(),dataHub=new Button();
    string linkNonce;TaskCompletionSource<Dictionary<string,object>> linkWait;
    readonly bool linked;
    volatile int targetGeneration;bool selectingLink;
    string boundReply;
    internal void RevokeLink(string nonce){
        string held=System.Threading.Volatile.Read(ref boundReply);
        // Interlocked compares object references. The wire text is a new string.
        if(held!=null&&String.Equals(nonce,held,StringComparison.Ordinal))System.Threading.Interlocked.CompareExchange(ref boundReply,null,held);
    }
    void EndLease(){
        if(System.Threading.Interlocked.Exchange(ref boundReply,null)!=null)emit(new{kind="flow-link-abort"});
    }
    void EnterTransfer(){selectingLink=true;target.Enabled=false;Buttons();}
    void ExitTransfer(){EndLease();selectingLink=false;if(!ended)target.Enabled=true;}
    void SelectionFence(){
        targetGeneration++;
        if(selectingLink)InvalidatePlan("目标已改选，已撤销交接。请重新核对。",true);
    }
    bool SourceFresh(int rev,int generation,long end){
        return Current(rev)&&System.Threading.Volatile.Read(ref boundReply)!=null&&targetGeneration==generation&&clock.ElapsedMilliseconds<end;
    }
    void SetupLinks(){
        var heading=TextAt(20,653,138,"5   交接与复核");heading.Font=new Font(Font,FontStyle.Bold);heading.ForeColor=green;
        ActionAt(164,648,180,"网页转填",TransferRow,webFill);
        ActionAt(354,648,180,"业务按钮",DispatchWithReceipt,business);
        ActionAt(544,648,198,"查业务回执",LookupBusiness,lookupReceipt);
        ActionAt(752,648,204,"本机数据",ManageData,dataHub);
        UpdateLinks();
    }
    void UpdateLinks(){
        bool idle=!ended&&!busy&&!building&&!SpeechPending&&!exitRequested;
        webFill.Enabled=business.Enabled=linked&&idle&&!HasWords&&!held&&!hasTail;
        browseWeb.Text=WaitingWebPage?"继续换网页":"网页来源 / 示范";
        browseWeb.Enabled=linked&&idle&&!HasWords&&!held&&(WaitingWebPage||!hasTail&&remainder==null);
        lookupReceipt.Enabled=linked&&idle;dataHub.Enabled=idle;
    }
    void CancelExchange(){
        EndLease();
        var waiting=linkWait;if(waiting==null)return;
        linkWait=null;linkNonce=null;waiting.TrySetCanceled();emit(new{kind="flow-link-abort"});
    }
    void ReplyLink(Dictionary<string,object> packet){
        if(linkWait==null||!packet.ContainsKey("nonce")||packet["nonce"] as string!=linkNonce)return;
        linkWait.TrySetResult(packet);
    }
    async Task<Dictionary<string,object>> Exchange(int rev,object body,string unavailable,bool bind=false,bool pageRead=false){
        if(!Current(rev)||linkWait!=null)throw new OperationCanceledException();
        string nonce=Guid.NewGuid().ToString("N");linkNonce=nonce;
        if(bind)System.Threading.Volatile.Write(ref boundReply,nonce);
        var waiting=linkWait=new TaskCompletionSource<Dictionary<string,object>>(TaskCreationOptions.RunContinuationsAsynchronously);
        try{
            emit(new{kind="flow-link-query",nonce,request=body});
            if(await Task.WhenAny(waiting.Task,Task.Delay(pageRead?6700:4200))!=waiting.Task){CancelExchange();throw new InvalidOperationException(unavailable);}
            var response=await waiting.Task;
            if(!Current(rev)||linkNonce!=nonce||bind&&System.Threading.Volatile.Read(ref boundReply)!=nonce)throw new OperationCanceledException();
            object issue;
            if(response.TryGetValue("issue",out issue)){
                if((string)issue=="top"||(string)issue=="bottom")throw new WebNotSent((string)issue=="top");
                if((string)issue=="not-sent")throw new WebNotSent();
                if((string)issue=="expired")throw new InvalidOperationException(LostRow);
                if((string)issue=="page")throw new InvalidOperationException("未读到稳定的受控页面，请先在当前会话打开页面。");
                string field=issue as string;
                if(field!=null&&field.StartsWith("inbox-field-",StringComparison.Ordinal)){
                    string hint=InboxStore.InputIssue.Hint(field.Substring("inbox-field-".Length));
                    if(hint!=null)throw new InvalidOperationException(hint);
                }
                if((string)issue=="inbox-draft")throw new InvalidOperationException("未能核对本机待办草稿。请看收件箱内提示，确认标题、日期与原窗口。");
                if((string)issue=="inbox-history")throw new InvalidOperationException("未能核对这笔本机登记。请回到原会话和工作区，必要时用 /pulse inbox 重开待办库，再查原号。");
                if((string)issue=="source")throw new InvalidOperationException("原业务回执来源不可用。请检查适配器注册，勿重复提交。");
                if((string)issue=="task-busy")throw new InvalidOperationException("任务仍在使用。请先核对原号、结束共享或撤回修改，载入时需空任务。");
                if((string)issue=="queue-linked")throw new InvalidOperationException("任务已关联其他位置，请使用菜单中标明跟进中的位置。");
                if((string)issue=="empty-memory")throw new InvalidOperationException("没有未过期的经验。可在「通用任务断点与经验」中清除副本。");
                if((string)issue=="binding")throw new InvalidOperationException("原会话、工作区或业务操作的绑定不符。请回到原会话或查询原应用。");
            }
            if(!response.ContainsKey("ok")||!true.Equals(response["ok"]))throw new InvalidOperationException(unavailable);
            return response;
        }finally{if(linkWait==waiting){linkWait=null;linkNonce=null;}}
    }
    static string LinkText(Dictionary<string,object> reply,string key,int limit=160){
        object raw;string value=reply.TryGetValue(key,out raw)?raw as string:null;
        if(String.IsNullOrWhiteSpace(value)||value.Length>limit||value.Trim()!=value||value.Any(c=>Char.IsControl(c)||c==0x2028||c==0x2029))throw new InvalidOperationException("来源内容不可用。请重新核对。");
        return value;
    }
    bool SeparateAction(string op,out FlowField field){
        field=target.SelectedItem as FlowField;
        if(!CanStart()||HasWords||!linked)return false;
        RefreshTicket(true);if(held||hasTail)return false;
        if(field==null||field.Item.Op!=op||field.Item.InvokeRole!=null||!fields.Contains(field)){notice.Text=op=="fill"?"请在左侧选定一个文本输入框。":"请先选定一个可通过原生回执核对的按钮。";return false;}
        if(remainder!=null||!String.IsNullOrWhiteSpace(editor.Text)){notice.Text="本次单独操作不能混入旧清单。请先处理未派发步骤或清空草稿。";return false;}
        return true;
    }
    static void FilterRecords(ComboBox list,string[] records,string contains){
        list.Items.AddRange(records.Where(x=>x.IndexOf(contains,StringComparison.OrdinalIgnoreCase)>=0).ToArray());
        list.SelectedIndex=-1;
    }
    string ChooseLink(string title,string body,string[] choices,int rev){
        using(var picker=new SceneDialog{Text=title,Font=Font,ClientSize=new Size(650,254),StartPosition=FormStartPosition.CenterParent,MinimizeBox=false,MaximizeBox=false,FormBorderStyle=FormBorderStyle.FixedDialog}){
            var note=new Label{Text=body,UseMnemonic=false};note.SetBounds(18,16,609,103);
            var text=new TextBox{MaxLength=14,AccessibleName="可转填的网页行编号"};text.SetBounds(18,126,608,32);
            var listBox=new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList,AccessibleName="业务回执来源"};listBox.SetBounds(18,126,608,32);
            bool searchable=choices!=null&&title.StartsWith("查业务回执",StringComparison.Ordinal);
            if(searchable){
                note.Height=61;text.MaxLength=80;text.AccessibleName="按业务操作号或来源筛选";text.SetBounds(18,79,608,33);
                text.TextChanged+=(s,e)=>{listBox.Items.Clear();FilterRecords(listBox,choices,text.Text.Trim());};
                listBox.DropDownWidth=840;picker.Controls.Add(text);
            }
            var back=new Button{Text="返回",DialogResult=DialogResult.Cancel};back.SetBounds(366,197,100,36);
            var ok=new Button{Text="只读核对",Enabled=false,DialogResult=DialogResult.OK};ok.SetBounds(483,197,145,36);
            if(searchable)text.TextChanged+=(s,e)=>ok.Enabled=listBox.SelectedIndex>=0;
            if(choices==null){
                text.TextChanged+=(s,e)=>ok.Enabled=System.Text.RegularExpressions.Regex.IsMatch(text.Text.Trim(),@"^[a-f0-9]{8}-[1-9][0-9]?$");
                picker.Controls.Add(text);
            }else{
                listBox.Items.AddRange(choices);listBox.SelectedIndexChanged+=(s,e)=>ok.Enabled=listBox.SelectedIndex>=0;picker.Controls.Add(listBox);
            }
            picker.Controls.AddRange(new Control[]{note,back,ok});picker.CancelButton=back;detail=picker;
            try{if(picker.ShowDialog(this)!=DialogResult.OK||!Current(rev))return null;return choices==null?text.Text.Trim():listBox.Text;}
            finally{FinishDialog(picker);}
        }
    }
    bool StillHere(int rev,FlowField field){return Current(rev)&&!HasWords&&target.SelectedItem==field&&fields.Contains(field)&&remainder==null&&String.IsNullOrWhiteSpace(editor.Text);}
    async void TransferRow(){
        FlowField dest;if(!SeparateAction("fill",out dest))return;
        InvalidatePlan("");int rev=revision,selectionAt=targetGeneration;building=true;EnterTransfer();FlowPlan work=null;bool readingWeb=false;
        const string missing="网页行已改变、过期或不能作为完整文字。请重新输入 /pulse listen web，选择标有「可转填」的行。";
        try{
            var row=ChooseLink("网页转填 · 只取一行","将网页上的完整文字转到 "+dest.Caption+"。先在本会话输入 /pulse listen web，粘贴标有「可转填」的行编号。当前页不滚动、不跳转。",null,rev);
            if(row==null||!StillHere(rev,dest))return;
            readingWeb=true;
            State("reading","正在核对网页行和输入框原值…");
            var preview=await Exchange(rev,new{action="web-preview",row},missing);
            var value=LinkText(preview,"value",84);var ticket=LinkText(preview,"ticket",40);
            long untilWeb=clock.ElapsedMilliseconds+Math.Min(30000,Convert.ToInt32(preview["remaining"]));
            var page=selectedPage;
            work=await Task.Run(()=>new FlowPlan(new[]{dest.Key+"="+value},new List<FlowField>{dest},()=>Current(rev),page));
            if(!StillHere(rev,dest))return;
            if(work.Current.Before==value){readingWeb=false;State("ready","目标文字已相同，没有派发。无法据此证明原操作归属。");return;}
            string detailText="受控页面行 "+row+Environment.NewLine+"原样文字："+value+Environment.NewLine+dest.Window.App.RelationLabel()+Environment.NewLine+work.Current.Preview;
            if(!Confirm("确认网页转填","只向这个输入框填写一次。确认后会再次核对网页和目标，未保存或提交。",detailText,"核对并填写一次"))return;
            if(!StillHere(rev,dest))return;
            long since=clock.ElapsedMilliseconds;if(since>=untilWeb)throw new InvalidOperationException(missing);
            var check=await Exchange(rev,new{action="web-check",ticket},missing,true);
            if(LinkText(check,"value",84)!=value||LinkText(check,"ticket",40)!=ticket||!StillHere(rev,dest))throw new InvalidOperationException(missing);
            long deadline=Math.Min(untilWeb,since+Math.Min(1400,Convert.ToInt32(check["remaining"])));
            readingWeb=false;work.WebRow=row;busy=true;ForgetBackup();State("running","网页双读一致，正在核对目标…",0,1);
            await Task.Run(()=>{using(FlowStore.Lock())work.Execute(()=>SourceFresh(rev,selectionAt,deadline),false,false);});
            if(Current(rev))State("complete","网页转填已读回 · 操作 "+work.RunId+"。仅核对文字，业务未确认。",1,1,"field-match");
        }catch(Exception ex){readingWeb=false;if(Current(rev))State(work!=null&&work.Dispatched?"uncertain":"stopped",Reason(ex)+(work!=null&&work.Dispatched?" 请核对上次，不会重发。":" 未继续派发。"));}
        finally{
            bool sent=busy;busy=building=false;ExitTransfer();
            if(readingWeb&&Current(rev))State("ready","本次网页转填已取消，未写入。");
            if(!ended){RefreshTicket();if(sent&&!Current(rev))State(held?"uncertain":"stopped","网页转填调用已返回。请核对上次。未继续执行。");}
        }
    }
}
