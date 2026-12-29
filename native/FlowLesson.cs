using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;

// Read only selected UIA controls. No keystroke recording or global event hooks.
sealed class EditLesson {
    internal sealed class Sample {
        internal string Text;
        internal bool Editing;
    }
    internal sealed class Item {
        internal FlowField Field,PossibleSource;
        internal string Text;
        internal int Group;
        internal bool Copy,SameBatch;
        internal string Line {get{return Field.Key+(Copy?"<-"+PossibleSource.Key:Field.Item.Op=="fill"?"="+Text:" "+Text);}}
        internal string Display {get{
            if(Field.Item.Op=="toggle")return Text=="on"?"勾选":"取消勾选";
            if(Field.Item.Op=="range")return Text.Substring(4);
            if(ControlState.Choice(Field.Item.Op))return "选中";
            return Text;
        }}
    }
    readonly List<FlowField> scope;
    readonly Dictionary<FlowField,string> committed=new Dictionary<FlowField,string>();
    readonly Dictionary<FlowField,string> original=new Dictionary<FlowField,string>();
    Dictionary<FlowField,Sample> last;
    int batch;
    internal readonly List<Item> Items=new List<Item>();
    internal bool Pending {get{return last!=null&&scope.Any(f=>last[f].Text!=committed[f]);}}
    internal string PendingKeys {get{return String.Join("、",scope.Where(f=>last[f].Text!=committed[f]).Select(f=>f.Key));}}
    bool resetPair;
    internal void BreakPair(){resetPair=true;}
    internal EditLesson(List<FlowField> selected){
        if(selected.Count<1||selected.Count>FlowLimits.Steps||selected.Any(f=>!ControlState.Teachable(f)))throw new ArgumentException("请选择 1–48 个可读状态控件。");
        scope=selected.ToList();
    }
    internal Dictionary<FlowField,Sample> Read(Func<bool> current){
        var result=new Dictionary<FlowField,Sample>();
        foreach(var group in scope.GroupBy(f=>f.Window)){
            if(!current())throw new OperationCanceledException();
            var rows=group.Key.Fresh();
            foreach(var field in group){
                if(!current())throw new OperationCanceledException();
                var entry=group.Key.Locate(field.Item,rows);
                bool waitForBlur=field.Item.Op=="fill"||field.Item.Op=="range";
                bool focused=waitForBlur&&entry.Node.Current.HasKeyboardFocus;
                var value=ControlState.Observed(field.Item.Op,FlowField.Read(entry));
                result.Add(field,new Sample{Text=value,Editing=focused||waitForBlur&&entry.Node.Current.HasKeyboardFocus});
            }
        }
        return result;
    }
    internal void Start(Dictionary<FlowField,Sample> baseline){
        foreach(var field in scope){original.Add(field,baseline[field].Text);committed.Add(field,baseline[field].Text);}
        last=baseline;
    }
    // Two equal observations after focus leaves the field form a boundary. If other
    // edits are still in flight, wait; an observation group never claims input order.
    internal void Observe(Dictionary<FlowField,Sample> current){
        var previous=last;last=current;
        var changed=scope.Where(f=>committed[f]!=current[f].Text).ToList();
        if(resetPair){resetPair=false;return;}
        if(changed.Count==0||changed.Any(f=>current[f].Editing||previous[f].Editing||current[f].Text!=previous[f].Text))return;
        var pending=new List<Item>();
        foreach(var field in changed){
            var value=current[field].Text;
            if(String.IsNullOrWhiteSpace(value)||value!=value.Trim())return;
            if(ControlState.Choice(field.Item.Op)&&value=="unselected")continue;
            var item=new Item{Field=field,Text=value,Group=batch+1};
            FlowStep.Parse(item.Line,scope);
            if(field.Item.Op=="fill"){
                var sources=scope.Where(f=>f.Item.Op=="fill"&&f.Window!=field.Window&&!changed.Contains(f)&&committed[f]==value).ToArray();
                if(sources.Length==1)item.PossibleSource=sources[0];
            }
            pending.Add(item);
        }
        if(Items.Count+pending.Count>FlowLimits.Steps)throw new InvalidOperationException("已超过 48 步。请缩小范围，或分两次示范。");
        foreach(var item in pending)item.SameBatch=pending.Count>1;
        if(pending.Count>0){batch++;Items.AddRange(pending);}
        foreach(var f in changed)committed[f]=current[f].Text;
    }
    internal bool SourceMatches(int index){
        var step=Items[index];if(step.PossibleSource==null)return false;
        var prior=Items.Take(index).LastOrDefault(x=>x.Field==step.PossibleSource);
        return (prior==null?original[step.PossibleSource]:prior.Text)==step.Text;
    }
    internal string[] Draft(){
        if(Items.Count==0)throw new InvalidOperationException("暂无可以生成草稿的步骤。");
        for(int i=0;i<Items.Count;i++)if(Items[i].Copy&&!SourceMatches(i))throw new InvalidOperationException("顺序变化使转填来源不再相符，请先改回固定值。");
        return Items.Select(x=>x.Line).ToArray();
    }
}

sealed class LessonWindow : Form {
    readonly CheckedListBox choices=new CheckedListBox{CheckOnClick=true,HorizontalScrollbar=true,IntegralHeight=false};
    readonly Label heading=new Label(),hint=new Label(),note=new Label();
    readonly Button start=new Button(),finish=new Button(),accept=new Button(),up=new Button(),down=new Button(),transfer=new Button();
    readonly ListView seen=new ListView{View=View.Details,FullRowSelect=true,MultiSelect=false,HideSelection=false,ShowItemToolTips=true};
    readonly Timer poll=new Timer{Interval=300};
    readonly Stopwatch duration=new Stopwatch();
    readonly Color green=Color.FromArgb(11,115,103);
    EditLesson lesson;bool reading,paused,editing;volatile bool cancelled;volatile int sampleEpoch;
    readonly Button resume=new Button(),organize=new Button();
    internal string[] Draft {get;private set;}
    internal bool Capturing {get{return lesson!=null&&duration.IsRunning&&!paused&&!editing&&!cancelled;}}
    void Place(Control item,int x,int y,int width,int height,string text){
        item.SetBounds(x,y,width,height);item.Text=text;Controls.Add(item);
        var label=item as Label;if(label!=null){label.UseMnemonic=false;label.TextAlign=ContentAlignment.MiddleLeft;label.AutoEllipsis=true;}
    }
    void ButtonAt(Button b,int x,int y,int width,string name,Action click,bool primary=false){
        Place(b,x,y,width,35,name);b.FlatStyle=FlatStyle.Flat;b.FlatAppearance.BorderSize=0;
        b.ForeColor=primary?Color.White:ForeColor;b.BackColor=primary?green:Color.FromArgb(224,234,242);b.Click+=(s,e)=>click();
    }
    internal LessonWindow(List<FlowField> fields,string caption,Font font){
        Text="Pulse · 示范与整理";Font=font;ForeColor=Color.FromArgb(24,41,61);BackColor=Color.FromArgb(246,249,251);
        AutoScaleMode=AutoScaleMode.None;StartPosition=FormStartPosition.CenterParent;AutoScroll=true;ClientSize=new Size(796,564);
        MinimumSize=new Size(520,420);KeyPreview=true;
        Place(heading,18,8,749,41,"选出允许观察的字段");heading.Font=new Font(Font.FontFamily,14,FontStyle.Bold);
        Place(hint,18,50,750,57,caption);
        Place(choices,18,113,753,278,"");choices.AccessibleName="仅勾选需示范的控件，默认不选";
        foreach(var field in fields.Where(ControlState.Teachable))choices.Items.Add(field,false);
        Place(seen,18,113,753,278,"");seen.Visible=false;seen.AccessibleName="示范变化顺序";
        seen.Columns.Add("步骤",62);seen.Columns.Add("观察批次",95);seen.Columns.Add("目标字段",196);seen.Columns.Add("取值",171);seen.Columns.Add("这次看到的值",210);
        seen.SelectedIndexChanged+=(s,e)=>Buttons();
        Place(note,18,397,753,60,"仅在本机观察勾选项，两分钟内最多 48 步。输入框与滑块请移开焦点，单选只记选中项。不要选择敏感字段，不记录按键。示范不会写入原窗口。");note.ForeColor=green;
        ButtonAt(start,18,472,145,"开始观察",Begin,true);ButtonAt(finish,18,472,145,"停止观察",Freeze,true);
        ButtonAt(resume,18,472,145,"继续观察",ContinueCapture);ButtonAt(organize,174,472,203,"整理已记录步骤",Organize,true);
        ButtonAt(up,18,472,80,"上移",()=>MoveBy(-1));ButtonAt(down,106,472,80,"下移",()=>MoveBy(1));
        ButtonAt(transfer,194,472,198,"改为动态转填",Flip);ButtonAt(accept,466,472,148,"生成草稿",Commit,true);
        var cancel=new Button();ButtonAt(cancel,626,472,145,"放弃  Esc",Close);CancelButton=cancel;
        Place(new Label(),18,516,753,30,"整理后只生成草稿。回到连续任务窗口预演并明确保存，才会保留技能。");
        poll.Tick+=(s,e)=>Tick();FormClosing+=(s,e)=>{cancelled=true;poll.Stop();};FormClosed+=(s,e)=>{poll.Dispose();};
        Buttons();
    }
    int Pick {get{return seen.SelectedIndices.Count==1?seen.SelectedIndices[0]:-1;}}
    void Buttons(){
        start.Visible=lesson==null;start.Enabled=!reading&&choices.Items.Count>0;
        finish.Visible=lesson!=null&&!editing&&!paused;finish.Enabled=Capturing;
        resume.Visible=organize.Visible=paused&&!editing&&lesson!=null;
        resume.Enabled=!reading&&duration.ElapsedMilliseconds<120000;organize.Enabled=lesson!=null&&lesson.Items.Count>0;
        up.Visible=down.Visible=transfer.Visible=accept.Visible=editing;
        int i=Pick;if(!editing)return;
        up.Enabled=i>0;down.Enabled=i>=0&&i+1<lesson.Items.Count;
        transfer.Enabled=i>=0&&(lesson.Items[i].Copy||lesson.SourceMatches(i));
        transfer.Text=i>=0&&lesson.Items[i].Copy?"改为固定值":"改为动态转填";
        if(i>=0){var step=lesson.Items[i];note.Text=step.Field.Caption+" ← "+step.Display+(step.PossibleSource==null?" · 固定值":" · 同值候选："+step.PossibleSource.Caption+"。请核对是否要动态转填。");}
    }
    async void Begin(){
        if(lesson!=null||reading)return;
        var selected=choices.CheckedItems.Cast<FlowField>().ToList();
        if(selected.Count<1||selected.Count>FlowLimits.Steps){note.Text="请选择 1–48 个要示范或用作转填来源的字段。";return;}
        lesson=new EditLesson(selected);choices.Enabled=false;reading=true;Buttons();note.Text="正在读取所选字段的初值。请等到开始提示再编辑。";
        try{
            var before=await Task.Run(()=>lesson.Read(()=>!cancelled));if(cancelled)return;
            lesson.Start(before);choices.Visible=false;seen.Visible=true;heading.Text="正在观察 · 仅限所选字段";
            hint.Text="在原窗口更改后离开控件。等这里出现一行，再进行下一项；同批变化需要自己核对顺序。";
            duration.Start();poll.Start();reading=false;Buttons();UpdateClock();
        }catch{if(!cancelled)Failure("无法读取所选字段，请检查窗口是否已改变或含多行、超长文本。");}
    }
    void Failure(string message){
        poll.Stop();duration.Stop();cancelled=true;seen.Items.Clear();lesson=null;
        heading.Text="示范已停止";note.Text=message+" 未替换原草稿。";start.Visible=finish.Visible=accept.Visible=false;
    }
    void UpdateClock(){note.Text="可继续观察 "+Math.Max(0,120-duration.ElapsedMilliseconds/1000)+" 秒 · 已记 "+lesson.Items.Count+" / 48 步。"+(lesson.Pending?"有未稳定的字段，离开输入框并等待记录。":"未写入任何应用。");}
    async void Tick(){
        if(!Capturing)return;
        if(duration.ElapsedMilliseconds>=120000){Pause(true);return;}
        if(reading)return;reading=true;int epoch=sampleEpoch;
        try{
            var data=await Task.Run(()=>lesson.Read(()=>!cancelled&&sampleEpoch==epoch&&duration.ElapsedMilliseconds<120000));
            if(!Capturing||epoch!=sampleEpoch)return;
            if(duration.ElapsedMilliseconds>=120000){Pause(true);return;}
            int prior=lesson.Items.Count;lesson.Observe(data);
            if(prior!=lesson.Items.Count)Rebuild(lesson.Items.Count-1);
            UpdateClock();
        }catch(Exception e){
            if(!Capturing||epoch!=sampleEpoch)return;
            if(duration.ElapsedMilliseconds>=120000)Pause(true);
            else Failure(e is InvalidOperationException&&e.Message.StartsWith("已超过")?e.Message:"窗口、字段或内容不可用，停止读取。");
        }finally{reading=false;if(!cancelled)Buttons();}
    }
    void Freeze(){if(Capturing)Pause(false);}
    void Pause(bool timeout){
        paused=true;sampleEpoch++;poll.Stop();
        heading.Text=timeout?"观察已到期 · 不再读取":"观察已停止 · 不再读取";
        hint.Text="保留 "+lesson.Items.Count+" 个已记录步骤。未稳定的字段、未返回的读取均不会加入。";
        note.Text=(lesson.Pending?"尚未记录："+lesson.PendingKeys+"。":"")+(lesson.Items.Count>0?"可整理已记录的步骤。":"暂无已记录步骤。")+(timeout?"需继续时请退出并重新开始。":"也可以继续观察，仍以原来的两分钟为限。");
        Buttons();
    }
    void ContinueCapture(){
        if(!paused||cancelled||reading||editing)return;
        if(duration.ElapsedMilliseconds>=120000){Pause(true);return;}
        lesson.BreakPair();paused=false;heading.Text="正在观察 · 仅限所选字段";
        hint.Text="先离开编辑框，确认出现记录再继续。暂停期间的变化只能作为本次合并差异。";
        poll.Start();Buttons();UpdateClock();
    }
    void Organize(){
        if(!paused||cancelled||lesson.Items.Count==0)return;
        duration.Stop();editing=true;heading.Text="整理示范 · 检查执行顺序和来源";
        hint.Text="同批次没有可信先后，请用上下移调整。另一窗口有唯一同值来源时，可逐条改为动态转填。";
        note.Text="选中一行查看来源。确认后生成可编辑的草稿。";Buttons();
    }
    void Rebuild(int focus){
        seen.BeginUpdate();seen.Items.Clear();int n=0;
        foreach(var s in lesson.Items){
            var choice=s.Field.Item.Op!="fill"?s.Field.Role:s.Copy?"转填 "+s.PossibleSource.Caption:s.PossibleSource!=null?"固定 · 可转填":"固定";
            var row=new ListViewItem(new[]{(++n).ToString(),s.Group+(s.SameBatch?" · 同批":""),s.Field.Caption,choice,s.Display});
            row.ToolTipText=s.Field.Caption+" · "+choice+" → "+s.Display;seen.Items.Add(row);
        }
        seen.EndUpdate();if(focus>=0&&focus<seen.Items.Count){seen.Items[focus].Selected=true;seen.Items[focus].EnsureVisible();}Buttons();
    }
    void MoveBy(int offset){
        int i=Pick,j=i+offset;if(!editing||i<0||j<0||j>=lesson.Items.Count)return;
        var step=lesson.Items[i];lesson.Items.RemoveAt(i);lesson.Items.Insert(j,step);Rebuild(j);
    }
    void Flip(){int i=Pick;if(!editing||i<0)return;var s=lesson.Items[i];s.Copy=!s.Copy;Rebuild(i);}
    void Commit(){
        if(!editing)return;
        try{Draft=lesson.Draft();DialogResult=DialogResult.OK;}
        catch(InvalidOperationException e){note.Text=e.Message;}
    }
}
