using System;
using System.IO;
using System.Drawing;
using System.Diagnostics;
using System.Linq;
using System.Threading;
using System.Windows.Forms;
using System.Web.Script.Serialization;

sealed partial class DeliveryForm : Form {
    readonly Label baseline=Caption("未选择原表"),update=Caption("未选择新表"),note=Caption(""),count=Caption(""),probe=Caption("");
    readonly Button pickA=ButtonOf("选择原表…"),pickB=ButtonOf("选择新表…"),compare=ButtonOf("比较两表"),
        publish=ButtonOf("另存交接单…"),verify=ButtonOf("核验已有交接单…"),reset=ButtonOf("清空");
    readonly DataGridView grid=new DataGridView();
    readonly System.Windows.Forms.Timer clock=new System.Windows.Forms.Timer{Interval=500};
    readonly Stopwatch age=new Stopwatch();
    readonly CancellationTokenSource stop=new CancellationTokenSource();
    bool saving,closeAfterSave;CancellationTokenSource cancelSave;
    readonly Delivery writer;SheetReview plan;string first,second;bool inDialog;
    SheetReview.SourceWatch sourceWatch;
    static Label Caption(string t){return new Label{Text=t,Dock=DockStyle.Fill,TextAlign=ContentAlignment.MiddleLeft,AutoEllipsis=true,UseMnemonic=false};}
    static Button ButtonOf(string t){return new Button{Text=t,AutoSize=true,UseVisualStyleBackColor=true,Padding=new Padding(7,3,7,3),Margin=new Padding(0,2,10,2)};}
    static FlowLayoutPanel Line(params Control[] controls){
        var panel=new FlowLayoutPanel{Dock=DockStyle.Fill,WrapContents=false,Margin=Padding.Empty};panel.Controls.AddRange(controls);return panel;
    }
    static void Send(string stage,int rows=0,int chosen=0){
        Console.WriteLine(new JavaScriptSerializer().Serialize(new{kind=stage=="ready"?"ready":"delivery",stage,rows,chosen}));Console.Out.Flush();
    }
    internal DeliveryForm(Delivery delivery){
        writer=delivery;Text="Pulse · 工作簿交接";StartPosition=FormStartPosition.CenterScreen;
        Font=new Font("Microsoft YaHei UI",10f);AutoScaleMode=AutoScaleMode.Dpi;AutoScaleDimensions=new SizeF(96,96);
        ClientSize=new Size(916,650);MinimumSize=new Size(810,595);Padding=new Padding(22,15,22,15);
        var box=new TableLayoutPanel{Dock=DockStyle.Fill,ColumnCount=1,RowCount=10,Margin=Padding.Empty};Controls.Add(box);
        box.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
        foreach(int n in new[]{42,53,46,46,46,0,36,50,48,35})box.RowStyles.Add(new RowStyle(n==0?SizeType.Percent:SizeType.Absolute,n==0?100:n));
        var title=Caption("比较工作簿，生成差异交接单");title.Font=new Font(Font.FontFamily,16f,FontStyle.Bold);box.Controls.Add(title,0,0);
        box.Controls.Add(Caption("两份本机 .xlsx，各一张表，必填文本：编号、实例、内容（也可用订单号、批次、状态）。\r\n可重排。编号唯一，实例及附加列须相同。3–12 列、最多 256 行、32 项差异。"),0,1);
        int nrow=2;foreach(var pair in new[]{Tuple.Create(pickA,baseline),Tuple.Create(pickB,update)}){
            var bar=new TableLayoutPanel{Dock=DockStyle.Fill,ColumnCount=2,RowCount=1,Margin=Padding.Empty};
            bar.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,133));bar.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
            bar.Controls.Add(pair.Item1,0,0);bar.Controls.Add(pair.Item2,1,0);box.Controls.Add(bar,0,nrow++);
        }
        probe.AutoSize=true;probe.Dock=DockStyle.None;probe.Margin=new Padding(6,10,0,0);
        box.Controls.Add(Line(compare,reset,probe),0,4);
        grid.Dock=DockStyle.Fill;grid.RowHeadersVisible=false;grid.AllowUserToAddRows=grid.AllowUserToDeleteRows=grid.AllowUserToOrderColumns=false;
        grid.AccessibleName="待交接差异，方向键选择行，空格勾选";grid.StandardTab=true;
        grid.MultiSelect=false;grid.SelectionMode=DataGridViewSelectionMode.FullRowSelect;grid.AutoGenerateColumns=false;grid.BackgroundColor=SystemColors.Window;
        grid.AutoSizeRowsMode=DataGridViewAutoSizeRowsMode.AllCells;grid.DefaultCellStyle.WrapMode=DataGridViewTriState.True;
        grid.AutoSizeColumnsMode=DataGridViewAutoSizeColumnsMode.Fill;grid.ColumnHeadersHeightSizeMode=DataGridViewColumnHeadersHeightSizeMode.AutoSize;
        grid.Columns.Add(new DataGridViewCheckBoxColumn{Name="choose",HeaderText="交接",FillWeight=45,MinimumWidth=58});
        foreach(string label in new[]{"编号","实例","原内容","新内容"})grid.Columns.Add(new DataGridViewTextBoxColumn{HeaderText=label,ReadOnly=true,FillWeight=label.Length==2?85:165});
        foreach(DataGridViewColumn c in grid.Columns)c.SortMode=DataGridViewColumnSortMode.NotSortable;
        grid.CurrentCellDirtyStateChanged+=(s,e)=>{if(grid.IsCurrentCellDirty)grid.CommitEdit(DataGridViewDataErrorContexts.Commit);};
        grid.CellValueChanged+=(s,e)=>{if(e.ColumnIndex==0&&e.RowIndex>=0)UpdateSelection();};
        box.Controls.Add(grid,0,5);box.Controls.Add(count,0,6);box.Controls.Add(Line(publish,verify,manage),0,7);InstallMenu();
        note.Font=new Font(Font,FontStyle.Bold);box.Controls.Add(note,0,8);
        box.Controls.Add(Caption("Esc：主窗口退出，另存对话框返回复核，生成期间尝试取消。/pulse stop 退出，已发布的文件会保留。"),0,9);
        pickA.Click+=(s,e)=>Pick(true);pickB.Click+=(s,e)=>Pick(false);compare.Click+=(s,e)=>Compare();reset.Click+=(s,e)=>ResetAll();
        publish.Click+=(s,e)=>ChooseOutput();verify.Click+=(s,e)=>ChooseCheck();
        KeyPreview=true;KeyDown+=(s,e)=>{if(e.KeyCode==Keys.Escape){e.Handled=true;CancelOrClose();}};
        clock.Tick+=(s,e)=>{
            if(plan==null||saving)return;
            if(Expired()){Expire();return;}
            if(SourcesCurrent()){sourceWatch.Probe();UpdateSelection();}
        };
        FormClosing+=(s,e)=>{
            stop.Cancel();clock.Stop();if(saving){e.Cancel=true;closeAfterSave=true;cancelSave.Cancel();}
        };FormClosed+=(s,e)=>{ReleaseWatch();clock.Dispose();};ResetAll();
    }
    void ReleaseWatch(){if(sourceWatch!=null){sourceWatch.Dispose();sourceWatch=null;}}
    bool SourcesCurrent(){
        if(plan==null)return false;
        if(sourceWatch!=null&&!sourceWatch.Changed)return true;
        ClearReview();note.Text="来源已变化或暂不可读，选择已清空，未生成交接单。确认来源可读后，点“比较两表”重新勾选。";
        Send("source-changed");return false;
    }
    void ClearReview(){clock.Stop();ReleaseWatch();age.Reset();previous=-1;plan=null;grid.Rows.Clear();count.Text="";probe.Text="";publish.Enabled=false;}
    void ResetAll(){
        ClearReview();first=second=null;baseline.Text="未选择原表";update.Text="未选择新表";compare.Enabled=false;
        note.Text="先选择原表和新表，或直接核验此前生成的交接单。";
        if(IsHandleCreated)Send("idle");
    }
    void Pick(bool left){
        using(var d=new OpenFileDialog{Title=left?"选择原工作簿":"选择新工作簿",Filter="Excel 工作簿|*.xlsx",RestoreDirectory=true}){
            if(d.ShowDialog(this)!=DialogResult.OK||stop.IsCancellationRequested)return;
            SetSource(left,d.FileName);
        }
    }
    void SetSource(bool left,string value){
        ClearReview();if(left){first=value;baseline.Text=value;}else{second=value;update.Text=value;}
        compare.Enabled=first!=null&&second!=null;note.Text=compare.Enabled?"点击“比较两表”检查差异。":"请选择另一份工作簿。";Send(compare.Enabled?"sources":"selecting");
    }
    void Compare(){
        try{
            ClearReview();UseWaitCursor=true;var result=new SheetReview(first,second);stop.Token.ThrowIfCancellationRequested();
            foreach(var d in result.Changes)grid.Rows.Add(false,d.Before.Key,d.Before.Instance,d.Before.Value,d.After.Value);
            grid.ClearSelection();probe.Text="共 "+result.Rows+" 行，"+result.Changes.Count+" 项差异";
            if(result.Changes.Count==0){note.Text="两表内容一致，无需生成交接单。";Send("same");return;}
            sourceWatch=new SheetReview.SourceWatch(result);
            plan=result;age.Restart();clock.Start();
            note.Text="方向键移动，空格勾选，Tab 可切到“另存交接单”。来源变更会清空选择。";
            if(SourcesCurrent())UpdateSelection();
        }catch(Exception e){Fail(e,false);}finally{UseWaitCursor=false;}
    }
    int[] Selection(){return grid.Rows.Cast<DataGridViewRow>().Where(r=>true.Equals(r.Cells[0].Value)).Select(r=>r.Index).ToArray();}
    int previous=-1;
    void UpdateSelection(){
        if(saving||plan==null)return;
        // CellValueChanged may still be committing a checkbox. Clear the grid on the next tick.
        if(sourceWatch==null||sourceWatch.Changed){publish.Enabled=false;return;}
        int n=Selection().Length;publish.Enabled=n>0&&!Expired()&&!inDialog;
        count.Text="已选 "+n+" / "+plan.Changes.Count+" 项    ·    还可复核 "+Math.Max(0,120-(int)age.Elapsed.TotalSeconds)+" 秒";
        if(n!=previous){previous=n;Send("review",plan.Changes.Count,n);}
    }
    bool Expired(){return age.Elapsed.TotalSeconds>=120;}
    void Expire(){ClearReview();note.Text="复核已超过 2 分钟，选择已清空，未生成交接单。请点“比较两表”重新勾选。";Send("expired");}
    void CancelOrClose(){
        if(saving){cancelSave.Cancel();note.Text="正在取消；若文件已经生成，将先完成核验。";return;}
        Close();
    }
    bool ConfirmOutput(SheetReview reviewed,int[] selection){
        if(plan!=reviewed||!SourcesCurrent())return false;
        if(Expired()||!Selection().SequenceEqual(selection)){Expire();return false;}
        return true;
    }
    async void ChooseOutput(){
        if(!SourcesCurrent())return;
        if(Expired()){Expire();return;}
        var reviewed=plan;var selection=Selection();if(selection.Length==0)return;
        using(var d=new SaveFileDialog{Title="另存为新交接单（确认时将重新核对来源）",FileName="差异交接单-"+DateTime.Now.ToString("yyyyMMdd-HHmmss")+".docx",
            Filter="Word 交接单|*.docx",DefaultExt="docx",RestoreDirectory=true,OverwritePrompt=false}){
            inDialog=true;try{if(d.ShowDialog(this)!=DialogResult.OK||stop.IsCancellationRequested)return;}finally{inDialog=false;if(SourcesCurrent())UpdateSelection();}
            if(!ConfirmOutput(reviewed,selection))return;
            await Publish(d.FileName,selection);
        }
    }
    async System.Threading.Tasks.Task Publish(string path,int[] selection){
        if(saving)return;
        try{
            if(!SourcesCurrent())return;
            if(Expired()){Expire();return;}
            if(File.Exists(path)||Directory.Exists(path)){
                note.Text="文件名已占用，勾选已保留。请另存为新名称。";Send("collision");return;
            }
            var snapshot=plan;clock.Stop();cancelSave=new CancellationTokenSource();saving=true;
            foreach(var control in new Control[]{grid,pickA,pickB,compare,publish,verify,reset,manage})control.Enabled=false;
            count.Text="正在生成并核验交接单…   Esc 可取消尚未发布的文件。";note.Text="发布后停止不会撤销文件。";Send("saving");
            // The source signalled by Esc must be the same one tested at the move barrier.
            // A linked source can lag its parent's wait handle while callbacks run.
            cancelSave.CancelAfter(Math.Max(1,120000-(int)age.ElapsedMilliseconds));
            using(stop.Token.Register(cancelSave.Cancel)){
                var token=cancelSave.Token;
                var watch=sourceWatch;
                await System.Threading.Tasks.Task.Run(()=>writer.Save(snapshot,selection,path,token,watch));
            }
            ClearReview();note.Text="已保存并核验 "+selection.Length+" 项："+path;Send("saved",selection.Length,selection.Length);
        }catch(OperationCanceledException){
            if(Expired())Expire();
            else{ClearReview();note.Text="已取消，未生成交接单。选择已清空，请点“比较两表”重新勾选。";Send("cancelled");}
        }catch(Exception e){
            if(writer.Published||sourceWatch==null||!sourceWatch.Changed)Fail(e,writer.Published);
            else SourcesCurrent();
        }finally{
            if(saving){
                saving=false;cancelSave.Dispose();cancelSave=null;
                foreach(var control in new Control[]{grid,pickA,pickB,compare,verify,reset,manage})control.Enabled=true;
                if(closeAfterSave)BeginInvoke(new Action(Close));
            }
        }
    }
    void ChooseCheck(){
        using(var d=new OpenFileDialog{Title="核验本机生成的原始交接单",Filter="Word 交接单|*.docx",RestoreDirectory=true}){
            if(d.ShowDialog(this)!=DialogResult.OK||stop.IsCancellationRequested)return;
            VerifySelected(d.FileName);
        }
    }
    void VerifySelected(string path){
        try{
            string state=writer.Verify(path);
            note.Text=state=="historical"?"历史备份与原件相符，未恢复完成回执或操作权限。":state=="verified"?"原件、内容及本机保存回执相符。":state=="pending"?"原件已生成，未找到完成回执。请人工核对，不会重写。":
                state=="changed"?"文件身份或内容已变化，请选择未修改的原件。":"未找到本机回执，无法确认来源。";Send(state);
        }catch{note.Text="无法核验，请用本机生成且未修改的交接单原件。";Send("unknown");}
    }
    void Fail(Exception e,bool published){
        ClearReview();note.Text=published?"交接单已生成，回读未确认。请核验已有交接单，勿重复生成。":
            e is InvalidDataException&&e.Message.Length<100&&!e.Message.Any(c=>c<32)?e.Message:"无法处理文件。请关闭占用程序，核对格式、权限或保存位置后重新比较。";
        Send(published?"pending":"invalid");
    }
    internal static void Run(){
        using(var form=new DeliveryForm(new Delivery())){
            form.Shown+=(s,e)=>{
                Send("ready");
                var reader=new Thread(()=>{
                    try{while(true){var line=Console.ReadLine();if(line==null||line=="{\"kind\":\"stop\"}")break;}}catch(IOException){}
                    form.stop.Cancel();try{form.BeginInvoke(new Action(form.Close));}catch(InvalidOperationException){}
                });reader.IsBackground=true;reader.Start();
            };
            Application.Run(form);
        }
    }
}
