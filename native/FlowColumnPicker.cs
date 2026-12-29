using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;

sealed partial class FlowDesk {
    sealed class ColumnRequest {
        internal string Slot;internal Surface.ColumnScope Scope;
        internal string[] Numbers;
    }
    static string ColumnIssue(string caption,string value){
        if(String.IsNullOrWhiteSpace(value))return "请填写"+caption+"。";
        if(value.Length>64)return caption+"超过 64 字，请核对原文，不要截短编号。";
        if(value.Trim()!=value)return caption+"首尾不能有空格。";
        return Surface.ColumnText(value)?null:caption+"含不可用字符，请输入单行文字。";
    }
    ColumnRequest AskColumns(Dictionary<string,Surface> windows,int rev,bool restoring){
        using(var dlg=new Form{Text=restoring?"按列转填 · 重读原记录":"按列转填 · 按编号找记录",Font=Font,AutoScaleMode=AutoScaleMode.None,
                StartPosition=FormStartPosition.CenterParent,ClientSize=new Size(660,480),AutoScroll=true,MaximizeBox=false,MinimizeBox=false}){
            var help=new Label{Text=restoring?"请先定位原记录，输入当前断点的原编号。恢复本条期间不会翻动表格。":"输入编号列标题和编号，每行一个，保留前导零。每批 1–64 条。编号不可见时可另行确认向下查找。"};
            help.SetBounds(18,15,618,49);
            var window=new ComboBox{AccessibleName="来源表格窗口",DropDownStyle=ComboBoxStyle.DropDownList};
            var header=new TextBox{AccessibleName="编号列标题",MaxLength=128};
            var code=new TextBox{AccessibleName="记录编号，每行一个",Multiline=true,MaxLength=8192,ScrollBars=ScrollBars.Vertical,WordWrap=false};
            string[] slots=windows.Keys.OrderBy(s=>s).ToArray();
            foreach(var key in slots)window.Items.Add(key+" · "+windows[key].RelationLabel());
            var controls=new Control[]{window,header,code};
            for(int i=0;i<controls.Length;i++){
                var label=new Label{Text=controls[i].AccessibleName,TextAlign=ContentAlignment.MiddleLeft};
                int y=74+43*i;label.SetBounds(18,y,135,29);controls[i].SetBounds(158,y,478,i==2?114:30);
                dlg.Controls.AddRange(new[]{label,controls[i]});
            }
            var scope=new Label{Text=protectDraft.Checked?"多条时会加密保留编号和配对，限原会话、原工作区和原窗口。每条独立确认并由你保存。":"多条时须逐条确认、手动保存。默认只在本面板暂存；如需重开接续，返回后先勾选「加密保留余项」。"};scope.SetBounds(18,295,618,75);
            var problem=new Label{UseMnemonic=false,ForeColor=Color.FromArgb(146,55,25)};problem.SetBounds(18,368,620,44);dlg.Controls.Add(problem);
            var back=new Button{Text="返回",DialogResult=DialogResult.Cancel};back.SetBounds(328,421,110,38);
            var read=new Button{Text=restoring?"重读并核对断点":"读取并配对列",Enabled=false,DialogResult=DialogResult.OK};read.SetBounds(452,421,184,38);
            EventHandler update=(s,e)=>{
                string why;var ids=BatchNumbers(code.Text,out why);
                string issue=window.SelectedIndex<0?"请选择来源窗口。":ColumnIssue("编号列标题",header.Text)??why;
                if(issue==null&&restoring&&ids.Length!=1)issue="恢复断点时只输入原来的一条编号。";
                problem.Text=issue??"";read.Enabled=issue==null;
            };
            window.SelectedIndexChanged+=update;header.TextChanged+=update;code.TextChanged+=update;
            update(null,EventArgs.Empty);
            dlg.Controls.AddRange(new Control[]{help,scope,back,read});dlg.CancelButton=back;detail=dlg;
            try{
                if(dlg.ShowDialog(this)!=DialogResult.OK||!read.Enabled||!Current(rev))return null;
                string why;var numbers=BatchNumbers(code.Text,out why);if(numbers==null||restoring&&numbers.Length!=1)return null;
                return new ColumnRequest{Slot=slots[window.SelectedIndex],Numbers=numbers,Scope=new Surface.ColumnScope(header.Text,numbers[0])};
            }finally{detail=null;}
        }
    }
    static List<FlowField> ColumnSnapshot(Surface.FlowWindow[] windows,bool again,Func<bool> live){
        var all=new List<FlowField>();
        foreach(var w in windows){
            if(!live())throw new OperationCanceledException();
            foreach(var t in again?w.Fresh():w.Targets)all.Add(new FlowField{Window=w,Item=t});
        }
        return all;
    }
    string[] PairColumns(List<FlowField> all,ColumnRequest request,Dictionary<FlowField,string> values,int rev,RowQueue columnQueue){
        var cols=all.Where(f=>f.Column).ToArray();
        var inputs=all.Where(f=>f.Item.Op=="fill").ToArray();
        if(inputs.Length==0)throw new InvalidOperationException("其他窗口没有可填写的输入框。请重新选择接收窗口。");
        using(var dlg=new Form{Text="按列转填 · 配对输入框",Font=Font,AutoScaleMode=AutoScaleMode.None,AutoScroll=true,
                StartPosition=FormStartPosition.CenterParent,ClientSize=new Size(888,552),MinimumSize=new Size(560,400)}){
            var title=new TextBox{ReadOnly=true,BackColor=Color.White,Multiline=true,WordWrap=true,ScrollBars=ScrollBars.Vertical,AccessibleName="当前记录",
                Text=(request.Numbers.Length==1?"":(columnQueue==null?"本批第 1 / "+request.Numbers.Length+" 条":columnQueue.Label)+" · ")+request.Slot+" · "+request.Scope.Header+" = "+request.Scope.Code+" · "+cols[0].Item.Detail};title.SetBounds(16,14,852,54);
            var intro=new Label{Text=columnQueue!=null?"已带回上一条配对。请核对新编号和当前列值。每条需单独确认。":"为需要的列选接收框；不转填的列留空。只显示完整、非空且可读取的列。此处仅生成草稿。"};intro.SetBounds(16,74,856,33);
            var panel=new Panel{AutoScroll=true,BorderStyle=BorderStyle.FixedSingle};panel.SetBounds(16,139,852,289);
            var titles=new[]{"来源列","当前值","接收窗口与输入框"};var x=new[]{18,228,494};
            for(int i=0;i<3;i++){var label=new Label{Text=titles[i]};label.SetBounds(x[i],110,196,25);dlg.Controls.Add(label);}
            var items=new List<ComboBox>();
            var note=new Label{UseMnemonic=false};note.SetBounds(18,433,848,48);
            var cancel=new Button{Text="返回",DialogResult=DialogResult.Cancel};cancel.SetBounds(544,493,117,38);
            var load=new Button{Text="生成草稿",DialogResult=DialogResult.OK,Enabled=false};load.SetBounds(675,493,191,38);
            Action update=()=>{
                var picked=items.Select(c=>c.SelectedItem as FlowField).Where(f=>f!=null).ToArray();
                bool repeat=picked.Distinct().Count()!=picked.Length;var weak=picked.FirstOrDefault(f=>!f.Item.CanBind);
                bool ambiguous=request.Numbers.Length>1&&picked.Any(f=>f.Item.Ambiguous);
                load.Enabled=picked.Length>0&&picked.Length<=32&&!repeat&&!ambiguous&&(!protectDraft.Checked||weak==null);
                load.Text=picked.Length==0?"生成草稿":"生成 "+picked.Length+" 步草稿";
                note.Text=ambiguous?"批次接收框必须唯一。请去掉同名目标，或一次仅处理一条记录。":repeat?"两个来源不能写进同一框。请更换重复的接收框。":picked.Length>32?"一次最多 32 列，请减少已配对的列。":
                    weak!=null&&protectDraft.Checked?weak.Key+" 无法在断点中唯一定位，请换接收框或返回主面板取消加密保留。":
                    picked.Length==0?"请选择至少一个接收框。":"已配对 "+picked.Length+" 列。回到主面板后按「只读预演」核对原值。";
            };
            for(int i=0;i<cols.Length;i++){
                var f=cols[i];int y=7+48*i;
                var left=new TextBox{Text=f.Key+" · "+f.Item.Label,ReadOnly=true,AccessibleName="来源列 "+f.Key};left.SetBounds(6,y,201,30);
                var value=new TextBox{Text=values[f],ReadOnly=true,BackColor=Color.White,AccessibleName=f.Item.Label+" 的当前值"};value.SetBounds(213,y,256,30);
                var dest=new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList,DropDownWidth=630,AccessibleName=f.Item.Label+" 的接收框"};
                dest.SetBounds(478,y,345,30);dest.Items.Add("不转填");dest.Items.AddRange(inputs);dest.SelectedIndex=0;
                if(columnQueue!=null&&columnQueue.Ready){
                    int previous=Array.IndexOf(columnQueue.Headers,f.Item.Label);
                    if(previous>=0){
                        var exact=inputs.SingleOrDefault(t=>t.ResumeKey==columnQueue.Destinations[previous]);
                        if(exact==null)throw new InvalidOperationException("上一条接收框已变化，不能继承配对。请清空步骤后重新开始。");
                        dest.SelectedItem=exact;
                    }
                }
                items.Add(dest);dest.SelectedIndexChanged+=(s,e)=>update();panel.Controls.AddRange(new Control[]{left,value,dest});
            }
            update();dlg.Controls.AddRange(new Control[]{title,intro,panel,note,cancel,load});dlg.CancelButton=cancel;detail=dlg;
            try{
                if(dlg.ShowDialog(this)!=DialogResult.OK||!Current(rev)||!load.Enabled)return null;
                var draft=new List<string>();
                for(int i=0;i<cols.Length;i++){
                    var dest=items[i].SelectedItem as FlowField;if(dest!=null)draft.Add(dest.Key+"<-cell:"+cols[i].Key);
                }
                return draft.ToArray();
            }finally{detail=null;}
        }
    }
    async void ChooseColumns(){
        if(!CanStart(false))return;
        if(nextTicket!=null||token!=null||HasWords){notice.Text="请先结束当前放行、建议或听写，再按列转填。";return;}
        if(!String.IsNullOrWhiteSpace(editor.Text)){notice.Text="按列转填从空清单开始。请先处理当前步骤；清空清单不会移除已保存断点。";return;}
        bool restore=false;int rev=revision;
        try{
            var chosen=CurrentWindows();
            if(chosen.Count<2)throw new InvalidOperationException("请先选来源表格窗口和至少一个接收窗口，再点「按列转填」。");
            FlowStore.Ticket prior;using(FlowStore.Lock())prior=FlowStore.Previous();
            if(prior!=null&&(prior.Unresolved||FlowStore.WaitingBusiness(prior)))throw new InvalidOperationException("上次操作尚未核对。请先按原号核对，不能重复生成转填步骤。");
            restore=prior!=null&&prior.Rest!=null;
            if(restore&&!prior.ColumnSet)throw new InvalidOperationException("另有未完成的断点。请先在原入口恢复或放弃余项。");
            if(remainder!=null&&!restore)throw new InvalidOperationException("请先处理「续做剩余」中的步骤，再开始新的按列转填。");
            bool saved=prior!=null&&prior.Batch!=null;
            if(saved&&prior.State=="reviewed"&&prior.Operation!="grid-scroll")throw new InvalidOperationException("人工结束核对不代表本条完成。请检查原应用，在「恢复断点」中放弃本批余项后再新建。");
            if(saved&&!protectDraft.Checked){protectDraft.Checked=true;rev=revision;}
            var queue=columnQueue;string context=null;
            if(saved){
                if(queue!=null&&queue.Last!=FlowStore.Ref(prior))throw new InvalidOperationException("其他面板已推进原记录。请清空面板步骤后再接续；加密断点仍会保留。");
                building=true;Buttons();context=await BatchScope(rev);if(!Current(rev))return;
                queue=QueueFrom(prior,context);
            }else if(queue!=null&&(queue.Context!=null||!queue.Ready||restore))
                throw new InvalidOperationException("请先处理当前记录或清空本面板步骤；已保存断点保留。");
            ColumnRequest request;
            if(saved&&restore){
                if(!Confirm("重读原批次","只重读原编号和剩余列。请选回原窗口，原应用中的接收框不得换件。",
                    queue.Label+" · "+queue.Header+" = "+queue.Code+Environment.NewLine+"本条已排除 "+queue.Started+" 个派发过的步骤，不会重复填写。","重读原编号"))return;
                request=queue.Request();
            }else request=queue==null?AskColumns(chosen,rev,restore):NextRow(prior,queue);
            if(request==null||!Current(rev))return;
            bool persistBatch=saved||queue==null&&request.Numbers.Length>1&&protectDraft.Checked;
            if(persistBatch&&!saved){
                if(!Confirm("加密保留批次","将用当前 Windows 账户加密保存编号、列配对和未派发进度，不保存执行许可。",
                    "共 "+request.Numbers.Length+" 条。重开后须在原会话和工作区选回原窗口。只想在本面板处理，请返回取消勾选「加密保留余项」。","保留并读取"))return;
                building=true;Buttons();context=await BatchScope(rev);if(!Current(rev))return;
            }
            InvalidatePlan("");rev=revision;building=true;State("reading","正在双读可见编号、该行的列和接收窗口…");
            Func<bool> live=()=>Current(rev);
            Func<Task<Surface.FlowWindow[]>> readWindows=()=>Task.Run(()=>{
                try{return chosen.OrderBy(x=>x.Key).Select(x=>{
                if(!live())throw new OperationCanceledException();
                return new Surface.FlowWindow(x.Value,x.Key,null,true,x.Key==request.Slot?request.Scope:null,true);
                }).ToArray();}catch(Surface.ColumnNotVisible){if(restore)throw;return null;}
            });
            var windows=await readWindows();
            if(windows==null&&live()){
                if(!chosen.ContainsKey(request.Slot))throw new InvalidOperationException("请先选回原表格窗口。");
                prior=await SeekRecord(chosen,request,prior,queue,context,rev);
                if(!live())return;windows=await readWindows();
                if(windows==null)throw new InvalidOperationException("查找后原编号不再可见。未生成配对。请先核对原表。");
            }
            if(!live())return;
            var firstRead=ColumnSnapshot(windows,false,live);await Task.Delay(130);if(!live())return;
            var snapshot=await Task.Run(()=>ColumnSnapshot(windows,true,live));if(!live())return;
            if(!SelectedPage.Same(firstRead,snapshot))throw new InvalidOperationException("表格或接收窗口两次读取不一致。请等数据稳定后重读。");
            string[] lines=null;
            if(saved)FlowStore.MatchBatchWindows(prior,snapshot);
            if(queue!=null&&(queue.Source!=request.Scope.Table||queue.Headers.Any(name=>!snapshot.Any(f=>f.Column&&f.Item.Label==name))))
                throw new InvalidOperationException("来源表格已改或本条缺少上次选择的列，请核对原表。当前编号保留。");
            if(restore){
                await Task.Run(()=>FlowStore.RestoreLanding(prior,snapshot,live));
            }else{
                var values=await Task.Run(()=>snapshot.Where(f=>f.Column).ToDictionary(f=>f,f=>FlowField.Read(f.Item)));
                if(!live())return;lines=PairColumns(snapshot,request,values,rev,queue);if(lines==null){if(live())State("ready","已取消配对，没有生成步骤。");return;}
                var pairs=lines.Select(s=>FlowStep.Parse(s,snapshot)).ToArray();
                var used=pairs.SelectMany(s=>new[]{s.Dest,s.From}).Distinct().ToArray();
                await Task.Run(()=>FlowStore.ConfirmSnapshot(used,live));
                if(request.Numbers.Length>1){
                    var empty=await Task.Run(()=>pairs.All(s=>live()&&FlowField.Read(s.Dest.Resolve())==""));
                    if(!empty)throw new InvalidOperationException("多条转填需要空白接收框。请核对并保存先前内容，再打开空白表单。");
                }
            }
            if(!live()||!String.IsNullOrWhiteSpace(editor.Text))return;
            if(restore&&saved&&context!=await BatchScope(rev))throw new InvalidOperationException("工作区已切换。请在原会话继续。");
            using(FlowStore.Lock())if(FlowStore.Ref(FlowStore.Previous())!=FlowStore.Ref(prior))throw new InvalidOperationException("原任务已变化，请先重新核对。");
            if(!restore&&request.Numbers.Length>1){
                if(queue==null)queue=new RowQueue{Numbers=request.Numbers,Header=request.Scope.Header,Slot=request.Slot,Last=FlowStore.Ref(prior),Context=context};
                var selected=lines.Select(s=>FlowStep.Parse(s,snapshot)).ToArray();
                queue.Remember(request.Scope,selected);
                if(persistBatch){
                    if(context!=await BatchScope(rev)||!live())throw new InvalidOperationException("工作区已变化，未更新批次。");
                    var stored=FlowStore.StageBatch(FlowStore.Ref(prior),queue.Checkpoint(),selected,snapshot,live);
                    queue.Last=FlowStore.Ref(stored);
                }
            }
            SelectionChanged();rev=revision;mode.SelectedIndex=0;BindRows(snapshot);
            if(queue!=null){columnQueue=queue;columnAction.Text=persistBatch?"接续批次":"按列转填";PublishBatch();}
            if(!restore){
                Edit(String.Join(Environment.NewLine,lines));
                if(persistBatch){ConnectDraft(queue.Last);RefreshTicket();}
                State("staged",(queue==null?"":queue.Label+(persistBatch?" · 已加密保留 · ":" · 仅本面板 · "))+"已配对 "+lines.Length+" 列。请点「只读预演」核对本条。");
            }
        }catch(Exception ex){if(Current(rev)){RefreshTicket();State("stopped",held?"上次操作未确认。请在原应用核对，再点「待核对上次」。未继续转填。":Reason(ex));}return;}
        finally{building=false;if(!ended)Buttons();}
        if(restore&&Current(rev))RecoverTail();
    }
}
