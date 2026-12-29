using System;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Threading.Tasks;
using System.Windows.Forms;

sealed partial class FlowDesk {
    void ManageVault(){
        if(!CanStart(false)||detail!=null)return;
        building=true;int rev=revision;Buttons();
        try{
            using(var window=new SkillVault(this,rev)){
                detail=window;
                try{window.ShowDialog(this);}finally{detail=null;}
                if(!ended){
                    string old=recipes.Text;ReloadNames();recipes.Text=old;
                    if(Current(rev)||window.Outcome!=null)notice.Text=window.Outcome??"已返回。技能未自动载入，执行前仍要核对并预演。";
                }
            }
        }finally{building=false;if(!ended)RefreshTicket();}
    }
    sealed class SkillVault:Form {
        readonly FlowDesk owner;readonly int rev;
        readonly Button local=new Button(),open=new Button(),switchView=new Button(),inspect=new Button(),all=new Button(),
            none=new Button(),apply=new Button(),back=new Button();
        readonly Label heading=new Label(),message=new Label();
        readonly TextBox target=new TextBox{MaxLength=36,AccessibleName="当前选中技能的恢复名称"};
        readonly ComboBox versions=new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList,AccessibleName="恢复全部或一个保留版本"};
        readonly TextBox detailBox=new TextBox{ReadOnly=true,Multiline=true,WordWrap=true,ScrollBars=ScrollBars.Vertical,
            Dock=DockStyle.Fill,BackColor=Color.White,AccessibleName="技能详情、切版核对或恢复结果"};
        readonly ListView list=new ListView{View=View.Details,CheckBoxes=true,FullRowSelect=true,MultiSelect=false,
            HideSelection=false,ShowItemToolTips=true,Dock=DockStyle.Fill,HeaderStyle=ColumnHeaderStyle.Nonclickable,AccessibleName="勾选要备份或恢复的技能"};
        FlowStore.TransferScan scan;FlowStore.SkillSet bundle;
        FlowStore.ImportChoice[] choices;
        volatile bool alive,closing,stopping;
        bool running,fromSet,refreshing;
        internal string Outcome;
        bool Live {get{return alive&&!closing&&owner.Current(rev);}}
        bool Continue {get{return Live&&!stopping;}}
        int Index {get{return list.SelectedIndices.Count==1?list.SelectedIndices[0]:-1;}}
        FlowStore.SkillInfo[] Items {get{return fromSet?bundle.Items:scan.Skills;}}
        static FlowLayoutPanel Bar(){return new FlowLayoutPanel{Dock=DockStyle.Fill,WrapContents=false,Margin=Padding.Empty};}
        Button Make(Button b,string text,int width,Action action,bool primary=false){
            b.Text=text;b.Width=width;b.Height=34;b.FlatStyle=FlatStyle.Flat;b.FlatAppearance.BorderSize=0;
            b.ForeColor=primary?Color.White:owner.ink;b.BackColor=primary?owner.green:Color.FromArgb(223,233,240);
            b.Click+=(s,e)=>action();return b;
        }
        static Label Caption(Label label,string text){
            label.Text=text;label.UseMnemonic=false;label.TextAlign=ContentAlignment.MiddleLeft;label.Dock=DockStyle.Fill;return label;
        }
        internal SkillVault(FlowDesk desk,int revision){
            owner=desk;rev=revision;Font=desk.Font;BackColor=desk.BackColor;ForeColor=desk.ink;
            Text="技能备份与切版核对 · 本机 Windows 账户";StartPosition=FormStartPosition.CenterParent;
            AutoScaleMode=AutoScaleMode.None;MinimizeBox=false;MinimumSize=new Size(680,524);
            var area=Screen.FromControl(owner).WorkingArea;
            ClientSize=new Size(Math.Min(930,area.Width-48),Math.Min(680,area.Height-68));
            var grid=new TableLayoutPanel{Dock=DockStyle.Fill,Padding=new Padding(12,7,12,9),ColumnCount=1,RowCount=7};
            grid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
            foreach(int h in new[]{44,50,-56,44,-44,59,45})grid.RowStyles.Add(new RowStyle(h>0?SizeType.Absolute:SizeType.Percent,Math.Abs(h)));
            Controls.Add(grid);var top=Bar();
            top.Controls.Add(Make(local,"刷新本机",115,()=>RefreshLocal(false)));
            top.Controls.Add(Make(open,"打开备份集",132,OpenSet));
            top.Controls.Add(Make(switchView,"查看备份",130,()=>{RememberView();Populate(!fromSet);}));
            top.Controls.Add(Make(inspect,"切版核对",122,()=>RefreshLocal(true)));grid.Controls.Add(top,0,0);
            heading.ForeColor=desk.green;grid.Controls.Add(Caption(heading,"正在核对本机技能…"),0,1);
            foreach(string head in new[]{"技能名称","版本","核对结果","恢复名称"})list.Columns.Add(head,136);
            list.Resize+=(s,e)=>{int w=Math.Max(568,list.ClientSize.Width-24);
                list.Columns[0].Width=w*28/100;list.Columns[1].Width=115;list.Columns[2].Width=w*30/100;
                list.Columns[3].Width=w-list.Columns[0].Width-list.Columns[1].Width-list.Columns[2].Width;};
            list.SelectedIndexChanged+=(s,e)=>{if(!refreshing)SelectItem();};
            list.ItemCheck+=(s,e)=>{
                if(refreshing||e.NewValue!=CheckState.Checked)return;
                if(!Items[e.Index].Valid||list.CheckedItems.Count>=FlowStore.BundleLimit){
                    e.NewValue=CheckState.Unchecked;Note(!Items[e.Index].Valid?"此项无法核对，不能勾选。请查看详情。":"每份备份最多 32 个技能，请分批导出。");
                }
            };
            list.ItemChecked+=(s,e)=>{if(!refreshing)UpdateButtons();};grid.Controls.Add(list,0,2);
            var options=new TableLayoutPanel{Dock=DockStyle.Fill,ColumnCount=3,RowCount=1,Margin=Padding.Empty};
            options.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,99));options.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
            options.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,218));
            options.Controls.Add(Caption(new Label(),"恢复为"),0,0);options.Controls.Add(target,1,0);options.Controls.Add(versions,2,0);
            target.Dock=versions.Dock=DockStyle.Fill;target.Margin=versions.Margin=new Padding(4,7,4,3);
            target.TextChanged+=(s,e)=>EditTarget();versions.SelectedIndexChanged+=(s,e)=>EditTarget();
            grid.Controls.Add(options,0,3);grid.Controls.Add(detailBox,0,4);grid.Controls.Add(Caption(message,""),0,5);
            var bottom=Bar();bottom.Controls.Add(Make(all,"勾选可用项",126,()=>SelectAll(true)));
            bottom.Controls.Add(Make(none,"清空勾选",111,()=>SelectAll(false)));
            bottom.Controls.Add(Make(back,"返回",97,Close));CancelButton=back;
            bottom.Controls.Add(Make(apply,"备份已选",184,ApplySelection,true));grid.Controls.Add(bottom,0,6);
            Shown+=(s,e)=>{alive=true;RefreshLocal(false);};
            FormClosing+=(s,e)=>{
                if(!running){closing=true;return;}
                e.Cancel=true;stopping=true;closing=!owner.Current(rev)||e.CloseReason!=CloseReason.UserClosing&&e.CloseReason!=CloseReason.None;
                Note("已要求停止。若有创建中的文件，请等当前一项核对完毕。");
            };
            FormClosed+=(s,e)=>{alive=false;bundle=null;scan=null;};UpdateButtons();
        }
        void Note(string text){message.Text=text;message.AccessibleName=text;}
        void DiscardView(){
            refreshing=true;
            pickedHere.Clear();selectedHere=null;
            try{list.Items.Clear();target.Clear();versions.Items.Clear();detailBox.Clear();fromSet=false;scan=null;Attach(null);}
            finally{refreshing=false;}
            heading.Text="清单已失效，请点「刷新本机」重新核对。";
        }
        void UpdateButtons(){
            bool idle=Live&&!running,chosen=idle&&fromSet&&Index>=0&&Items[Index].Valid;
            local.Enabled=inspect.Enabled=idle;open.Enabled=idle;
            switchView.Enabled=idle&&bundle!=null;switchView.Text=fromSet?"本机技能":"查看备份";
            list.Enabled=idle&&scan!=null;all.Enabled=list.Enabled&&Items.Any(s=>s.Valid);
            target.Enabled=versions.Enabled=chosen;none.Enabled=apply.Enabled=list.Enabled&&list.CheckedItems.Count>0;
            apply.Text=(fromSet?"恢复为新技能":"备份已选")+"（"+list.CheckedItems.Count+"）";
            back.Text=running?"停止":"返回";
        }
        void SelectAll(bool check){
            if(!Live||running||scan==null)return;
            if(check&&Items.Count(s=>s.Valid)>FlowStore.BundleLimit){Note("超过 32 份，请手动勾选本批技能，分批备份。");return;}
            refreshing=true;foreach(ListViewItem row in list.Items)row.Checked=check&&Items[row.Index].Valid;
            refreshing=false;UpdateButtons();
        }
        readonly Dictionary<string,string> pickedHere=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
        readonly Dictionary<string,string> pickedBackup=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
        string selectedHere,selectedBackup;
        void RememberView(){
            if(scan==null)return;
            var keep=fromSet?pickedBackup:pickedHere;keep.Clear();
            foreach(int i in list.CheckedIndices)keep[Items[i].Name]=Items[i].Content;
            string name=Index<0?null:Items[Index].Name;
            if(fromSet)selectedBackup=name;else selectedHere=name;
        }
        void Populate(bool backup){
            refreshing=true;list.BeginUpdate();
            try{
                list.Items.Clear();fromSet=backup;list.Columns[1].Text=backup?"要恢复的版本":"保留版本";list.Columns[3].Text=backup?"恢复名称":"网页提示";
                int broken=Items.Count(x=>!x.Valid);
                heading.Text=(backup?"备份集 · "+bundle.Producer+" · "+bundle.Created:"本机技能 · 勾选后可另存加密备份")+
                    "   可用 "+(Items.Length-broken)+" / "+Items.Length+"   不可用 "+broken;
                var keep=backup?pickedBackup:pickedHere;string focus=backup?selectedBackup:selectedHere;int active=0;
                for(int i=0;i<Items.Length;i++){
                    var s=Items[i];var part=bundle==null?null:bundle.Items.FirstOrDefault(x=>String.Equals(x.Name,s.Name,StringComparison.OrdinalIgnoreCase));
                    string state=!s.Valid?s.Problem:backup?scan.Compare(s):bundle==null?"可备份":part==null?"包内缺失":scan.Compare(part);
                    var row=new ListViewItem(new[]{s.Name,!s.Valid?"—":backup?choices[i].Selection:"第 "+s.Revision+" 版 / "+s.Count+" 份",state,
                        !s.Valid?"—":backup?choices[i].To:s.HasWeb?"含提示":"无"});
                    row.ToolTipText=s.Name+" · "+state;row.ForeColor=s.Valid?owner.ink:Color.FromArgb(157,64,26);list.Items.Add(row);
                    string digest;if(s.Valid&&keep.TryGetValue(s.Name,out digest)&&digest==s.Content)row.Checked=true;
                    if(focus==s.Name)active=i;
                }
                if(list.Items.Count>0){list.Items[active].Selected=true;list.Items[active].EnsureVisible();}
            }finally{list.EndUpdate();refreshing=false;}
            SelectItem();
            Note(backup?"只勾选完整项，逐行核对恢复名称和版本。原有技能不会被覆盖。":
                scan.Skills.Length==0?"没有本机技能。可点「打开备份集」检查或恢复。":"勾选要备份的技能，最多 32 份。切版前请先检查操作和备份覆盖情况。");
        }
        void SelectItem(){
            refreshing=true;target.Clear();versions.Items.Clear();detailBox.Clear();
            try{
                int i=Index;if(i<0||scan==null)return;var s=Items[i];
                if(!s.Valid){detailBox.Text=s.Name+"："+s.Problem+"。已隔离此项，其他可用项可以单独处理。";return;}
                if(!fromSet){
                    detailBox.Text=s.Name+" · 最新第 "+s.Revision+" 版，"+s.Steps+" 步，共保留 "+s.Count+" 个版本。"+
                        (s.HasWeb?"包含网页提示。":"")+Environment.NewLine+"备份会保留固定文字和全部历史版。不会带入操作授权、断点、回执、防重记录或待办数据。";
                    return;
                }
                target.Text=choices[i].To;versions.Items.Add("全部版本（"+s.Count+"）");
                foreach(var v in s.Versions)versions.Items.Add("仅第 "+v.Revision+" 版");
                versions.SelectedIndex=choices[i].Revision==0?0:1+Array.FindIndex(s.Versions,v=>v.Revision==choices[i].Revision);
                PreviewItem(i);
            }finally{refreshing=false;UpdateButtons();}
        }
        void EditTarget(){
            if(refreshing||running||!fromSet||Index<0||versions.SelectedIndex<0||!Items[Index].Valid)return;
            int i=Index;var choice=choices[i];choice.To=target.Text;
            choice.Revision=versions.SelectedIndex==0?0:Items[i].Versions[versions.SelectedIndex-1].Revision;
            list.Items[i].SubItems[3].Text=choice.To;
            list.Items[i].SubItems[1].Text=choice.Selection;PreviewItem(i);UpdateButtons();
        }
        void PreviewItem(int i){
            var entry=Items[i];var choice=choices[i];var text=new List<string>();
            text.Add(entry.Name+" → "+choice.To+" · "+choice.Selection+"。下列含固定文字，请仅在本机核对。");
            foreach(var v in entry.Versions.Where(x=>choice.Revision==0||x.Revision==choice.Revision)){
                text.Add(v.ToString());if(v.Lesson!=null)text.Add(v.Lesson.Summary());
                text.AddRange(v.Steps.Select(s=>s.Describe()));text.AddRange(v.Deferred);
            }
            detailBox.Text=String.Join(Environment.NewLine,text);
        }
        void Report(){
            var text=new List<string>{scan.Notes,scan.Coverage(bundle)};
            text.AddRange(scan.Issues);
            if(owner.remainder!=null||owner.HasWords||owner.editor.Text.Trim().Length>0)text.Add("当前面板仍有草稿、余项或听写，切版前请自行保存和处理。");
            if(scan.Skills.Any(x=>x.HasWeb))text.Add("有技能包含网页提示，回退到 preview.28 或更早版本可能丢失提示。");
            if(bundle!=null){
                text.Add("本次比对："+bundle.Path);
                foreach(var b in bundle.Items.Where(x=>!x.Valid))text.Add("不可用条目："+b.Name+" · "+b.Problem);
                foreach(var s in scan.Skills.Where(x=>x.Valid)){
                    var part=bundle.Items.FirstOrDefault(x=>String.Equals(x.Name,s.Name,StringComparison.OrdinalIgnoreCase));
                    if(part==null||!part.Valid||part.Content!=s.Content)text.Add("缺少相同备份："+s.Name);
                }
            }
            text.Add("批量备份集需 preview.32 或更新的兼容版本读取。已恢复的技能仍按单份本机格式保存。");
            text.Add("这里只检查本机资料，不会切换插件。切版前还须核对两个离线包，并关闭面板、收件箱和音频。");
            detailBox.Text=String.Join(Environment.NewLine,text);detailBox.Focus();
            Note(scan.Issues.Length>0?"有 "+scan.Issues.Length+" 条需处理的本机记录，请先核对上方详情。":"已更新本机检查。请查看备份覆盖情况；这不代表部署或回退已完成。");
        }
        void Attach(FlowStore.SkillSet file){
            if(file!=null&&bundle!=null&&file.Identity==bundle.Identity&&file.Hash==bundle.Hash){bundle=file;return;}
            pickedBackup.Clear();selectedBackup=null;bundle=file;choices=null;if(file==null)return;
            var names=FlowStore.SuggestNames(scan,file);
            choices=file.Items.Select((r,i)=>new FlowStore.ImportChoice{From=r.Name,To=names[i]}).ToArray();
        }
        async void Run(string hint,Action work,Action done){
            if(running||!Live)return;
            running=true;stopping=false;Outcome=null;UpdateButtons();Note(hint);
            try{
                await Task.Run(work);if(alive&&!IsDisposed)done();
            }catch(Exception e){
                if(Live){
                    DiscardView();
                    Note(e is OperationCanceledException?"已停止。请刷新后重新核对。":e is InvalidDataException?"无法核对所选技能或备份，请刷新后重新打开。":Reason(e));
                }
            }finally{
                running=false;stopping=false;
                if(!Live){if(!IsDisposed)Close();}else UpdateButtons();
            }
        }
        void RefreshLocal(bool review){
            if(!Live||running)return;
            RememberView();var previous=bundle;bool backup=fromSet;
            string path=previous==null?null:previous.Path;
            FlowStore.TransferScan current=null;FlowStore.SkillSet source=null;
            Run("正在逐项检查技能和操作记录…",()=>{
                current=FlowStore.InspectLocal(()=>Continue);
                if(path!=null)source=FlowStore.ReadSet(path,()=>Continue);
            },()=>{
                bool replaced=previous!=null&&(source.Identity!=previous.Identity||source.Hash!=previous.Hash);
                scan=current;Attach(source);Populate(review&&backup);if(review)Report();
                if(replaced)Note("备份集已变化，已清除原恢复名称、版本选择和勾选。请重新核对。");
            });
        }
        void OpenSet(){
            if(!Live||running)return;
            using(var picker=new OpenFileDialog{Title="打开同账户技能备份集",Filter="技能备份集|*.pulse-skills",CheckFileExists=true,RestoreDirectory=true}){
                if(picker.ShowDialog(this)!=DialogResult.OK||!Live)return;
                RememberView();
                var path=picker.FileName;FlowStore.SkillSet package=null;FlowStore.TransferScan current=null;
                Run("正在验证备份目录和各技能…",()=>{
                    package=FlowStore.ReadSet(path,()=>Continue);current=FlowStore.InspectLocal(()=>Continue);
                },()=>{scan=current;Attach(package);Populate(true);});
            }
        }
        bool ConfirmRestore(FlowStore.ImportChoice[] chosen){
            using(var box=new Form{Text="恢复为新技能 · 不覆盖原件",Font=Font,BackColor=BackColor,ForeColor=ForeColor,
                StartPosition=FormStartPosition.CenterParent,ClientSize=new Size(592,390),MinimizeBox=false,MaximizeBox=false,FormBorderStyle=FormBorderStyle.FixedDialog}){
                var body=new Label{UseMnemonic=false,Text="将按以下名称逐项创建。恢复后不会自动运行。中断时已创建的技能保留，请先核对结果。"};
                body.SetBounds(16,12,560,54);
                var text=new TextBox{ReadOnly=true,BackColor=Color.White,Multiline=true,ScrollBars=ScrollBars.Vertical,WordWrap=true,
                    Text=String.Join(Environment.NewLine,chosen.Select(c=>c.From+" → "+c.To+" · "+c.Selection))};
                text.SetBounds(16,70,560,245);
                var no=new Button{Text="返回修改",DialogResult=DialogResult.Cancel};no.SetBounds(269,335,128,35);
                var yes=new Button{Text="恢复 "+chosen.Length+" 份",DialogResult=DialogResult.OK};yes.SetBounds(412,335,164,35);
                box.Controls.AddRange(new Control[]{body,text,no,yes});box.ActiveControl=no;box.CancelButton=no;
                return box.ShowDialog(this)==DialogResult.OK&&Live;
            }
        }
        void ApplySelection(){
            if(!Live||running||!apply.Enabled||scan==null)return;
            var selected=list.CheckedIndices.Cast<int>().ToArray();
            if(selected.Length==0||selected.Length>FlowStore.BundleLimit||selected.Any(i=>!Items[i].Valid))return;
            try{
                if(!fromSet){
                    using(var picker=new SaveFileDialog{Title="另存加密技能备份集 · 含所选技能的所有保留版本",DefaultExt="pulse-skills",
                        Filter="同账户技能备份集|*.pulse-skills",RestoreDirectory=true,CheckPathExists=true,OverwritePrompt=false}){
                        if(picker.ShowDialog(this)!=DialogResult.OK||!Live)return;
                        var entries=selected.Select(i=>scan.Skills[i]).ToArray();string path=picker.FileName;
                        FlowStore.SkillSet saved=null;
                        Run("正在加密、回读并逐份检查…",()=>{saved=FlowStore.ExportSet(entries,path,()=>Continue);},()=>{
                            pickedHere.Clear();Attach(saved);Populate(false);Outcome="已备份并核对 "+saved.Items.Length+" 份技能。";
                            detailBox.Text=Outcome+Environment.NewLine+path+Environment.NewLine+scan.Coverage(saved);
                            Note(Outcome+"点「查看备份」可核对内容，切版前点「切版核对」。");
                        });
                    }
                }else{
                    var chosen=selected.Select(i=>choices[i]).ToArray();
                    FlowStore.CheckTargets(chosen);if(!ConfirmRestore(chosen))return;
                    string report=null;var source=bundle;FlowStore.TransferScan refreshed=null;
                    Run("正在重新核对原备份、目标名称与内容…",()=>{
                        report=FlowStore.RestoreSet(source,chosen,()=>Continue);
                        if(Continue)try{refreshed=FlowStore.InspectLocal(()=>Continue);}catch{refreshed=null;}
                    },()=>{
                        Outcome=report;
                        DiscardView();if(refreshed!=null){scan=refreshed;Populate(false);}
                        detailBox.Text=report;detailBox.Focus();
                        Note(report.Split(new[]{Environment.NewLine},StringSplitOptions.None)[0]+(refreshed==null?" 点「刷新本机」查看新清单。":" 本机清单已更新。"));
                    });
                }
            }catch(Exception e){if(Live)Note(Reason(e));}
        }
    }
}
