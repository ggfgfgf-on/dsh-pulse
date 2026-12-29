using System;
using System.Drawing;
using System.Linq;
using System.Windows.Forms;

sealed partial class FlowDesk {
    // All ordinals use the same immutable pre-edit suffix. Choosing an entry
    // only stages text. UseWords performs its own checks and a separate diff.
    FlowStep[] CorrectionRows(){
        if(fields.Count==0||held)return new FlowStep[0];
        var lines=editor.Lines.Where(x=>!String.IsNullOrWhiteSpace(x)).ToArray();
        if(remainder!=null){
            var pending=remainder;
            if(pending.Intention!=intention||pending.Binding!=bindings||pending.ByName||pending.Landing!=null)return new FlowStep[0];
            var incoming=pending.Lines.Concat(pending.Deferred).ToArray();
            if(lines.Length>0&&!lines.SequenceEqual(incoming))return new FlowStep[0];
            lines=incoming;
        }
        if(lines.Length==0)return new FlowStep[0];
        string[] later;return Segments(lines,out later).Select(l=>FlowStep.Parse(ParseLocal(l),fields)).ToArray();
    }
    static Button TalkButton(string text,int width,Action click){
        var b=new Button{Text=text,Width=width,Height=35,UseMnemonic=false};
        b.Click+=(s,e)=>click();return b;
    }
    Form speechEditor;
    void ReviewWords(){
        if(!CanStart(false)||detail!=null)return;
        RefreshTicket();
        var snapshot=new FlowStep[0];string problem="";
        try{snapshot=CorrectionRows();}catch(Exception err){problem=Reason(err);}
        bool mismatch=HasWords&&WordTargetChanged;string old=heardWords.Text;
        int generation=bindings,task=intention,version=textRevision;
        InvalidatePlan("只读检查余项及本机听写。关闭后仍须重新预演。",true);
        using(var box=new Form{Text="改口与回看 · 不会执行",Font=Font,StartPosition=FormStartPosition.CenterParent,
            ClientSize=new Size(752,525),MinimumSize=new Size(592,460),MinimizeBox=false,ForeColor=ink,BackColor=BackColor}){
            var grid=new TableLayoutPanel{Dock=DockStyle.Fill,RowCount=7,ColumnCount=1,Padding=new Padding(12)};
            grid.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));box.Controls.Add(grid);
            foreach(int size in new[]{58,0,61,55,72,62,45})grid.RowStyles.Add(size==0?new RowStyle(SizeType.Percent,100):new RowStyle(SizeType.Absolute,size));
            var active=micLease;int edges=active==null||active.Pair==null?0:active.Pair.Onsets;
            var state=new Label{UseMnemonic=false,Dock=DockStyle.Fill,Text="当前："+VoiceNote(AudioReason())+" · 本次开麦检测起点 "+edges+" 次 · 本面板未采纳 "+missedPhrases+" 次。"+Environment.NewLine+
                "未采纳标记可重叠：缺参考 "+missedReference+" · 疑似叠声 "+missedMixed+" · 削波 "+missedClip+" · 保护段 "+(active==null||active.Pair==null?0:active.Pair.Overlaps)+"。不存音频。"};
            grid.Controls.Add(state,0,0);
            var list=new ListView{View=View.Details,FullRowSelect=true,MultiSelect=false,HideSelection=false,Dock=DockStyle.Fill,AccessibleName="当前页未派发步骤，按修改前的顺序",ShowItemToolTips=true};
            list.Columns.Add("余项 / 原号",108);list.Columns.Add("目标",166);list.Columns.Add("当前要求",220);list.Columns.Add("可改口",96);
            list.Resize+=(s,e)=>list.Columns[2].Width=Math.Max(140,list.ClientSize.Width-395);
            for(int i=0;i<snapshot.Length;i++){
                var step=snapshot[i];string value=ChoiceText(step);
                list.Items.Add(new ListViewItem(new[]{(i+1)+" / "+OriginalNumber(i),step.Dest.Caption,value,Editable(step)?"可更正":CanRoute(step)?"可改道":"只读"}){ToolTipText=step.Dest.Caption+Environment.NewLine+value});
            }
            grid.Controls.Add(list,0,1);
            var tools=new FlowLayoutPanel{Dock=DockStyle.Fill,WrapContents=false,AutoScroll=true,Margin=Padding.Empty};grid.Controls.Add(tools,0,2);
            var edit=new TextBox{Dock=DockStyle.Fill,Multiline=true,ScrollBars=ScrollBars.Vertical,MaxLength=FlowLimits.Goal,Text=old,ReadOnly=mismatch,AccessibleName="待核对的听写文字，每句用分号隔开"};
            var feedback=new Label{AccessibleName="所选步骤和修改提示",UseMnemonic=false,Dock=DockStyle.Fill,TextAlign=ContentAlignment.MiddleLeft};
            var help=new Label{UseMnemonic=false,Dock=DockStyle.Fill,Text="先做会一同提前必要的来源。改填目标时请补全窗口和字段，例如「剩下第一步改填到B的城市」。返回后点「采用并预演」。"};
            grid.Controls.Add(help,0,3);grid.Controls.Add(edit,0,4);grid.Controls.Add(feedback,0,5);
            Action<string> add=phrase=>{
                string combined=edit.Text.TrimEnd('；',';',' ');combined+=(combined==""?"":"；")+phrase;
                if(combined.Length>FlowLimits.Goal||combined.Split('；',';').Length>FlowLimits.Steps){feedback.Text="最多 48 句、共 1600 字。请先整理。";return;}
                edit.Text=combined;edit.Focus();edit.SelectionStart=edit.Text.Length;edit.ScrollToCaret();
            };
            var revise=TalkButton("填写更正",114,()=>{
                if(list.SelectedIndices.Count!=1)return;int i=list.SelectedIndices[0];var step=snapshot[i];
                add("剩下第"+(i+1)+"步改成"+(step.Op=="toggle"?(step.Value=="on"?"取消勾选":"勾选"):""));
                feedback.Text=step.Op=="toggle"?"已写入相反的目标状态，核对后采用。":step.Op=="range"?"请补充明确数字。":"请补充新文字。";
            });
            var skip=TalkButton("跳过这步",114,()=>{if(list.SelectedIndices.Count==1)add("跳过剩下第"+(list.SelectedIndices[0]+1)+"步");});
            var undo=TalkButton("撤回上一句",120,()=>{
                int gap=edit.Text.TrimEnd('；',';').LastIndexOfAny(new[]{'；',';'});edit.Text=gap<0?"":edit.Text.Substring(0,gap);
            });
            var history=TalkButton("查看上次采用",135,()=>{
                if(ShowVoiceRecord(box)){adoptedWords="";missedPhrases=missedReference=missedMixed=missedClip=0;feedback.Text="上次采用和未采纳计数已清除。";state.Text="已清除本面板的回看内容和未采纳计数。";}
            });
            var route=TalkButton("换目标",90,()=>{if(list.SelectedIndices.Count==1)add("剩下第"+(list.SelectedIndices[0]+1)+"步改填到");});
            var earlier=TalkButton("先做",72,()=>{if(list.SelectedIndices.Count==1)add("先做剩下第"+(list.SelectedIndices[0]+1)+"步");});
            tools.Controls.AddRange(new Control[]{revise,skip,route,earlier,undo,history});
            route.Enabled=earlier.Enabled=false;
            revise.Enabled=skip.Enabled=false;undo.Enabled=!mismatch;
            list.SelectedIndexChanged+=(s,e)=>{
                int i=list.SelectedIndices.Count==1?list.SelectedIndices[0]:-1;
                revise.Enabled=!mismatch&&i>=0&&Editable(snapshot[i]);skip.Enabled=false;
                bool canRoute=!mismatch&&i>=0&&OpenRoute(snapshot,remainder)&&CanRoute(snapshot[i]);
                route.Enabled=canRoute&&!snapshot[i].Dest.Exact;earlier.Enabled=canRoute&&i>0;
                if(i<0)return;string text=snapshot[i].Dest.Caption+" · "+ChoiceText(snapshot[i]);
                if(revise.Enabled&&snapshot.Length>1&&(remainder==null||!remainder.Pinned)){
                    try{
                        AllowSkip(snapshot,i,remainder!=null?remainder.Deferred.Length>0:editor.Lines.Any(PageStart));skip.Enabled=true;
                    }catch(ArgumentException ex){text+="。"+ex.Message;}
                }
                feedback.Text=text;
            };
            var actions=new FlowLayoutPanel{Dock=DockStyle.Fill,FlowDirection=FlowDirection.RightToLeft,WrapContents=false,Margin=Padding.Empty};
            var apply=TalkButton("带回听写框",142,()=>{
                var text=edit.Text.Trim().Replace("\r\n","；").Replace('\n','；').Replace('\r','；');
                if(LostReference(text)){feedback.Text=gapHint;return;}
                if(text.Length>FlowLimits.Goal||text.Split(';','；').Length>FlowLimits.Steps||text.Any(Char.IsControl)){feedback.Text="请保留最多 48 句、共 1600 字，去掉制表符。";return;}
                edit.Text=text;box.DialogResult=DialogResult.OK;
            });
            var back=TalkButton("返回",102,box.Close);box.CancelButton=back;apply.Enabled=!mismatch;
            actions.Controls.AddRange(new Control[]{apply,back});grid.Controls.Add(actions,0,6);
            if(mismatch)feedback.Text="窗口或清单已换。原听写仅供查看，请返回清除后重说。";
            else if(missingClause)feedback.Text=gapHint;
            else if(held)feedback.Text="有操作待核对。先查上次操作或业务回执，不要重发。";
            else if(problem!="")feedback.Text=problem;
            else if(snapshot.Length==0)feedback.Text="当前没有可对应的余项。可先返回恢复断点，或口述一份新草稿。";
            else feedback.Text="选择上表一项可填入正确步号。带回听写框后，仍需要点「采用并预演」。";
            speechEditor=detail=box;try{
                if(box.ShowDialog(this)!=DialogResult.OK||ended||generation!=bindings||task!=intention||version!=textRevision||mismatch||heardWords.Text!=old)return;
                SetWords(edit.Text);notice.Text=HasWords?"已带回听写框，点「采用并预演」检查差异。":"已清除当前听写，原动作未继续。";
            }finally{speechEditor=detail=null;if(!ended)Buttons();}
        }
    }
    bool ShowVoiceRecord(Form parent){
        using(var dialog=new Form{Text="听写回看 · 仅本面板",Font=Font,ClientSize=new Size(562,293),StartPosition=FormStartPosition.CenterParent,MaximizeBox=false,MinimizeBox=false}){
            var read=new TextBox{ReadOnly=true,Multiline=true,ScrollBars=ScrollBars.Vertical,AccessibleName="上次采用的听写",Text=adoptedWords.Length==0?"没有上次采用的内容。":adoptedWords.Replace("；",Environment.NewLine)};
            read.SetBounds(15,16,530,200);var no=TalkButton("返回",100,dialog.Close);no.Location=new Point(245,234);dialog.CancelButton=no;
            var reset=TalkButton("清除回看和计数",178,()=>dialog.DialogResult=DialogResult.OK);reset.Location=new Point(360,234);
            dialog.Controls.AddRange(new Control[]{read,no,reset});
            detail=dialog;try{return dialog.ShowDialog(parent)==DialogResult.OK;}finally{detail=parent;}
        }
    }
}
