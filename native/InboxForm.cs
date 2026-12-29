using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Automation;
using System.Windows.Forms;

sealed class InboxForm:Form {
    readonly Color ink=Color.FromArgb(25,46,70),green=Color.FromArgb(11,107,95);
    readonly Label status=new Label{UseMnemonic=false};
    readonly TextBox[] edits=new TextBox[5];
    readonly Button post=new Button(),list=new Button(),clear=new Button(),saveDraft=new Button();
    readonly Stopwatch clock=Stopwatch.StartNew();
    readonly System.Windows.Forms.Timer timer=new System.Windows.Forms.Timer{Interval=125};
    readonly JavaScriptSerializer wire=new JavaScriptSerializer();
    readonly int pid;readonly string birth;readonly long epoch;
    string hwnd,control,operation,seal,approval,authorized;volatile string revoked;
    long deadline;bool committing,closed,blocked,initializing,dirty,leaving,closeRequested;string savedToken,savedFingerprint,duplicate;
    InboxStore store;Form child;
    internal InboxForm(){
        using(var proc=Process.GetCurrentProcess()){pid=proc.Id;birth=proc.StartTime.ToUniversalTime().Ticks.ToString(CultureInfo.InvariantCulture);}
        epoch=DateTime.UtcNow.Ticks/TimeSpan.TicksPerMillisecond;
        Text="Pulse · 本机待办收件箱";StartPosition=FormStartPosition.CenterScreen;
        Font=new Font("Microsoft YaHei UI",10);ForeColor=ink;BackColor=Color.FromArgb(246,249,251);
        ClientSize=new Size(714,570);MinimumSize=new Size(600,508);AutoScroll=true;
        var frame=new TableLayoutPanel{ColumnCount=2,RowCount=10,Padding=new Padding(20,12,20,10),Dock=DockStyle.Top,Height=558};
        frame.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,116));frame.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
        foreach(int h in new[]{40,57,43,43,43,43,43,65,94,63})frame.RowStyles.Add(new RowStyle(SizeType.Absolute,h));
        Controls.Add(frame);
        var heading=new Label{Text="新建本机待办",Font=new Font(Font.FontFamily,15,FontStyle.Bold),TextAlign=ContentAlignment.MiddleLeft};
        Wide(frame,heading,0);
        Wide(frame,new Label{Text="在 /pulse flow 中选此窗口。填写后，将「登记待办」设为末步「业务核验」。只在本机登记，不发送消息。",TextAlign=ContentAlignment.MiddleLeft},1);
        var labels=new[]{"待办标题","来源编号","经办人","截止日","备注"};
        var limits=new[]{100,48,48,10,160};
        for(int i=0;i<labels.Length;i++){
            frame.Controls.Add(new Label{Text=labels[i]+(i==0?"（必填）":""),TextAlign=ContentAlignment.MiddleLeft,Dock=DockStyle.Fill},0,i+2);
            var edit=edits[i]=new TextBox{AccessibleName=labels[i],Name="InboxField"+i,Dock=DockStyle.Fill,Margin=new Padding(3,8,3,3),MaxLength=limits[i]};
            edit.TextChanged+=(s,e)=>ChangedDraft();frame.Controls.Add(edit,1,i+2);
        }
        Wide(frame,new Label{Text="标题最多 100 字。来源编号不区分大小写，办结后也不能重用。编号和经办人各 48 字，日期 yyyy-MM-dd，备注 160 字。经办人仅作标记。",TextAlign=ContentAlignment.MiddleLeft},7);
        status.AccessibleName="登记结果";status.ForeColor=green;status.TextAlign=ContentAlignment.MiddleLeft;Wide(frame,status,8);
        var buttons=new FlowLayoutPanel{WrapContents=false,Dock=DockStyle.Fill,Margin=Padding.Empty};Wide(frame,buttons,9);
        Setup(buttons,list,"查看待办",102,ViewItems);Setup(buttons,saveDraft,"保存草稿",114,SaveDraft);
        Setup(buttons,clear,"清空草稿",103,Clear);Setup(buttons,post,"登记待办",140,Post);
        post.Name="PulseInboxRegister";post.BackColor=green;post.ForeColor=Color.White;
        foreach(var e in edits)e.Enabled=false;list.Enabled=saveDraft.Enabled=clear.Enabled=post.Enabled=false;
        status.Text="正在连接本机待办库…";timer.Tick+=(s,e)=>Expire();
        FormClosing+=(s,e)=>{
            if(committing){closeRequested=true;e.Cancel=true;return;}
            if(!leaving&&Unsaved()&&MessageBox.Show(this,"当前有未保存的内容。关闭后只保留上次手动保存的版本，仍要关闭吗？","未保存的待办",MessageBoxButtons.OKCancel,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.OK){e.Cancel=true;return;}
            closed=true;timer.Stop();Release("closed");
        };
        FormClosed+=(s,e)=>{timer.Dispose();if(store!=null)store.Dispose();};
        Shown+=(s,e)=>{hwnd=Handle.ToInt64().ToString(CultureInfo.InvariantCulture);Send(new{kind="ready"});StartPipe();};
    }
    static void Wide(TableLayoutPanel panel,Control c,int row){c.Dock=DockStyle.Fill;panel.Controls.Add(c,0,row);panel.SetColumnSpan(c,2);}
    void Setup(FlowLayoutPanel panel,Button b,string caption,int width,Action action){
        b.Text=b.AccessibleName=caption;b.Width=width;b.Height=35;b.FlatStyle=FlatStyle.Flat;b.FlatAppearance.BorderSize=0;
        b.BackColor=Color.FromArgb(223,233,240);b.Click+=(s,e)=>action();panel.Controls.Add(b);
    }
    void Send(object message){lock(wire){Console.WriteLine(wire.Serialize(message));Console.Out.Flush();}}
    void StartPipe(){
        var thread=new Thread(()=>{
            try{
                string line;var parser=new JavaScriptSerializer{MaxJsonLength=4096};
                var timing=new ProcessClock();
                while((line=Console.ReadLine())!=null){
                    if(line.Length>4096)break;
                    var packet=parser.Deserialize<Dictionary<string,object>>(line);
                    if(timing.Reply(packet,clock,Send))continue;
                    string what=packet["action"] as string;
                    if(what=="withdraw"){
                        string op=packet["operation"] as string;
                        if(FlowStore.ReturnedInbox(op))continue;
                        revoked=op;
                    }
                    if(what=="close"||what=="stop")revoked="*";
                    if(what=="reserve"&&revoked=="*")revoked=null;
                    BeginInvoke((Action)(()=>Receive(packet)));
                }
            }catch{}
            revoked="*";try{BeginInvoke((Action)(()=>{leaving=true;Close();}));}catch{}
        });thread.IsBackground=true;thread.Start();
    }
    void ChangedDraft(){
        if(initializing)return;
        if(authorized!=null)Release("edited");
        if(blocked)return;
        operation=Guid.NewGuid().ToString("N");dirty=edits.Any(e=>e.TextLength>0);
        duplicate=null;list.Text=list.AccessibleName="查看待办";
        foreach(var edit in edits)edit.BackColor=Color.White;
        if(dirty)try{CurrentCard();}catch(InboxStore.InputIssue error){
            int at=Array.IndexOf(new[]{"title","ref","person","date","note"},error.Code);
            if(at>=0)edits[at].BackColor=Color.FromArgb(255,237,222);
            status.Text=error.Message;return;
        }
        status.Text=savedToken!=null&&Unsaved()?"内容已改动，请更新已存草稿后登记。":dirty?"草稿尚未登记。请在连续任务中核对这次内容和操作号。":"填写待办标题后，可在连续任务中确认登记。";
    }
    InboxStore.Card CurrentCard(){
        var card=new InboxStore.Card{Title=edits[0].Text,Reference=edits[1].Text,Assigned=edits[2].Text,Due=edits[3].Text,Note=edits[4].Text};
        card.Validate();return card;
    }
    void Fail(){blocked=true;post.Enabled=clear.Enabled=saveDraft.Enabled=list.Enabled=false;foreach(var e in edits)e.Enabled=false;status.Text="本机待办库未能可靠读写。请在原会话关闭并重新打开收件箱，再查原号，不要重复登记。";}
    void Release(string reason){
        var op=authorized;if(op==null)return;
        authorized=seal=null;operation=Guid.NewGuid().ToString("N");
        try{store.Release(op,reason);}catch{Fail();}
    }
    void Expire(){
        if(committing||authorized==null)return;
        if(clock.ElapsedMilliseconds>=deadline||revoked==authorized||revoked=="*"){
            Release("expired");if(!blocked)status.Text="已撤销本次待办登记。草稿保留，原号可在连续任务中复查。";
        }
    }
    bool Ready {get{return !closed&&!blocked&&store!=null&&child==null&&Visible&&Enabled&&WindowState!=FormWindowState.Minimized&&post.Enabled;}}
    bool CanPost(string current){
        return FlowStore.ReturnedInbox(current)&&Ready&&authorized==current&&operation==current&&revoked!=current&&revoked!="*"&&clock.ElapsedMilliseconds<deadline&&
            FlowStore.InboxDispatch(current,approval);
    }
    bool Unsaved(){
        if(!dirty)return savedToken!=null;
        if(savedToken==null)return true;
        try{return CurrentCard().Digest(savedToken)!=savedFingerprint;}catch{return true;}
    }
    void SaveDraft(){
        if(!Ready||committing||authorized!=null)return;
        try{
            var card=CurrentCard();savedToken=store.SaveDraft(savedToken,card);savedFingerprint=card.Digest(savedToken);
            status.Text="已加密保存这一份待办草稿。原会话重开收件箱可恢复，登记预留时移除。";
        }catch(InvalidOperationException e){status.Text=e.Message;}catch{status.Text="未能保存草稿。请核对本机待办库。";}
    }
    void Clear(){
        if(!Ready||committing||authorized!=null||!dirty&&savedToken==null)return;
        if(MessageBox.Show(this,savedToken==null?"清除当前未登记的草稿？":"同时清除本机已存草稿和当前未登记的内容？不会更改已登记待办。","清空草稿",MessageBoxButtons.OKCancel,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.OK)return;
        try{store.Discard(savedToken);savedToken=savedFingerprint=null;}catch{status.Text="无法清除已存草稿，本次内容保留。";return;}
        ResetFields();ChangedDraft();
    }
    void ResetFields(){initializing=true;try{foreach(var e in edits)e.Clear();}finally{initializing=false;}dirty=false;duplicate=null;list.Text=list.AccessibleName="查看待办";operation=Guid.NewGuid().ToString("N");}
    async void Post(){
        if(committing||!Ready)return;
        string op=authorized;
        if(op==null){status.Text="请在连续任务选择「登记待办」并用「业务核验」确认。仅点击不会登记。";return;}
        committing=true;
        try{
            var card=CurrentCard();
            // Invoke may return before or after this callback. Yield the UI thread
            // until the caller has recorded its return for this exact operation.
            while(authorized==op&&clock.ElapsedMilliseconds<deadline&&revoked!=op&&revoked!="*"&&!FlowStore.ReturnedInbox(op))await Task.Delay(18);
            if(card.Digest(op)!=seal||!CanPost(op)){Release("expired");if(!blocked)status.Text="草稿或本次确认已失效，未登记。请核对原操作。";return;}
            string result=store.Post(op,card,()=>CanPost(op));authorized=seal=null;
            if(result=="posted"){ResetFields();status.Text="已登记到本机待办，可点「查看待办」。业务操作号 "+op;}
            else{
                operation=Guid.NewGuid().ToString("N");
                if(result=="duplicate"){
                    duplicate=card.Reference;list.Text=list.AccessibleName="查看已有";
                    status.Text="此来源编号已登记，点「查看已有」定位原待办。本次拒绝操作号："+op;
                }else status.Text="确认已过期，未登记。操作号 "+op;
            }
        }catch(OperationCanceledException){
            Release("cancelled");if(!blocked)status.Text="登记确认已取消，事务已回滚，原内容保留。请查原操作号 "+op;
        }catch{Release("failed");Fail();}
        finally{committing=false;if(!closed)Send(new{kind="inbox-settled",operation=op});if((closeRequested||leaving)&&!closed){closeRequested=false;Close();}}
    }
    void Receive(Dictionary<string,object> packet){
        if(closed)return;
        string action=packet["action"] as string;
        if(action=="ask-close"){if(child!=null)child.Close();Close();return;}
        if(action=="close"){leaving=true;if(child!=null)child.Close();Close();return;}
        if(action=="stop"||action=="withdraw"){
            if(authorized!=null&&(action=="stop"||authorized==packet["operation"] as string)){
                Release("cancelled");if(!blocked)status.Text="本次登记许可已撤销，已登记待办保留。";
            }
            return;
        }
        string nonce=packet["nonce"] as string;
        if(nonce==null||!Regex.IsMatch(nonce,@"\A[a-f0-9]{32}\z"))return;
        try{
            if(action=="connect"&&store==null){Connect(packet["bucket"] as string,nonce);return;}
            Expire();if(!Ready||committing)throw new InvalidOperationException();
            if(action=="peek"){
                if(savedToken!=null&&Unsaved())throw new InboxStore.InputIssue("save");
                var card=CurrentCard();
                if(authorized!=null||!dirty)throw new InvalidOperationException();
                Send(new{kind="inbox-reply",nonce,ok=true,operation,state="draft",link=card.Digest(operation)});return;
            }
            if(action=="reserve"){
                if(savedToken!=null&&Unsaved())throw new InvalidOperationException();
                var card=CurrentCard();string link=card.Digest(operation);
                if(authorized!=null||operation!=packet["operation"] as string||link!=packet["link"] as string||!dirty||revoked=="*"||revoked==operation)throw new InvalidOperationException();
                approval=packet["seal"] as string;
                if(approval==null||!Regex.IsMatch(approval,@"\A[a-f0-9]{64}\z"))throw new InvalidOperationException();
                store.Reserve(operation,epoch,pid,birth,hwnd,control,card,link,savedToken);
                savedToken=savedFingerprint=null;
                authorized=operation;seal=link;deadline=clock.ElapsedMilliseconds+3200;
                status.Text="已核对本机草稿，正在等待原号登记。请勿另行点击。";
                Send(new{kind="inbox-reply",nonce,ok=true,operation,link});return;
            }
        }catch(InboxStore.InputIssue e){
            status.Text=e.Message;Send(new{kind="inbox-reply",nonce,ok=false,issue=e.Code});return;
        }catch(InvalidOperationException e){
            if(action=="peek"&&e.Message.Any(c=>c>127))status.Text=e.Message;
        }catch{if(action=="reserve")Fail();}
        Send(new{kind="inbox-reply",nonce,ok=false});
    }
    async void Connect(string bucket,string nonce){
        try{
            store=new InboxStore(bucket);
            post.Enabled=true;
            var root=Handle;int handle=unchecked((int)post.Handle.ToInt64());
            control=await Task.Run(()=>{
                var element=AutomationElement.FromHandle(root);
                var matches=element.FindAll(TreeScope.Descendants,new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Button)).Cast<AutomationElement>().ToArray();
                var target=matches.Single(b=>b.Current.NativeWindowHandle==handle);string key=target.Current.AutomationId;
                if(String.IsNullOrEmpty(key)||!Regex.IsMatch(key,@"\A[A-Za-z0-9_.:-]{1,120}\z")||matches.Count(b=>b.Current.AutomationId==key)!=1)throw new InvalidOperationException();
                return key;
            });
            if(closed)return;
            foreach(var e in edits)e.Enabled=true;list.Enabled=saveDraft.Enabled=clear.Enabled=post.Enabled=true;
            var saved=store.LoadDraft(out savedToken);
            if(saved!=null){
                initializing=true;try{var parts=saved.Fields;for(int i=0;i<parts.Length;i++)edits[i].Text=parts[i];}finally{initializing=false;}
                savedFingerprint=saved.Digest(savedToken);
            }
            timer.Start();ChangedDraft();edits[0].Focus();
            if(saved!=null)status.Text="已恢复本机草稿。请确认五项内容后重新核验。以前的放行无效。";
            Send(new{kind="inbox-reply",nonce,ok=true,instance=store.Instance,owner=new{pid,birth,window=hwnd},control,epoch});
        }catch{if(!closed){Fail();Send(new{kind="inbox-reply",nonce,ok=false});}}
    }
    void ViewItems(){
        if(!Ready||committing||authorized!=null)return;
        using(var view=new Form{Font=Font,Text="本机待办 · 当前会话和工作区",StartPosition=FormStartPosition.CenterParent,ClientSize=new Size(805,567),MinimumSize=new Size(648,493)}){
            var panel=new TableLayoutPanel{Dock=DockStyle.Fill,Padding=new Padding(12),ColumnCount=1,RowCount=5};view.Controls.Add(panel);
            panel.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
            foreach(int n in new[]{47,45,0,163,46})panel.RowStyles.Add(n>0?new RowStyle(SizeType.Absolute,n):new RowStyle(SizeType.Percent,100));
            var lookup=new FlowLayoutPanel{Dock=DockStyle.Fill,WrapContents=false,Margin=Padding.Empty};panel.Controls.Add(lookup,0,0);
            var type=new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList,Width=130,AccessibleName="精确查找类型"};
            type.Items.AddRange(new object[]{"来源编号","登记操作号"});type.SelectedIndex=0;lookup.Controls.Add(type);
            var text=new TextBox{Width=235,MaxLength=48,AccessibleName="来源编号或登记操作号"};lookup.Controls.Add(text);
            var top=new FlowLayoutPanel{Dock=DockStyle.Fill,WrapContents=false,Margin=Padding.Empty};panel.Controls.Add(top,0,1);
            var done=new CheckBox{Text="已办结",Width=93,Height=35};top.Controls.Add(done);
            Button previous=new Button(),next=new Button(),search=new Button(),reset=new Button(),refresh=new Button();
            var message=new Label{Width=226,Height=35,TextAlign=ContentAlignment.MiddleLeft,UseMnemonic=false};
            var rows=new ListView{HideSelection=false,FullRowSelect=true,MultiSelect=false,View=View.Details,Dock=DockStyle.Fill,AccessibleName="本工作区的待办列表"};
            rows.Columns.Add("标题",228);rows.Columns.Add("截止日",110);rows.Columns.Add("经办人",114);rows.Columns.Add("来源编号",160);rows.Columns.Add("登记时间",166);panel.Controls.Add(rows,0,2);
            var detail=new TextBox{AccessibleName="选中待办的内容和原操作号",ReadOnly=true,Multiline=true,ScrollBars=ScrollBars.Vertical,Dock=DockStyle.Fill,BackColor=Color.White};panel.Controls.Add(detail,0,3);
            var bottom=new FlowLayoutPanel{Dock=DockStyle.Fill,WrapContents=false,Margin=Padding.Empty};panel.Controls.Add(bottom,0,4);
            Button back=new Button(),finish=new Button();int index=0;bool byOp=false;string filter=null;
            Action load=()=>{
                rows.Items.Clear();detail.Clear();finish.Enabled=previous.Enabled=next.Enabled=false;done.Enabled=filter==null;
                try{
                    InboxStore.Item[] items;
                    if(filter==null){
                        int count;items=store.Page(done.Checked,index,out count);
                        previous.Enabled=index>0;next.Enabled=(index+1)*25<count;
                        message.Text="共 "+count+" 条 · 第 "+(index+1)+" / "+Math.Max(1,(count+24)/25)+" 页";
                    }else{
                        var found=store.Find(filter,byOp);items=found==null?new InboxStore.Item[0]:new[]{found};
                        message.Text=found==null?"没有匹配项":found.Finished==null?"已定位 · 未办结":"已定位 · 已办结";
                    }
                    foreach(var item in items){var c=item.Data;rows.Items.Add(new ListViewItem(new[]{c.Title,c.Due,c.Assigned,c.Reference,LocalTime(item.Created)}){Tag=item});}
                    if(items.Length==0)detail.Text=filter!=null?"在未办结及已办结待办中均未找到。请使用原登记操作号或来源编号。":done.Checked?"还没有已办结的事项。":"没有待办事项。";
                    if(filter!=null&&items.Length==1){rows.Items[0].Selected=true;rows.Items[0].Focused=true;}
                }catch{rows.Items.Clear();finish.Enabled=previous.Enabled=next.Enabled=false;message.Text="记录不可用，请刷新。";detail.Text="未取得一致的待办与登记流水。";}
            };
            Setup(lookup,search,"查找",93,()=>{if(String.IsNullOrWhiteSpace(text.Text)){text.Focus();return;}filter=text.Text;byOp=type.SelectedIndex==1;load();});
            Setup(lookup,reset,"返回列表",102,()=>{filter=null;text.Clear();index=0;load();});
            text.KeyDown+=(s,e)=>{if(e.KeyCode==Keys.Enter){e.SuppressKeyPress=true;search.PerformClick();}};
            Setup(top,previous,"上一页",90,()=>{index--;load();});Setup(top,next,"下一页",90,()=>{index++;load();});top.Controls.Add(message);
            done.CheckedChanged+=(s,e)=>{index=0;load();};
            rows.SelectedIndexChanged+=(s,e)=>{
                var item=rows.SelectedItems.Count==1?rows.SelectedItems[0].Tag as InboxStore.Item:null;
                finish.Enabled=item!=null&&item.Finished==null;
                detail.Text=item==null?"":(item.Finished==null?"未办结":"已办结 · "+LocalTime(item.Finished))+Environment.NewLine+item.Data.Details()+Environment.NewLine+"原登记操作号："+item.Operation+Environment.NewLine+"登记："+LocalTime(item.Created);
            };
            Setup(bottom,back,"返回",100,view.Close);view.CancelButton=back;Setup(bottom,refresh,"刷新",105,load);
            Setup(bottom,finish,"将选中项标为办结",194,()=>{
                if(rows.SelectedItems.Count!=1)return;var item=(InboxStore.Item)rows.SelectedItems[0].Tag as InboxStore.Item;
                if(item==null||item.Finished!=null||MessageBox.Show(view,"确认办结「"+item.Data.Title+"」？\r\n原操作号："+item.Operation,"办结本机待办",MessageBoxButtons.OKCancel,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.OK)return;
                finish.Enabled=false;
                try{store.FinishTask(item);}catch{ /* Re-read the record even when the return status is uncertain. */ }
                type.SelectedIndex=1;text.Text=filter=item.Operation;byOp=true;load();
                var current=rows.Items.Count==1?rows.Items[0].Tag as InboxStore.Item:null;
                message.Text=current!=null&&current.Finished!=null?"办结已核对 · 见下方详情":"办结未核实，请先刷新。";
                if(current==null||current.Finished==null){rows.Items.Clear();finish.Enabled=false;detail.Text="请点「刷新」按原登记号重新读取，再决定是否办结。";}
            });
            view.Shown+=(s,e)=>{if(duplicate!=null)text.Text=filter=duplicate;load();};
            child=view;try{view.ShowDialog(this);}finally{child=null;}
        }
    }
    static string LocalTime(string iso){return DateTime.Parse(iso,CultureInfo.InvariantCulture,DateTimeStyles.RoundtripKind).ToLocalTime().ToString("yyyy-MM-dd HH:mm:ss");}
    internal static void Run(){using(var window=new InboxForm())Application.Run(window);}
}
