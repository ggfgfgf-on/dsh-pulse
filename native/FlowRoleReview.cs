using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using System.Text.RegularExpressions;
using System.Windows.Forms;

sealed partial class FlowDesk {
    sealed partial class RoleReview:Form {
        readonly FlowDesk desk;readonly RolePlan plan;readonly int rev;
        readonly ListView rows=new ListView{View=View.Details,HideSelection=false,FullRowSelect=true,MultiSelect=false,ShowItemToolTips=true,HeaderStyle=ColumnHeaderStyle.Nonclickable,Dock=DockStyle.Fill};
        readonly Label count=new Label(),status=new Label();
        readonly ComboBox choices=new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList,IntegralHeight=false,MaxDropDownItems=9};
        readonly TextBox info=new TextBox{ReadOnly=true,Multiline=true,WordWrap=true,ScrollBars=ScrollBars.Vertical,BackColor=Color.White,Dock=DockStyle.Fill};
        readonly Button take=new Button(),undo=new Button(),ask=new Button(),single=new Button(),send=new Button(),cancel=new Button(),
            accept=new Button(),park=new Button(),exit=new Button();
        readonly Timer timer=new Timer{Interval=250};
        RoleSlot[] batch;FlowField[][] offered;string token;long until;bool checking,refreshing;volatile bool shown;
        bool unconfirmed,leaving,discard;
        bool Live {get{return shown&&!IsDisposed&&desk.Current(rev)&&plan.Attached(desk);}}
        bool Reviewing {get{return batch!=null;}}
        RoleSlot Selected {get{return rows.SelectedIndices.Count==1?plan.Fields[rows.SelectedIndices[0]]:null;}}
        static Label LabelIn(Label label){
            label.Dock=DockStyle.Fill;label.TextAlign=ContentAlignment.MiddleLeft;label.UseMnemonic=false;label.AutoEllipsis=true;return label;
        }
        static FlowLayoutPanel Bar(){return new FlowLayoutPanel{WrapContents=false,Dock=DockStyle.Fill,Margin=Padding.Empty};}
        Button ActionButton(Button b,string text,int width,Action action,bool primary=false){
            b.Text=text;b.Width=width;b.Height=34;b.FlatStyle=FlatStyle.Flat;b.FlatAppearance.BorderSize=0;
            b.BackColor=primary?desk.green:Color.FromArgb(223,233,240);b.ForeColor=primary?Color.White:desk.ink;
            b.Click+=(s,e)=>action();return b;
        }
        internal RoleReview(FlowDesk owner,RolePlan draft,int revision){
            desk=owner;plan=draft;rev=revision;Font=owner.Font;ForeColor=owner.ink;BackColor=owner.BackColor;
            Text="协作配对 · 本页字段";StartPosition=FormStartPosition.CenterParent;KeyPreview=true;
            AutoScaleMode=AutoScaleMode.None;MinimizeBox=false;MinimumSize=new Size(674,524);
            var area=Screen.FromControl(owner).WorkingArea;
            ClientSize=new Size(Math.Min(910,area.Width-44),Math.Min(656,area.Height-68));
            var grid=new TableLayoutPanel{Dock=DockStyle.Fill,Padding=new Padding(12,7,12,9),ColumnCount=1,RowCount=7};
            grid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
            foreach(int h in new[]{41,-54,45,-46,42,58,43})
                grid.RowStyles.Add(new RowStyle(h<0?SizeType.Percent:SizeType.Absolute,Math.Abs(h)));
            Controls.Add(grid);count.ForeColor=owner.green;grid.Controls.Add(LabelIn(count),0,0);
            rows.AccessibleName="任务字段、本机建议、主模型建议、本人选择";
            foreach(string name in new[]{"任务字段","本机建议","主模型建议","已确认"})rows.Columns.Add(name,145);
            foreach(var r in draft.Fields)rows.Items.Add(new ListViewItem(new[]{"","","",""}));
            rows.Resize+=(s,e)=>{int w=Math.Max(550,rows.ClientSize.Width-24);int n=w*23/100;
                rows.Columns[0].Width=w-n*3;for(int i=1;i<4;i++)rows.Columns[i].Width=n;};
            rows.SelectedIndexChanged+=(s,e)=>{if(!refreshing&&!Reviewing)SelectRole();};grid.Controls.Add(rows,0,1);
            var pick=Bar();choices.AccessibleName="当前字段可选控件，选定后请点确认此项";
            choices.Margin=new Padding(3,6,3,3);choices.DropDownWidth=580;
            choices.SelectionChangeCommitted+=(s,e)=>{
                if(refreshing||Reviewing||Selected==null)return;
                unconfirmed=choices.SelectedItem!=Selected.Chosen;
                ShowInfo();Buttons();
                Note(unconfirmed?"下拉选择还未确认。请点「确认此项」。换行会放弃这次下拉改选。":"当前选择与已确认的控件相同。");
            };
            pick.Controls.Add(choices);pick.Controls.Add(ActionButton(take,"确认此项",109,Choose,true));
            pick.Controls.Add(ActionButton(undo,"撤销此项",110,Undo));
            pick.Resize+=(s,e)=>choices.Width=Math.Max(220,pick.ClientSize.Width-244);grid.Controls.Add(pick,0,2);
            info.AccessibleName="当前字段和依赖，或待发送的完整候选列表";grid.Controls.Add(info,0,3);
            var queries=Bar();queries.Controls.Add(ActionButton(single,"只看本项",119,()=>Prepare(true)));
            queries.Controls.Add(ActionButton(ask,"查看发送项",134,()=>Prepare(false)));
            queries.Controls.Add(ActionButton(send,"发送给主模型",143,Send));
            queries.Controls.Add(ActionButton(cancel,"返回配对",142,CancelQuery));grid.Controls.Add(queries,0,4);
            status.AccessibleName="协作配对提示";grid.Controls.Add(LabelIn(status),0,5);
            var foot=Bar();foot.Controls.Add(ActionButton(exit,"放弃配对",91,()=>{discard=true;Close();}));
            foot.Controls.Add(ActionButton(park,"暂存返回",91,Park));
            foot.Controls.Add(ActionButton(prefs,"本机偏好",94,Preferences));
            foot.Controls.Add(ActionButton(agree,"核对一致项",111,Agree));
            foot.Controls.Add(ActionButton(accept,"全部核对并预演",154,Finish,true));grid.Controls.Add(foot,0,6);
            timer.Tick+=(s,e)=>Tick();
            Shown+=(s,e)=>{shown=true;timer.Start();RefreshRows(FirstOpen());
                Note("在下拉框逐项选择并确认。也可查看要发给主模型的未定字段。当前没有执行操作。");};
            KeyDown+=(s,e)=>{
                if(e.KeyCode!=Keys.Escape||choices.DroppedDown)return;
                e.SuppressKeyPress=true;
                if(leaving)ContinueReview();else Close();
            };
            FormClosing+=(s,e)=>{
                // A parent stop invalidates rev before it closes this window.
                // Only a live user-initiated close may preserve a draft.
                if(!discard&&Live&&(e.CloseReason==CloseReason.UserClosing||e.CloseReason==CloseReason.None)&&DialogResult!=DialogResult.OK&&
                   DialogResult!=DialogResult.Retry&&plan.Fields.Any(r=>r.Chosen!=null||r.Asked)){
                    e.Cancel=true;DialogResult=DialogResult.None;Cut();leaving=true;
                    ShowInfo();Buttons();Publish();
                    Note("已暂停。暂存只保留已确认配对和完整建议，不含下拉框未确认的改选。也可放弃或继续配对。");
                    accept.Focus();return;
                }
                shown=false;timer.Stop();Cut();
            };
            FormClosed+=(s,e)=>timer.Dispose();
        }
        void Note(string text){status.Text=text;status.AccessibleName="协作配对："+text;}
        void Tick(){
            if(!Live){Close();return;}
            if(token==null)return;
            long left=until-desk.clock.ElapsedMilliseconds;
            if(left<=0){CancelQuery();Note("本批请求已超时。已选字段和先前完整建议仍保留，可手工配对或重新查看发送项。");return;}
            cancel.Text="暂停请求 · "+((left+999)/1000)+" 秒";
        }
        int FirstOpen(){int i=Array.FindIndex(plan.Fields,f=>f.Chosen==null);return i<0?0:i;}
        static string Present(FlowField f){return f==null?"—":f.Caption;}
        void RefreshRows(int focus){
            refreshing=true;rows.BeginUpdate();
            try{
                int chosen=plan.Resolved;
                count.Text="已选 "+chosen+" / "+plan.Fields.Length+" 个字段    ·    分歧 "+plan.Disputes+" 项    ·    "+plan.Draft.Steps.Length+" 步，未执行";
                for(int i=0;i<plan.Fields.Length;i++){
                    var r=plan.Fields[i];var item=rows.Items[i];
                    item.Text=(i+1)+". "+r.Name+"（"+r.Slot+" · "+ControlState.Label(r.Op)+"）";
                    item.SubItems[1].Text=(r.Local!=null&&r.Memory==r.Local?"偏好 · ":"")+Present(r.Local);
                    item.SubItems[2].Text=r.Remote==null?(r.Asked?"未确定":"未询问"):Present(r.Remote);
                    item.SubItems[3].Text=r.Divided?"建议不一致":r.Chosen==null?"待选择":Present(r.Chosen);
                    item.ForeColor=r.Divided?Color.FromArgb(152,73,26):r.Chosen==null?desk.ink:desk.green;
                    item.ToolTipText=String.Join(Environment.NewLine,item.SubItems.Cast<ListViewItem.ListViewSubItem>().Select(v=>v.Text));
                    item.Selected=i==focus;
                }
            }finally{rows.EndUpdate();refreshing=false;}
            rows.Items[focus].EnsureVisible();SelectRole();Publish();
        }
        void Publish(){
            if(Live)desk.emit(new{kind="flow-role-progress",counts=new{total=plan.Fields.Length,resolved=plan.Resolved,disputed=plan.Disputes,waiting=token!=null}});
        }
        void Buttons(){
            bool idle=Live&&!Reviewing&&!checking&&!leaving;
            var role=Selected;rows.Enabled=choices.Enabled=idle;
            prefs.Enabled=idle&&!unconfirmed;agree.Enabled=idle&&!unconfirmed&&Agreements().Length>0;
            take.Enabled=idle&&role!=null&&choices.SelectedItem!=null&&choices.SelectedItem!=role.Chosen;
            undo.Enabled=idle&&role!=null&&role.Chosen!=null;
            ask.Enabled=idle&&desk.linked&&plan.Fields.Any(x=>x.Chosen==null&&!x.Asked);
            single.Enabled=idle&&desk.linked&&role!=null&&role.Chosen==null;
            send.Enabled=Live&&Reviewing&&!checking&&token==null;
            send.Text=Reviewing?"发送这 "+batch.Length+" 项":"发送给主模型";
            cancel.Enabled=Live&&Reviewing&&!checking;
            if(token==null)cancel.Text="返回配对";
            park.Enabled=idle&&!unconfirmed;accept.Enabled=idle&&!unconfirmed&&plan.Resolved==plan.Fields.Length;
            if(unconfirmed)ask.Enabled=single.Enabled=false;
            accept.Text=leaving?"继续配对":"全部核对并预演";
            if(leaving){park.Enabled=Live;accept.Enabled=Live;}
        }
        void SelectRole(){
            var role=Selected;refreshing=true;
            if(unconfirmed)Note("上次下拉改选未确认，仍使用先前确认的配对。");
            unconfirmed=false;choices.Items.Clear();
            if(role!=null){
                choices.Items.AddRange(role.Order);
                var initial=role.Chosen??(role.Divided||role.Pool.GroupBy(f=>f.Item.Label).Any(g=>g.Count()>1&&g.Contains(role.Local))?null:role.Local??role.Remote);
                if(initial!=null)choices.SelectedItem=initial;
            }
            refreshing=false;ShowInfo();Buttons();
        }
        void ShowInfo(){
            var r=Selected;
            if(r==null){info.Clear();return;}
            var mapping=plan.Fields.ToDictionary(f=>f.Id,f=>f.Chosen);
            var lines=new List<string>{r.Title+" · "+plan.Usage(r),
                "本机："+Present(r.Local)+"    主模型："+(r.Asked?r.Remote==null?"未确定":Present(r.Remote):"未询问"),
                "下拉选择："+Present(choices.SelectedItem as FlowField)+"    已确认："+Present(r.Chosen)};
            if(r.Memory!=null)lines.Add("本机记忆（仅供排序）："+Present(r.Memory));
            if(r.Asked)lines.Add("不使用历史偏好独立复算："+Present(r.Independent)+(r.Independent!=null&&r.Independent==r.Local&&r.Local==r.Remote?" · 三方一致":" · 请逐项核对"));
            if(r.Divided)lines.Add("建议不同。请选择当前窗口中的正确控件，再点「确认此项」。");
            lines.Add("本机任务 · 不随字段请求发送。字段会在以下步骤中一起替换：");
            foreach(var pair in plan.Draft.Steps.Select((s,i)=>new{step=s,number=i+1})){
                var s=pair.step;if(r.Id!=s.Destination&&r.Id!=s.Source)continue;
                var dst=mapping[s.Destination];var src=s.Source==null?null:mapping[s.Source];
                string suffix=s.Source==null?s.Literal:"从 "+s.Source+(src==null?"（待选）":" → "+src.Key)+" 转填";
                lines.Add(pair.number+". "+s.Destination+(dst==null?"（待选）":" → "+dst.Key)+" ← "+suffix);
            }
            info.Text=String.Join(Environment.NewLine,lines);
        }
        void Choose(){
            var role=Selected;var dest=choices.SelectedItem as FlowField;
            if(!Live||!take.Enabled||role==null||dest==null||!role.Order.Contains(dest))return;
            if(plan.Fields.Any(r=>r!=role&&r.Chosen==dest)){Note("此控件已分配。请先撤销原配对。");return;}
            role.Chosen=dest;unconfirmed=false;RoleRanker.Rank(plan.Fields);
            RefreshRows(plan.Resolved==plan.Fields.Length?Array.IndexOf(plan.Fields,role):FirstOpen());
            Note(plan.Resolved==plan.Fields.Length?"已确认全部字段。点「全部核对并预演」生成新草稿，请核对固定值及转填来源。":
                "已选择 "+role.Slot+" 的「"+role.Name+"」。已按本次选择重排未定候选，仍需逐项确认。");
        }
        void Undo(){
            var role=Selected;if(!Live||!undo.Enabled||role==null)return;
            role.Chosen=null;unconfirmed=false;RoleRanker.Rank(plan.Fields);RefreshRows(Array.IndexOf(plan.Fields,role));
            Note("已撤销此项。该次选择不再参与本机排序，其他已确认项保留。");
        }
        void ContinueReview(){
            leaving=false;ShowInfo();Buttons();
            Note(unconfirmed?"先点「确认此项」保留下拉改选。":"已回到配对。需要主模型时请重新核对发送项。");
        }
        void Park(){if(Live&&park.Enabled)DialogResult=DialogResult.Retry;}
        void Finish(){
            if(!Live||!accept.Enabled)return;
            if(leaving){ContinueReview();return;}
            try{plan.Render();DialogResult=DialogResult.OK;}catch(Exception e){Note(Reason(e));}
        }
        static bool Shareable(string value){
            return !String.IsNullOrWhiteSpace(value)&&value.Length<=110&&
                !value.Any(c=>Char.IsControl(c)||c==0x2028||c==0x2029||c>=0x202a&&c<=0x202e||c>=0x2066&&c<=0x2069);
        }
        void Prepare(bool onlySelected){
            if(!Live||!(onlySelected?single.Enabled:ask.Enabled))return;
            batch=onlySelected?new[]{Selected}:plan.Fields.Where(r=>r.Chosen==null&&!r.Asked)
                .OrderByDescending(r=>r==Selected).ThenBy(r=>r.Local!=null).Take(4).ToArray();
            offered=batch.Select(r=>r.Order.Take(5).ToArray()).ToArray();
            var lines=new List<string>{"发给当前主模型的全部字段数据，候选编号从 1 开始："};
            for(int i=0;i<batch.Length;i++){
                var r=batch[i];
                if(!Shareable(r.Name)||offered[i].Length==0||offered[i].Any(f=>!Shareable(f.Item.Label))){
                    ClearBatch();Note("这批含不可发送的名称或缺少可用候选。请先手动配对后再试。");return;
                }
                lines.Add("R"+(i+1)+" · "+r.Slot+" · "+r.Op+" · "+r.Name);
                lines.AddRange(offered[i].Select((f,n)=>"    "+(n+1)+". 「"+f.Item.Label+"」"));
            }
            info.Text=String.Join(Environment.NewLine,lines);Buttons();info.Focus();
            Note("核对上方名称后再发送。只发本批字段名、窗口字母、类型和候选标签。标签也可能包含隐私信息。");
        }
        void ClearBatch(){StopCheck();batch=null;offered=null;token=null;}
        void Cut(){
            if(token!=null)desk.emit(new{kind="flow-role-cancel",token});
            ClearBatch();
        }
        void CancelQuery(){
            if(!Live||!Reviewing)return;
            bool pending=token!=null;Cut();ShowInfo();Buttons();Publish();
            Note(pending?"已暂停本批，迟到建议不采用。可手工配对、暂存返回，或重新查看未定项。":"未发送。仍可手工选择。");
        }
        async void Send(){
            if(!Live||!send.Enabled||!Reviewing)return;
            checking=true;Buttons();Note("正在核对窗口与候选，尚未发送。");
            try{
                await desk.CheckRoles(plan,rev,()=>shown);
                if(!Live||!Reviewing)return;
                var payload=batch.Select((r,i)=>new{slot=r.Slot,type=r.Op,field=r.Name,options=offered[i].Select(f=>f.Item.Label).ToArray()}).ToArray();
                token=Guid.NewGuid().ToString("N");until=desk.clock.ElapsedMilliseconds+20000;
                StartCheck();
                desk.emit(new{kind="flow-role-query",token,rows=payload});
                Note("本机正独立复算，同时等待主模型返回编号。可暂停请求，已确认配对不会被改动。");Publish();Tick();
            }catch{
                if(Live&&!leaving){Cut();Note("窗口或任务已改变，未采用建议。请放弃配对并重读控件。");}
            }finally{checking=false;if(Live)Buttons();}
        }
        internal async void Reply(string kind,Dictionary<string,object> packet){
            object value;
            if(!Live||token==null||!packet.TryGetValue("token",out value)||!Object.Equals(value,token))return;
            if(desk.clock.ElapsedMilliseconds>=until){Tick();return;}
            var only=batch.Length==1?batch[0]:null;string result;
            try{
                if(kind=="flow-role-failed"){
                    packet.TryGetValue("issue",out value);
                    string failure=value as string;
                    result=failure=="scope"?"工作区已变或不可用。请关闭并在原会话重开面板。":
                        failure=="model"?"主模型不可用或已切换。可继续手工选择。":
                        failure=="timeout"?"本批已超时。可重新查看未定项。":"回复不完整或编号不符，已整批舍弃。可手工选择或重新请求。";
                }else{
                    string answer=packet.TryGetValue("choices",out value)?value as string:null;
                    if(answer==null||!Regex.IsMatch(answer,@"\A[0-5](?:,[0-5]){0,3}\z"))throw new ArgumentException();
                    int[] picks=answer.Split(',').Select(x=>x[0]-'0').ToArray();
                    if(picks.Length!=batch.Length)throw new ArgumentException();
                    var resolved=new FlowField[batch.Length];
                    for(int i=0;i<batch.Length;i++){
                        var role=batch[i];int n=picks[i];
                        if(role.Chosen!=null||n>offered[i].Length)throw new ArgumentException();
                        if(n==0)continue;
                        var option=offered[i][n-1];
                        if(!role.Order.Contains(option))throw new ArgumentException();
                        if(role.Pool.Count(x=>x.Item.Label==option.Item.Label)==1)resolved[i]=option;
                    }
                    var active=token;var verify=localReview;if(verify==null)return;
                    FlowField[] fresh;
                    try{
                        fresh=await verify;
                        if(!Live||active!=token||localReview!=verify)return;
                        await desk.CheckRoles(plan,rev,()=>shown);
                    }catch{
                        if(Live&&token==active&&localReview==verify){Cut();Note("复算未完成或窗口已改变，未采用本批建议。");Buttons();Publish();}
                        return;
                    }
                    if(!Live||token!=active||localReview!=verify)return;
                    if(desk.clock.ElapsedMilliseconds>=until){Tick();return;}
                    for(int i=0;i<batch.Length;i++)batch[i].Independent=fresh[i];
                    // Commit the complete response once. A single malformed row invalidates the batch.
                    plan.Consulted=true;
                    for(int i=0;i<batch.Length;i++){batch[i].Remote=resolved[i];batch[i].Asked=true;}
                    foreach(var r in plan.Fields.Where(x=>x.Chosen==null&&x.Remote!=null).GroupBy(x=>x.Remote).Where(g=>g.Count()>1).SelectMany(g=>g).ToArray()){r.Remote=null;r.Asked=false;}
                    int unclear=batch.Count(x=>x.Remote==null);
                    result=only==null?"建议不同 "+plan.Disputes+" 项，本批未确定 "+unclear+" 项。可点「核对一致项」，其余请逐项选择。":
                        only.Remote==null?"主模型未确定唯一控件，请手选。":
                        only.Divided?"主模型建议 "+only.Remote.Key+"，与本机不同。请核对后选择。":
                        "主模型建议 "+only.Remote.Key+"。核对后点「确认此项」。";
                }
            }catch{result="本批建议无法核对，已舍弃。先前选择仍保留。";}
            int focus=only!=null?Array.IndexOf(plan.Fields,only):Array.FindIndex(plan.Fields,x=>x.Divided);
            if(only!=null)result=only.Slot+" 的「"+only.Name+"」："+result;
            if(Agreements().Length>0)result+=" 可合并核对 "+Agreements().Length+" 项。";
            ClearBatch();
            RefreshRows(focus<0?FirstOpen():focus);Note(result);
            if(only!=null){rows.Items[focus].Focused=true;rows.Focus();}
        }
    }
}
