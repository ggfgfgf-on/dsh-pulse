using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Drawing;
using System.Threading.Tasks;
using System.Windows.Forms;

static partial class FlowStore {
    // Persist only salted identities. A new snapshot must independently identify
    // the same projected document, source row and native destination.
    internal sealed class WebPin {
        public string Seed,Source,Destination,Element;
        public WebPin(){}
        internal static WebPin From(FlowField dest,string fingerprint,string anchor){
            var ticket=new Ticket{Run=Guid.NewGuid().ToString("N")};
            return new WebPin{Seed=ticket.Run,Source=ticket.Mark(fingerprint),Element=ticket.Mark("element/"+anchor),Destination=ticket.Mark(dest.Window.Slot+"/"+dest.Window.Identity(dest.Item))};
        }
        internal bool Target(FlowField f){return !String.IsNullOrEmpty(Seed)&&Destination==new Ticket{Run=Seed}.Mark(f.Window.Slot+"/"+f.Window.Identity(f.Item));}
        internal bool Accepts(string fingerprint,string anchor){
            if(String.IsNullOrEmpty(Seed))return false;
            var ticket=new Ticket{Run=Seed};
            // Legacy pins predate explicit column-header association.
            return Source==ticket.Mark(fingerprint)&&(Element==null||Element==ticket.Mark("element/"+anchor));
        }
    }
    internal static bool WebMove(Ticket t){return t!=null&&(t.Operation=="web-open"||t.Operation=="web-next"||t.Operation=="web-prev");}
    internal static Ticket BeforeWebMove(string op,string reference,string page,string priorRun,string expected,int offset,Func<bool> live,bool requirePrior=false){
        using(Lock()){
            var prev=Previous();
            if(WaitingBusiness(prev)||prev!=null&&(prev.Unresolved||FlowStore.HasRemainder(prev)))
                throw new InvalidOperationException("上次操作或断点还未处理，不能切换网页。");
            if(requirePrior&&(!WebMove(prev)||prev.Run!=priorRun||prev.State!="matched"||prev.Value!=prev.Mark(page)))
                throw new InvalidOperationException("导航前缀已变化。请核对任务记录，放弃本段后再示范。");
            if(!live())throw new OperationCanceledException();
            ArchiveFile(prev);KeepReceipt(prev);
            var r=new Ticket{Run=Guid.NewGuid().ToString("N"),Operation="web-"+op,Window="受控网页",Position=1,Count=1,
                Ordinal=1,Revision=1,When=DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"),State="pending"};
            if(!WebMove(r))throw new InvalidDataException();
            r.Origin=r.Run;r.Target=r.Mark(page+"/"+op+"/"+reference);
            if(String.IsNullOrEmpty(expected)||expected.Length!=64)throw new InvalidOperationException("缺少导航目标标记。");
            r.WebTarget=r.Mark(expected);r.WebOffset=offset;
            if(priorRun!=null&&WebMove(prev)&&priorRun==prev.Run&&prev.State=="matched"&&prev.Value==prev.Mark(page)){
                r.Origin=prev.Origin;r.Ordinal=checked(prev.Ordinal+1);JoinTrail(r,prev);
            }
            if(!live())throw new OperationCanceledException();
            Put(Last,r,true);return r;
        }
    }
    internal static void AfterWebMove(Ticket move,string arrived){
        using(Lock()){
            if(move.Gather!=null){
                if(arrived==null)move.Gather.Phase="depart";else move.Gather.Land(arrived);
            }
            move.Value=arrived==null?null:move.Mark(arrived);
            Finish(move,arrived==null?"unsent":"matched");
        }
    }
    internal static void AttachWebMove(FlowPlan p){
        if(p.ParentRun!=null||p.Input==null||p.Input.Navigation==null)return;
        using(Lock()){
            var last=Previous();
            if(WebMove(last)&&last.Run==p.Input.Navigation&&last.State=="matched"&&last.Value==last.Mark(p.Input.Page)){
                p.ParentRun=last.Origin;p.StartAt=last.Ordinal;p.NavigationRef=Ref(last);
            }else{
                throw new InvalidOperationException("此网页快照的导航票已变化。请在预演窗口重新读取当前页。");
            }
        }
    }
    internal static string DescribeMove(Ticket r){
        string action=r.Operation=="web-open"?"打开同站链接":r.Operation=="web-next"?"向下翻动网页":"向上翻动网页";
        string result=r.State=="matched"?"已双读到目标位置，仅核对页面变化。":r.State=="unsent"?"未派发。":
            r.State=="reviewed"?"已结束人工核对，没有推定导航成功。":"导航可能已发出。请核对受控页位置，不自动重试。";
        if(r.Gather!=null)result+=" "+r.Gather.Caption+"，未派发 "+TailCount(r)+" 步。";
        return action+" · "+result+Environment.NewLine+"原任务 "+r.Origin+" · 第 "+r.Ordinal+" 步 · 操作 "+r.Run+" · "+r.When+"。业务结果未确认。";
    }
}

sealed partial class FlowPlan {
    internal sealed class WebInput {
        internal string Row,Text,Mark,Page,Position,Token,Navigation,Segment;
        internal string Anchor;internal FlowStore.WebLesson Lesson;
        internal Func<bool> Fresh;internal FlowStore.WebPin Pin;internal long Until;
    }
    internal string NavigationRef;
    internal readonly WebInput[] Inputs;
    internal WebInput Input {get{return Index<Inputs.Length?Inputs[Index]:null;}}
    internal FlowStore.WebPin[] WebTail(int from){return Inputs.Skip(from).Select(r=>r.Pin).ToArray();}
    internal void VerifyPins(FlowStore.WebPin[] pins){
        if(pins==null||pins.Length==0)return;
        if(pins.Length!=Inputs.Length-Index)throw new InvalidOperationException("原网页余项数量不同，请重新恢复。");
        for(int i=0;i<pins.Length;i++)if(pins[i]==null||!pins[i].Target(Steps[Index+i].Dest)||!pins[i].Accepts(Inputs[Index+i].Mark,Inputs[Index+i].Anchor))
            throw new InvalidOperationException("未派发的网页行、目标或页面已改变，不能按原任务继续。");
    }
    internal void ForgetInputs(){foreach(var input in Inputs){input.Token=null;input.Text=null;}}
}

sealed partial class FlowDesk {
    readonly Button browseWeb=new Button();
    sealed class WebNotSent:InvalidOperationException {
        internal WebNotSent():base("原网页或编号已变化，未派发导航。请重新读取。"){ }
        internal WebNotSent(bool top):base(top?"已到顶部，未翻动。":"已到底部，未翻动。"){ }
    }
    sealed class WebChoice {
        internal string Row,Kind,Value,Mark,Position,Target,Anchor;internal int Top,Max;internal bool Available,CanMove;
        internal string Caption {get{return Row+" · "+Position+" · 「"+Value+"」";}}
        internal string Role {get{return (Kind=="link"||Kind=="list")&&!CanMove?"不唯一":Kind=="link"?"同站链接":Kind=="list"?"滚动区":Kind=="page"?"整页":Available?"可转填":"只读";}}
        internal WebChoice(Dictionary<string,object> item){
            Row=LinkText(item,"row",14);Kind=LinkText(item,"kind",8);Value=LinkText(item,"value",84);
            Mark=LinkText(item,"mark",64);Position=LinkText(item,"label",110);Available=Kind=="row"&&true.Equals(item["available"]);
            CanMove=true.Equals(item["canMove"]);
            Anchor=item["lesson"]==null?null:LinkText(item,"lesson",64);
            Target=item["target"] as string;Top=Convert.ToInt32(item["top"]);Max=Convert.ToInt32(item["max"]);
        }
        internal WebChoice(Dictionary<string,object> response,bool page){
            Row=LinkText(response,"group",8)+"-page";CanMove=page;Kind="page";Position="当前整页";Value="按当前视口翻动";
            Target=LinkText(response,"lane",64);Top=Convert.ToInt32(response["offset"]);Max=Convert.ToInt32(response["max"]);
            Anchor=LinkText(response,"lessonPage",64);
        }
    }
    static WebChoice[] WebEntries(Dictionary<string,object> reply){
        var list=((System.Collections.IEnumerable)reply["items"]).Cast<Dictionary<string,object>>().Select(x=>new WebChoice(x)).ToArray();
        if(list.Length>72||list.Select(x=>x.Row).Distinct().Count()!=list.Length)throw new InvalidOperationException(LostRow);
        return list;
    }
    sealed class StatusNote:Label {
        protected override void OnTextChanged(EventArgs e){
            base.OnTextChanged(e);AccessibleName="网页操作提示："+Text;
            if(IsHandleCreated)AccessibilityNotifyClients(AccessibleEvents.NameChange,-1);
        }
    }
    sealed partial class WebChooser:Form {
        readonly FlowDesk owner;readonly int rev;readonly FlowStep[] steps;readonly FlowStore.WebPin[] required;
        readonly Button refresh=new Button(),back=new Button(),assign=new Button(),use=new Button();
        readonly Button prev=new Button(),next=new Button(),open=new Button(),undo=new Button();
        readonly Button inOrder=new Button(),forget=new Button();string[] saved;
        readonly Label site=new Label(),hint=new StatusNote();
        readonly TextBox info=new TextBox{ReadOnly=true,Multiline=true,ScrollBars=ScrollBars.Vertical,WordWrap=true,AccessibleName="网页所选内容和目标详情",Dock=DockStyle.Fill};
        readonly ListView candidates=new ListView(),destinations=new ListView();
        readonly System.Windows.Forms.Timer expiry=new System.Windows.Forms.Timer{Interval=250};
        readonly bool browse;bool querying,closing,shown,clipped;long until;
        string command;WebChoice moving;
        internal string Page,Navigation,Segment;internal WebChoice[] Picks;
        readonly PageDeparture departure;readonly FlowStore.WebStage boundStage;readonly bool segment;
        internal WebChooser(FlowDesk parent,int revision,FlowStep[] imports,FlowStore.WebPin[] pins,PageDeparture nextPage=null,FlowStore.WebStage stage=null,bool grouped=false){
            departure=nextPage;boundStage=stage;segment=grouped||nextPage!=null;
            owner=parent;rev=revision;steps=imports;required=pins;Picks=new WebChoice[steps.Length];browse=steps.Length==0;
            Text=browse?"网页来源 · 同站导航":"网页来源 · 核对 "+steps.Length+" 个目标";
            if(departure!=null)Text="继续换网页 · "+departure.Prior.Gather.Caption;
            else if(segment)Text="分段取网页行 · 仅本页 "+steps.Length+" 个目标";
            Font=parent.Font;ForeColor=parent.ink;BackColor=parent.BackColor;StartPosition=FormStartPosition.CenterParent;
            MinimizeBox=false;MaximizeBox=true;KeyPreview=true;AutoScaleMode=AutoScaleMode.None;
            var area=Screen.FromControl(parent).WorkingArea;MinimumSize=new Size(664,Locked?482:535);
            ClientSize=new Size(Math.Min(874,area.Width-48),Math.Min(648,area.Height-65));
            var grid=new TableLayoutPanel{Dock=DockStyle.Fill,Padding=new Padding(12,8,12,9),ColumnCount=1,RowCount=8};
            grid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
            foreach(int size in new[]{44,41,0,51,browse?43:-1,Locked||segment?1:42,57,45})
                grid.RowStyles.Add(size>0?new RowStyle(SizeType.Absolute,size):new RowStyle(SizeType.Percent,size==0?55:45));
            Controls.Add(grid);
            var title=Message(browse?"可直接浏览，或先选「示范路线」记录经确认的操作。每步单独确认，页面文字不可信。":Locked?"正在恢复原任务。仅复核原配对，不能换行或改绑。下方选择目标可查看完整来源。":"用当前受控页的完整文字对应目标。先选下方输入框，再选上方可转填行并绑定。此处不写入。",new Label());
            if(departure!=null)title.Text="只允许从刚完成的网页确认一次同站导航或翻动。原窗口换件、前段值或页面变化时停止。";
            else if(segment&&!Locked)title.Text="仅配对当前网页段。请核对原生目标和网页内容；后续网页需要另外导航和确认。";
            grid.Controls.Add(title,0,0);
            var readBar=new TableLayoutPanel{Dock=DockStyle.Fill,ColumnCount=2,RowCount=1,Margin=Padding.Empty};
            readBar.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,157));readBar.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
            readBar.Controls.Add(MakeButton(refresh,"读取当前页",146,()=>LoadRows(false)),0,0);
            readBar.Controls.Add(Message("尚未读取网页",site),1,0);grid.Controls.Add(readBar,0,1);
            SetupList(candidates,"可见网页内容及位置",new[]{"行号","类型","位置","页面文字"},new[]{130,90,205,344});
            candidates.SelectedIndexChanged+=(s,e)=>{ResetMove();ShowEntry();};
            candidates.DoubleClick+=(s,e)=>{if(!browse&&assign.Enabled)Assign();};
            grid.Controls.Add(candidates,0,2);grid.Controls.Add(info,0,3);
            if(browse){
                var nav=Bar();nav.Controls.Add(MakeButton(open,"打开同站链接",143,()=>Arm("open")));
                nav.Controls.Add(MakeButton(prev,"向上翻动",120,()=>Arm("prev")));nav.Controls.Add(MakeButton(next,"向下翻动",120,()=>Arm("next")));
                nav.Controls.Add(MakeButton(undo,"取消选择",108,()=>{ResetMove();ShowEntry();}));grid.Controls.Add(nav,0,4);
            }else{
                SetupList(destinations,"原生目标和已选网页行",new[]{"步骤","目标输入框","已配对来源"},new[]{65,242,448});
                foreach(var step in steps)destinations.Items.Add(new ListViewItem(new[]{(destinations.Items.Count+1).ToString(),step.Dest.Caption,"待选择"}){ToolTipText=step.Dest.Caption});
                destinations.SelectedIndexChanged+=(s,e)=>{ShowPair();UpdateChoices();};grid.Controls.Add(destinations,0,4);
                destinations.Items[0].Selected=true;
            }
            if(!segment)SetupLesson(grid);
            grid.Controls.Add(Message("",hint),0,6);var bottom=Bar();
            bottom.Controls.Add(MakeButton(back,browse?"关闭":"返回",77,Close));CancelButton=back;
            if(!browse&&!Locked){
                bottom.Controls.Add(MakeButton(assign,"绑定到目标",114,Assign));
                bottom.Controls.Add(MakeButton(inOrder,"从此行按序配对",150,InOrder));
                bottom.Controls.Add(MakeButton(forget,"清配对",85,ForgetOrder));
            }
            bottom.Controls.Add(MakeButton(use,browse?"请先选操作":"核对并预演",151,Proceed));
            use.BackColor=owner.green;use.ForeColor=Color.White;grid.Controls.Add(bottom,0,7);
            expiry.Tick+=(s,e)=>Tick();Shown+=(s,e)=>{shown=true;expiry.Start();LoadRows(departure==null);};
            FormClosing+=(s,e)=>{if(querying){e.Cancel=true;closing=true;owner.CancelExchange();}else expiry.Stop();};
            FormClosed+=(s,e)=>{shown=false;expiry.Dispose();};
            KeyDown+=(s,e)=>{if(e.KeyCode==Keys.Escape){e.SuppressKeyPress=true;Close();}};
            UpdateChoices();
        }
        static Label Message(string text,Label label){
            label.UseMnemonic=false;label.Text=text;label.AutoEllipsis=true;label.Dock=DockStyle.Fill;label.TextAlign=ContentAlignment.MiddleLeft;return label;
        }
        static FlowLayoutPanel Bar(){return new FlowLayoutPanel{Dock=DockStyle.Fill,WrapContents=false,Margin=Padding.Empty};}
        Button MakeButton(Button button,string text,int width,Action click){
            button.Text=text;button.Width=width;button.Height=34;button.FlatStyle=FlatStyle.Flat;button.FlatAppearance.BorderSize=0;
            button.BackColor=Color.FromArgb(223,233,240);button.Click+=(s,e)=>click();return button;
        }
        void SetupList(ListView list,string label,string[] names,int[] widths){
            list.Dock=DockStyle.Fill;list.AccessibleName=label;list.View=View.Details;list.FullRowSelect=true;list.HideSelection=false;
            list.ShowItemToolTips=true;list.MultiSelect=false;list.HeaderStyle=ColumnHeaderStyle.Nonclickable;
            for(int i=0;i<names.Length;i++)list.Columns.Add(names[i],widths[i]);
            list.Resize+=(s,e)=>FitList(list,widths);
            FitList(list,widths);
        }
        WebChoice Selected {get{return candidates.SelectedItems.Count==1?candidates.SelectedItems[0].Tag as WebChoice:null;}}
        bool Live {get{return shown&&!closing&&!IsDisposed&&owner.Current(rev);}}
        bool Fresh {get{return Live&&!querying&&Page!=null&&owner.clock.ElapsedMilliseconds<until;}}
        bool Locked {get{return required!=null&&required.Length>0;}}
        void ResetMove(){command=null;moving=null;}
        void ClearRows(){
            layout=scope=Page=Navigation=Segment=null;until=0;ResetMove();candidates.Items.Clear();info.Text="";site.Text="尚无可用页面";
            for(int i=0;i<steps.Length;i++){Picks[i]=null;destinations.Items[i].SubItems[2].Text="待选择";destinations.Items[i].ToolTipText=steps[i].Dest.Caption;}
        }
        void Tick(){
            if(!Live){if(!closing)Close();return;}
            if(!segment&&!Locked&&!browse&&!querying)CheckRouteAge();
            if(querying||Page==null)return;
            if(!Fresh){RememberMarks();ClearRows();hint.Text="本次快照已过期，请重新读取当前页。";UpdateChoices();return;}
            site.Text=siteName+"  ·  "+Math.Max(1,(until-owner.clock.ElapsedMilliseconds+999)/1000)+" 秒内确认";
            if(!segment&&!Locked)UpdateLesson();
        }
        string siteName="";
        void ShowEntry(){
            var selected=Selected;info.Text=selected==null?"":selected.Role+" · "+selected.Caption;
            if(browse&&Page!=null&&!querying)hint.Text=clipped?"页面未完整列出，请缩小范围后重读。":"只接受同站链接及可滚动区域。导航前须再次确认，导航后不复用旧编号。";
            if(browse&&selected!=null&&!clipped&&(selected.Kind=="page"||selected.Kind=="list")){
                hint.Text=!selected.CanMove?"目标标记不唯一，无法翻动。":selected.Max<=0?"当前区域没有可滚动内容。":
                    selected.Top<=0?"已到顶部，只可向下翻动。":selected.Top>=selected.Max?"已到底部，只可向上翻动。":"请选上翻或下翻，核对位置后再确认。";
            }
            if(browse&&session!=null&&!clipped&&Page!=null&&!querying){
                if(guiding)hint.Text=GuideText(selected);
                else if(selected!=null&&selected.Kind=="row")hint.Text=route.Count>0?"网页行请在预演中配对。已到目标页可点「带回路线」。":"文字行只能配对。请选择链接、滚动区或整页示范导航。";
                else if(selected!=null&&!selected.CanMove)hint.Text="目标不唯一。请另选链接、滚动区或整页。";
                else if(selected!=null&&selected.Anchor==null)hint.Text="此目标缺少示范标记。可放弃路线后单次操作。";
                else hint.Text="示范中。选择操作，核对后逐次确认。结束请点「带回路线」。";
            }
            if(departure!=null&&Page!=null&&!departure.Prior.Gather.Matches(Segment))
                hint.Text="与上一段的页面或位置不同，不能导航。请回到原位置并重新读取，勿重复填写。";
            UpdateChoices();
        }
        void ShowPair(){
            if(browse||destinations.SelectedIndices.Count==0)return;
            int i=destinations.SelectedIndices[0];
            info.Text=steps[i].Dest.Caption+Environment.NewLine+(Picks[i]==null?"未配对，选择上方来源后点击绑定。":"← "+Picks[i].Caption);
        }
        void DescribeChange(){
            if(browse||Locked)return;
            var item=Selected;int index=destinations.SelectedIndices.Count==1?destinations.SelectedIndices[0]:-1;
            int other=item==null?-1:Array.IndexOf(Picks,item);
            assign.Text=other>=0&&other!=index&&index>=0?(Picks[index]==null?"移动来源":"交换来源"):"绑定到目标";
        }
        static void FitList(ListView list,int[] widths){
            int available=Math.Max(280,list.ClientSize.Width-22);bool small=available<720;
            int[] sizes=small?(widths.Length==4?new[]{112,72,150}:new[]{54,177}):widths;
            int left=available;
            for(int i=0;i<widths.Length-1;i++){list.Columns[i].Width=sizes[i];left-=sizes[i];}
            list.Columns[widths.Length-1].Width=Math.Max(125,left);
        }
        void UpdateChoices(){
            DescribeChange();
            var r=Selected;bool ready=Fresh&&!clipped&&!TooFew;refresh.Enabled=!querying&&Live;
            candidates.Enabled=destinations.Enabled=!querying;
            bool canMove=ready&&CanTrace;
            open.Enabled=canMove&&r!=null&&r.CanMove&&r.Kind=="link"&&Fits(r,"open");
            bool scrollable=canMove&&r!=null&&r.CanMove&&(r.Kind=="list"||r.Kind=="page");
            prev.Enabled=scrollable&&r.Top>0&&Fits(r,"prev");next.Enabled=scrollable&&r.Top<r.Max&&Fits(r,"next");
            undo.Enabled=command!=null&&!querying;
            assign.Enabled=ready&&!browse&&!Locked&&r!=null&&r.Available&&destinations.SelectedItems.Count==1;
            inOrder.Enabled=ready&&!Locked&&!browse&&Picks.Length>1&&r!=null&&r.Available&&!Picks.Any(x=>x!=null);
            forget.Enabled=ready&&!Locked&&!browse&&Picks.Any(x=>x!=null);
            if(browse)use.Text=command==null?"请先选操作":command=="open"?"确认打开一次":command=="prev"?"确认上翻一次":"确认下翻一次";
            use.Enabled=browse?canMove&&command!=null&&moving==r:ready&&Picks.All(x=>x!=null);
            if(!segment)UpdateLesson();
            if(Fresh&&!clipped&&TooFew)hint.Text="只有 "+candidates.Items.Count+" 行可转填，需 "+steps.Length+" 行。请返回更换网页或减少取值步骤。";
        }
        void InOrder(){
            if(!Fresh||Locked||browse||clipped||!inOrder.Enabled||Selected==null)return;
            int start=candidates.SelectedIndices[0];
            var pack=candidates.Items.Cast<ListViewItem>().Skip(start).Take(Picks.Length).Select(r=>(WebChoice)r.Tag).ToArray();
            if(pack.Length!=Picks.Length||pack.Any(x=>!x.Available)){hint.Text="从选中行开始的可用行不足。请换起始行，或逐项绑定。";return;}
            for(int i=0;i<pack.Length;i++)SetPick(i,pack[i]);
            ShowPair();
            hint.Text="已按上方列表顺序配对 "+pack.Length+" 项。请逐项检查行列与目标；仍可单独更换。";
            UpdateChoices();
        }
        void ForgetOrder(){
            if(!Fresh||Locked||browse)return;
            for(int i=0;i<steps.Length;i++){Picks[i]=null;destinations.Items[i].SubItems[2].Text="待选择";destinations.Items[i].ToolTipText=steps[i].Dest.Caption;}
            saved=null;destinations.Items[0].Selected=true;ShowPair();hint.Text="已清除配对，仍可使用本次快照。";UpdateChoices();
        }
        void RememberMarks(){if(!browse&&!Locked&&Picks.Any(x=>x!=null))saved=Picks.Select(x=>x==null?null:x.Mark+"/"+x.Anchor).ToArray();}
        void Rebind(WebChoice[] items){
            if(saved==null||Locked||browse)return;
            int bound=0;
            for(int i=0;i<saved.Length;i++){
                if(saved[i]==null)continue;
                var match=items.SingleOrDefault(x=>x.Available&&x.Mark+"/"+x.Anchor==saved[i]);
                if(match!=null){SetPick(i,match);bound++;}
            }
            saved=null;hint.Text=bound>0?"网页未变化，重新匹配了 "+bound+" 项。请核对配对后再预演。":"网页或位置已改变，旧配对失效。请重新选择。";
        }
        void SetPick(int index,WebChoice picked){
            Picks[index]=picked;var row=destinations.Items[index];row.SubItems[2].Text=picked.Caption;
            row.ToolTipText=steps[index].Dest.Caption+Environment.NewLine+picked.Caption;
        }
        void Assign(){
            if(!assign.Enabled||!Fresh||Locked)return;
            int index=destinations.SelectedIndices[0];var selected=Selected;
            if(selected==null||!selected.Available)return;
            var prior=Array.IndexOf(Picks,selected);
            if(prior>=0&&prior!=index){
                var old=Picks[index];
                if(old==null){
                    Picks[prior]=null;destinations.Items[prior].SubItems[2].Text="待选择";
                    destinations.Items[prior].ToolTipText=steps[prior].Dest.Caption;
                }else SetPick(prior,old);
                SetPick(index,selected);
                hint.Text=old==null?"已移动来源。请补齐第 "+(prior+1)+" 项。":"已交换第 "+(index+1)+" 与第 "+(prior+1)+" 项来源。请复核行列和目标。";
                ShowPair();UpdateChoices();return;
            }
            SetPick(index,selected);int first=Array.IndexOf(Picks,null);
            if(first>=0){destinations.Items[first].Selected=true;destinations.Items[first].EnsureVisible();}
            else ShowPair();
            hint.Text=first<0?"配对完成。请检查来源与目标，点「核对并预演」只做双读。":"已配对 "+Picks.Count(x=>x!=null)+" / "+steps.Length+" 项。请为第 "+(first+1)+" 项选择来源。";
            UpdateChoices();
        }
        void Arm(string op){
            if(!Fresh||Selected==null||!Selected.CanMove||!browse||clipped)return;
            if(op=="next"&&!next.Enabled||op=="prev"&&!prev.Enabled||op=="open"&&!open.Enabled)return;
            moving=Selected;command=op;
            hint.Text=(op=="open"?"将打开链接":op=="next"?"将向下翻动":"将向上翻动")+" · "+moving.Caption+"。可能改变当前页；仅核对页面变化。";
            if(HasRoute)hint.Text="确认后清除暂存路线。"+hint.Text;
            UpdateChoices();use.Focus();
        }
        void Proceed(){
            if(!use.Enabled||!Fresh||clipped)return;
            if(browse){if(command!=null&&moving!=null&&moving==Selected)LoadRows(false,command,moving);return;}
            if(Picks.Any(x=>x==null)||Picks.Distinct().Count()!=Picks.Length)return;
            if(!segment&&!PrepareLesson())return;
            DialogResult=DialogResult.OK;
        }
        void Populate(Dictionary<string,object> response,long began){
            var items=WebEntries(response);string group=LinkText(response,"group",8);
            var fingerprint=LinkText(response,"page",64);siteName=LinkText(response,"site",255);
            scope=LinkText(response,"lessonScope",64);
            layout=fingerprint+"/"+String.Join("/",items.Select(row=>row.Anchor));
            long deadline=began+Math.Min(30000,Convert.ToInt32(response["remaining"]));
            if(deadline<=owner.clock.ElapsedMilliseconds||items.Any(x=>!x.Row.StartsWith(group+"-",StringComparison.Ordinal)))throw new InvalidOperationException(LostRow);
            Page=fingerprint;until=deadline;clipped=true.Equals(response["clipped"]);Navigation=response["navigation"] as string;
            Segment=LinkText(response,"segment",64);
            if(boundStage!=null&&!boundStage.Matches(Segment))throw new InvalidOperationException("与原断点落点不同。请回到原页面和位置再读取，不能换源。");
            foreach(var r in browse?items.Concat(new[]{new WebChoice(response,true)}):items.Where(x=>x.Available)){
                candidates.Items.Add(new ListViewItem(new[]{r.Row,r.Role,r.Position,r.Value}){Tag=r,ToolTipText=r.Caption});
            }
            site.Text=siteName;
            if(clipped){hint.Text="页面内容未列全。请缩小范围再读，不能发起下一项。";return;}
            if(departure!=null){
                hint.Text=departure.Prior.Gather.Matches(Segment)?"已匹配前一段页面。选链接、整页或滚动区，再确认一次操作。":"与前一段网页不符。请先回到原位置再重读，不要重新填写。";return;
            }
            if(browse){hint.Text="选择同站链接或滚动区。整页翻动请选最后一行。关闭后在任务清单开头添加「取网页行」。";return;}
            if(Locked){
                if(required.Length!=steps.Length)throw new InvalidOperationException("网页断点和未派发目标数量不符。");
                for(int i=0;i<steps.Length;i++){
                    var match=items.SingleOrDefault(x=>x.Available&&required[i].Accepts(x.Mark,x.Anchor));
                    if(match==null||!required[i].Target(steps[i].Dest))throw new InvalidOperationException("原页面、行或输入框已变化。请恢复原位置再读，不能换来源续做。");
                    SetPick(i,match);
                }
                ShowPair();hint.Text="已按摘要匹配原任务未派发的来源和目标。核对配对后重新预演，不会补写已派发步骤。";return;
            }
            hint.Text=candidates.Items.Count<steps.Length?"完整可转填行少于目标数。请选择另一页面或减少取值步骤。":"请按行号、列号、位置和文字选择来源，同名行不能只凭名称判断。";
            Rebind(items);
            if(destinations.Items.Count>0)destinations.Items[Math.Max(0,Array.IndexOf(Picks,null))].Selected=true;
            ShowPair();
        }
        async void LoadRows(bool cached,string op=null,WebChoice target=null){
            if(!Live||querying)return;
            string previous=Page,prior=Navigation;long freshUntil=until;
            if(op!=null&&(!browse||!Fresh||target==null||!target.CanMove||target!=Selected||op!=command||clipped||owner.HasWords||departure==null&&owner.remainder!=null))return;
            string beforeScope=scope,beforeLayout=layout,beforeSegment=Segment;
            if(op!=null){
                if(!CanTrace||!Fits(target,op))return;
                if(traceMove!=null)prior=traceMove;
                owner.pendingRoute=null;
            }
            bool movingPage=op!=null;FlowStore.Ticket move=null;
            RememberMarks();querying=true;ClearRows();UpdateChoices();
            hint.Text=movingPage?"正在核对选定目标、导航和落点…":cached?"查看本会话当前网页快照…":"正在双读当前受控页面…";
            try{
                long started=owner.clock.ElapsedMilliseconds;
                Dictionary<string,object> reply;
                if(movingPage){
                    if(departure!=null){
                        await owner.CheckDeparture(departure,rev,()=>Live&&owner.clock.ElapsedMilliseconds<freshUntil);
                        move=FlowStore.BeginPageMove(departure.Checkpoint,departure.Steps,departure.Fields,op,beforeSegment,target.Row,target.Target,target.Top,
                            ()=>Live&&owner.WaitingWebPage&&owner.clock.ElapsedMilliseconds<freshUntil);
                    }else move=FlowStore.BeforeWebMove(op,target.Row,previous,prior,target.Target,target.Top,()=>Live&&owner.clock.ElapsedMilliseconds<freshUntil,traceMove!=null);
                    if(departure!=null)departure.Started=true;
                    if(!Live||owner.clock.ElapsedMilliseconds>=freshUntil||departure!=null&&(!owner.WaitingWebPage||owner.HasWords))throw new WebNotSent();
                    owner.State("running","正在核对网页位置，等待两次稳定读回。",0,1,"web-moving");
                    reply=await owner.Exchange(rev,new{action="web-navigate",op,row=target.Row,page=previous,segment=beforeSegment,operation=move.Run},"无法确认导航结果。",false,true);
                    if(LinkText(reply,"from",64)!=previous||LinkText(reply,"fromSegment",64)!=beforeSegment||LinkText(reply,"operation",32)!=move.Run||!Object.Equals(reply["navigation"],move.Run))throw new InvalidOperationException("导航回执不属于本次操作。");
                }else reply=await owner.Exchange(rev,new{action=cached?"web-list":"web-read"},"没有取得完整网页快照，请检查受控页是否打开。",false,!cached);
                if(!Live)return;
                Populate(reply,started);
                if(movingPage){
                    if(departure!=null&&clipped)throw new InvalidOperationException("落点未完整列出，请只读核对当前位置。");
                    FlowStore.AfterWebMove(move,departure==null?Page:Segment);
                    if(departure!=null){
                        owner.ConnectWebMove(move,departure.Checkpoint);
                        owner.State("partial",move.Gather.Caption+" 已核对落点。请点「只读预演」选择本页来源。不会继续导航或自动填写。",0,0,"web-segment");
                        closing=true;return;
                    }
                    owner.State("ready","网页位置已双读。关闭来源窗口后可在清单开头选择网页行。",1,1,"web-landed");
                    hint.Text=clipped?"已确认位置，但页面内容未列全，请缩小范围再读。":"位置已确认，旧编号已失效。关闭后可在预演里配对网页行。未确认业务提交。";
                    StepLanded(op,target,beforeScope,beforeLayout,move);
                }else if(!segment)ReadLesson();
            }catch(WebNotSent e){
                ResetTrace();
                if(move!=null){
                    try{
                        FlowStore.AfterWebMove(move,null);
                        if(departure!=null){
                            owner.ConnectWebMove(move,departure.Checkpoint);
                            if(Live)owner.State("partial",e.Message+" 原任务保留，请重新点「继续换网页」。",0,0,"web-boundary");
                            closing=true;
                        }
                    }catch{closing=true;}
                    if(!closing&&Live)owner.State("stopped",e.Message);
                }
                if(Live)hint.Text=e.Message;
            }catch(Exception e){
                ResetTrace();ClearRows();
                if(move!=null){
                    if(Live)owner.State("uncertain","未能确认导航是否完成，请点「待核对上次」核对原网页，不会再次发起。",0,1,"web-unknown");
                    closing=true;
                }else if(Live)hint.Text=cached&&!segment&&!(e is InvalidOperationException&&e.Message.StartsWith("原页面",StringComparison.Ordinal))?"没有可用快照。请点「读取当前页」读取当前受控页面。":Reason(e);
            }finally{
                querying=false;
                if(!IsDisposed){if(closing||!owner.Current(rev))Close();else{UpdateChoices();Tick();}}
            }
        }
    }
    async Task InspectWebMove(FlowStore.Ticket move,string text,int rev){
        using(var window=new Form{Text="网页导航待核对 · 不会再发",ClientSize=new Size(622,349),Font=Font,StartPosition=FormStartPosition.CenterParent,FormBorderStyle=FormBorderStyle.FixedDialog,MinimizeBox=false,MaximizeBox=false}){
            var tip=new Label{Text="只读复核只看当前状态，不能证明是哪次操作造成。结束人工核对允许新任务，不补发或标为成功。",UseMnemonic=false};tip.SetBounds(14,12,592,54);
            bool staged=move.Gather!=null&&move.Rest!=null;string confirmedPage=null;long validUntil=0;
            if(staged)tip.Text="此导航未决。须先核对当前落点，确认后仅解锁原余项，不推定由本次操作造成。如需终止，请在「恢复断点」放弃余项。";
            var record=new TextBox{Multiline=true,ReadOnly=true,WordWrap=true,ScrollBars=ScrollBars.Vertical,Text=text,AccessibleName="原操作与当前位置核对"};record.SetBounds(14,68,592,209);
            var read=new Button{Text="只读核对当前位置",Enabled=linked&&move.WebTarget!=null,DialogResult=DialogResult.Retry};read.SetBounds(14,292,189,39);
            var back=new Button{Text="返回",DialogResult=DialogResult.Cancel};back.SetBounds(289,292,100,39);
            var finish=new Button{Text="我已人工核对，结束",DialogResult=DialogResult.OK};finish.SetBounds(401,292,205,39);
            if(staged){finish.Text="确认当前位置，留余项";finish.Enabled=false;}
            window.Controls.AddRange(new Control[]{tip,record,back,read,finish});window.CancelButton=back;window.ActiveControl=back;
            while(Current(rev)){
                detail=window;DialogResult action;try{action=window.ShowDialog(this);}finally{detail=null;}
                if(!Current(rev))return;
                if(action==DialogResult.OK){
                    if(move.Gather!=null&&move.Rest!=null){
                        if(confirmedPage==null||clock.ElapsedMilliseconds>=validUntil){
                            confirmedPage=null;finish.Enabled=false;read.Enabled=linked;
                            record.Text="读数缺失或已过期。请重新只读核对当前位置，不要重复导航。";continue;
                        }
                        var before=FlowStore.Ref(move);
                        using(FlowStore.Lock())FlowStore.ReviewLanding(move,confirmedPage);
                        ConnectWebMove(move,before);
                        State("ready","已记录人工核对的当前位置，未认定导航归属。恢复断点后重新预演，不再派发导航。",0,0,"web-segment");return;
                    }
                    using(FlowStore.Lock())FlowStore.Finish(move,"reviewed");
                    State("ready","已结束网页人工核对，结果未推定。没有重复执行。" );return;
                }
                if(action!=DialogResult.Retry)return;
                State("reading","正在双读当前网页，不会跳转或滚动。");
                string finding;
                try{
                    long began=clock.ElapsedMilliseconds;
                    var state=await Exchange(rev,new{action="web-read"},"无法复读当前网页。",false,true);
                    if(!Current(rev))return;
                    using(FlowStore.Lock()){if(FlowStore.Ref(FlowStore.Previous())!=FlowStore.Ref(move))throw new InvalidOperationException("原票据已经改变。");}
                    bool agrees;
                    if(move.Operation=="web-open")agrees=move.WebTarget==move.Mark(LinkText(state,"place",64));
                    else{
                        var candidates=WebEntries(state).Concat(new[]{new WebChoice(state,true)}).Where(x=>x.Target!=null&&move.WebTarget==move.Mark(x.Target)).ToArray();
                        agrees=candidates.Length==1&&!true.Equals(state["clipped"])&&
                            (move.Operation=="web-next"?candidates[0].Top>move.WebOffset:candidates[0].Top<move.WebOffset);
                    }
                    bool incomplete=true.Equals(state["clipped"]);
                    string page=staged?LinkText(state,"segment",64):null;
                    if(staged&&incomplete)finding="页面未完整列出，不能确认落点。等待页面稳定后再只读核对。";
                    else if(staged&&move.Gather.Matches(page))finding="仍是换页前的原位置，不能接续。请检查原网页，不要重复导航。";
                    else if(!agrees)finding="当前地址或滚动位置不符合原目标，不能据此确认。";
                    else{
                        finding="当前地址或滚动方向与原目标相符，无法认定由本次操作造成。";
                        if(staged){
                            confirmedPage=page;validUntil=began+Math.Min(30000,Convert.ToInt32(state["remaining"]));
                            finish.Enabled=clock.ElapsedMilliseconds<validUntil;
                            if(!finish.Enabled){confirmedPage=null;finding="本次读数已过期，请重新只读核对。";}
                        }
                    }
                }catch(Exception e){if(!Current(rev))return;finding=Reason(e);}
                string advice=staged&&!finish.Enabled?" 可再次只读核对；无法核实时返回「恢复断点」放弃余项。不要重复导航。":" 仍需人工核对。";
                State("uncertain",finding+advice,0,1,"web-unknown");record.Text=finding+advice+Environment.NewLine+Environment.NewLine+text;
                read.Enabled=staged&&confirmedPage==null;window.ActiveControl=back;
            }
        }
    }
    void BrowseWeb(){
        if(!CanStart(false)||!linked||HasWords)return;
        RefreshTicket(true);
        if(WaitingWebPage&&!held){AdvanceWeb();return;}
        if(held||hasTail||remainder!=null){notice.Text="请先处理原任务和断点。续做时可在预演中重新读取原页。";return;}
        InvalidatePlan("选择同站链接或滚动区后再确认。草稿保留，返回后须重新预演。");
        int rev=revision;building=true;EnterTransfer();
        try{
            using(var window=new WebChooser(this,rev,new FlowStep[0],null)){
                detail=window;try{window.ShowDialog(this);}finally{detail=null;}
                if(Current(rev)&&pendingRoute!=null&&clock.ElapsedMilliseconds<pendingRoute.Until)
                    State("staged","网页路线已暂存 2 分钟。请把「取网页行」放在清单开头，预演配对后再保存技能。");
            }
        }catch(Exception e){if(Current(rev))State("stopped",Reason(e));}
        finally{building=false;ExitTransfer();if(!ended)RefreshTicket(true);}
    }
    async Task<FlowPlan.WebInput[]> ReadWebInputs(int rev,FlowStep[] steps,FlowStore.WebPin[] pins,FlowStore.WebStage stage,bool grouped){
        if(!linked)throw new InvalidOperationException("请在当前 DSH 会话打开连续任务。");
        if(pins!=null&&pins.Length>0&&(pins.Length!=steps.Length||pins.Where((pin,i)=>pin==null||!pin.Target(steps[i].Dest)).Any()))
            throw new InvalidOperationException("原任务的网页目标已变化。请恢复原控件，不能直接改绑。");
        State("reading","只读配对网页来源和目标输入框。",0,steps.Length,"web-row");
        WebChoice[] selected;string page,navigation,scope,lastMove,segmentMark;FlowStore.WebLesson lesson;
        using(var window=new WebChooser(this,rev,steps,pins,null,stage,grouped)){
            detail=window;
            try{
                if(window.ShowDialog(this)!=DialogResult.OK||!Current(rev))throw new OperationCanceledException();
                selected=window.Picks;page=window.Page;navigation=window.Navigation;segmentMark=window.Segment;
                lesson=window.Result;scope=window.scope;lastMove=window.LastMove;
            }finally{detail=null;}
        }
        State("reading","正在复核选定的 "+steps.Length+" 个网页来源。",0,steps.Length,"web-row");
        var rows=selected.Select(x=>x.Row).ToArray();long started=clock.ElapsedMilliseconds;
        var answer=await Exchange(rev,new{action="web-plan",rows},LostRow);
        var items=WebEntries(answer);long untilWeb=started+Math.Min(30000,Convert.ToInt32(answer["remaining"]));
        if(LinkText(answer,"page",64)!=page||!Object.Equals(answer["navigation"],navigation)||items.Length!=steps.Length||!Current(rev)||clock.ElapsedMilliseconds>=untilWeb)throw new InvalidOperationException(LostRow);
        if(LinkText(answer,"segment",64)!=segmentMark||stage!=null&&!stage.Matches(segmentMark))throw new InvalidOperationException(LostRow);
        if(LinkText(answer,"lessonScope",64)!=scope||lastMove!=null&&navigation!=null&&navigation!=lastMove)throw new InvalidOperationException(LostRow);
        var inputs=new FlowPlan.WebInput[steps.Length];
        for(int i=0;i<items.Length;i++){
            var r=items[i];
            if(!r.Available||r.Row!=rows[i]||r.Mark!=selected[i].Mark||r.Anchor!=selected[i].Anchor||r.Value!=selected[i].Value||r.Position!=selected[i].Position)throw new InvalidOperationException(LostRow);
            var pin=pins!=null&&pins.Length>0?pins[i]:FlowStore.WebPin.From(steps[i].Dest,r.Mark,r.Anchor);
            if(!pin.Accepts(r.Mark,r.Anchor)||!pin.Target(steps[i].Dest))throw new InvalidOperationException(LostRow);
            inputs[i]=new FlowPlan.WebInput{Row=r.Row,Mark=r.Mark,Position=r.Position,Text=r.Value,Page=page,Segment=segmentMark,Anchor=r.Anchor,Navigation=navigation??lastMove,Pin=pin,Until=untilWeb,Fresh=()=>clock.ElapsedMilliseconds<untilWeb};
        }
        inputs[0].Lesson=lesson;
        inputs[0].Token=LinkText(answer,"ticket",40);return inputs;
    }
}
