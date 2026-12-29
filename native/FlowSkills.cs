using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using System.Windows.Forms;

sealed class SkillWindow : Form {
    readonly ComboBox editions=new ComboBox(),destination=new ComboBox();
    readonly ListView targets=new ListView{View=View.Details,FullRowSelect=true,MultiSelect=false,HideSelection=false,ShowItemToolTips=true};
    readonly TextBox review=new TextBox{ReadOnly=true,Multiline=true,WordWrap=true,ScrollBars=ScrollBars.Vertical,BackColor=Color.White};
    readonly Label note=new Label{UseMnemonic=false,TextAlign=ContentAlignment.MiddleLeft};
    readonly List<FlowField> fields;
    readonly bool sameSlot;
    readonly Button load,bind;
    readonly Color green=Color.FromArgb(11,115,103);
    FlowStore.Edition current;
    Dictionary<string,FlowField> mapped;
    internal string[] Draft {get;private set;}
    internal int Revision {get{return current.Revision;}}
    internal FlowStore.WebLesson Lesson {get{return current.Lesson;}}
    internal SkillWindow(string name,FlowStore.Edition[] versions,List<FlowField> snapshot,Font font,bool locked=false){
        sameSlot=locked;fields=snapshot;Text="Pulse · 版本与改绑 · "+name;Font=font;AutoScaleMode=AutoScaleMode.None;
        ForeColor=Color.FromArgb(24,41,61);BackColor=Color.FromArgb(246,249,251);StartPosition=FormStartPosition.CenterParent;
        AutoScroll=true;ClientSize=new Size(800,595);MinimumSize=new Size(536,440);
        LabelAt(18,15,108,"已保存版本");PickAt(editions,131,16,646,"已保存版本");
        LabelAt(18,56,764,versions.Any(v=>v.Keys().Any(FlowStore.FixedRole))?"表格、同名或列表字段只认原件。若来源、位置或标识改变，请返回重读。":"查看保存内容，或选一行指定新的控件。改绑只生成草稿；要保留更改，请返回预演后保存。");
        targets.SetBounds(18,94,759,182);targets.Columns.Add("技能中的字段",325);targets.Columns.Add("当前窗口的控件",409);
        targets.AccessibleName="已保存的字段与当前目标";Controls.Add(targets);
        LabelAt(18,286,109,"改绑为");PickAt(destination,124,286,512,"同类控件");
        bind=ButtonAt(648,283,129,"指定此控件",Bind,false);
        LabelAt(18,328,759,"当前版本的原步骤 · 此处不会读取应用的实际输入值");
        review.SetBounds(18,365,759,111);review.AccessibleName="保存的操作和固定文本";Controls.Add(review);
        note.SetBounds(18,479,759,50);note.ForeColor=green;Controls.Add(note);
        CancelButton=ButtonAt(489,538,108,"取消",Close,false);load=ButtonAt(609,538,168,"载入为草稿",Accept,true);
        targets.SelectedIndexChanged+=(s,e)=>Candidates();editions.SelectedIndexChanged+=(s,e)=>SelectEdition();
        destination.SelectedIndexChanged+=(s,e)=>{if(current!=null)UpdateNote();};
        editions.Items.AddRange(versions);Shown+=(s,e)=>{editions.SelectedIndex=0;};
    }
    void PickAt(ComboBox box,int x,int y,int width,string purpose){
        box.SetBounds(x,y,width,32);box.DropDownStyle=ComboBoxStyle.DropDownList;box.DropDownWidth=Math.Max(width,660);box.AccessibleName=purpose;Controls.Add(box);
    }
    Button ButtonAt(int x,int y,int width,string text,Action act,bool primary){
        var b=new Button{Text=text,FlatStyle=FlatStyle.Flat,BackColor=primary?green:Color.FromArgb(223,233,240),ForeColor=primary?Color.White:ForeColor};
        b.FlatAppearance.BorderSize=0;b.SetBounds(x,y,width,35);b.Click+=(s,e)=>act();Controls.Add(b);return b;
    }
    void LabelAt(int x,int y,int width,string text){
        var l=new Label{Text=text,TextAlign=ContentAlignment.MiddleLeft,UseMnemonic=false};l.SetBounds(x,y,width,31);Controls.Add(l);
    }
    void SelectEdition(){
        current=editions.SelectedItem as FlowStore.Edition;if(current==null)return;
        mapped=current.Match(fields);targets.Items.Clear();
        foreach(var key in current.Keys()){
            FlowField field;string value=mapped.TryGetValue(key,out field)?field.ToString():FlowStore.FixedRole(key)?"未匹配原件 · 返回重读":"待指定 · 未找到唯一同名控件";
            string label=FlowStore.RoleText(key);
            targets.Items.Add(new ListViewItem(new[]{label,value}){Tag=key,ToolTipText=label+" → "+value});
        }
        review.Text=String.Join(Environment.NewLine,current.Steps.Select((s,i)=>(i+1)+". "+s.Describe()).Concat(current.Deferred));
        if(current.Lesson!=null)review.Text=current.Lesson.Summary()+Environment.NewLine+review.Text;
        if(targets.Items.Count>0)targets.Items[0].Selected=true;
        UpdateNote();
    }
    void UpdateNote(){
        int remaining=targets.Items.Count-mapped.Count;
        var choice=destination.SelectedItem as FlowField;
        bool dirty=false;
        if(choice!=null&&targets.SelectedItems.Count==1){
            FlowField assigned;dirty=!mapped.TryGetValue((string)targets.SelectedItems[0].Tag,out assigned)||assigned!=choice;
        }
        load.Enabled=!dirty&&remaining==0&&mapped.Count==current.Keys().Length;
        if(current.Keys().Any(k=>FlowStore.FixedRole(k)&&!mapped.ContainsKey(k))){note.Text="原控件或列表位置不符。请返回重读原窗口和原列表，不能用其他同名项替代。";return;}
        if(dirty){note.Text="尚未改绑。点「指定此控件」应用当前选择，再载入为草稿。";return;}
        if(remaining==0&&current.Keys().Any(FlowStore.FixedRole)){note.Text="已匹配原控件。请核对编号、位置和可见行；载入后仍要重新预演。";return;}
        var duplicate=mapped.Values.FirstOrDefault(x=>fields.Count(f=>f.RoleKey==x.RoleKey)>1);
        if(duplicate!=null){note.Text=duplicate.Key+" 的标签重名，仅本次可用，不能保存。"+(remaining>0?"另有 "+remaining+" 个字段待指定。":"");return;}
        note.Text=remaining>0?"还有 "+remaining+" 个字段待指定。只能换到同类控件。":"已指定全部字段。请核对窗口和标签，载入后还要重新预演。";
    }
    void Candidates(){
        bind.Enabled=destination.Enabled=false;destination.Items.Clear();if(targets.SelectedItems.Count!=1)return;
        var key=(string)targets.SelectedItems[0].Tag;var op=FlowStore.Operation(key);
        if(FlowStore.FixedRole(key)){
            FlowField fixedField;if(mapped.TryGetValue(key,out fixedField)){destination.Items.Add(fixedField);destination.SelectedIndex=0;}
            UpdateNote();return;
        }
        bind.Enabled=destination.Enabled=true;
        foreach(var field in fields.Where(f=>f.Item.Op==op&&(!sameSlot||key.StartsWith(f.Window.Slot+" / ",StringComparison.Ordinal))))destination.Items.Add(field);
        FlowField chosen;if(mapped.TryGetValue(key,out chosen))destination.SelectedItem=chosen;
        UpdateNote();
    }
    void Bind(){
        var field=destination.SelectedItem as FlowField;
        if(field==null||targets.SelectedItems.Count!=1){note.Text="请先选中原字段，再选一个可用的同类控件。";return;}
        var row=targets.SelectedItems[0];var key=(string)row.Tag;
        if(FlowStore.FixedRole(key))return;
        if(field.Item.Op!=FlowStore.Operation(key))return;
        foreach(var other in targets.Items.Cast<ListViewItem>()){
            string original=(string)other.Tag;FlowField bound;
            if(original!=key&&mapped.TryGetValue(original,out bound)&&field==bound){
                if(FlowStore.FixedRole(original)){note.Text="这个控件已锁定在原步骤，不能改给其他字段。";return;}
                mapped.Remove(original);other.SubItems[1].Text="待指定 · 原控件已改绑";other.ToolTipText=original;
            }
        }
        mapped[key]=field;row.SubItems[1].Text=field.ToString();row.ToolTipText=key+" → "+field;UpdateNote();
    }
    void Accept(){
        if(current==null||!load.Enabled)return;
        try{Draft=current.Render(mapped,fields);DialogResult=DialogResult.OK;}
        catch(Exception){note.Text="请为所有字段选择不同且类型匹配的控件。";}
    }
}

sealed partial class FlowDesk {
    void SkillHistory(){
        if(!CanStart(false))return;string name=recipes.Text.Trim();
        try{
            string stamp;FlowStore.Edition[] versions;
            using(FlowStore.Lock()){
                stamp=FlowStore.Stamp(name);if(stamp==null){notice.Text="请先选一个已保存的技能。";return;}
                versions=FlowStore.Versions(name);
            }
            InvalidatePlan("");int rev=revision;
            using(var window=new SkillWindow(name,versions,fields,Font)){
                detail=window;
                try{
                    if(window.ShowDialog(this)!=DialogResult.OK||window.Draft==null||!Current(rev))return;
                    Remember();restoredPartial=false;restoredOffset=0;loadedName=name;loadedStamp=stamp;Edit(String.Join(Environment.NewLine,window.Draft));mode.SelectedIndex=0;
                    AttachLesson(window.Lesson,window.Draft,window.Revision);
                    State("staged","已载入第 "+window.Revision+" 版。先预演；同名保存会创建新版，另取名可保留原技能。"+LessonHelp(window.Lesson),0,window.Draft.Length);
                }finally{detail=null;}
            }
        }catch(Exception e){notice.Text=Reason(e);}
    }
}
