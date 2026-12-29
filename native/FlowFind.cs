using System;
using System.Drawing;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;

sealed partial class FlowDesk {
    async void FindField(){
        if(!CanStart())return;
        var snapshot=fields;var to=target.SelectedItem as FlowField;
        bool asSource=to!=null&&to.Item.Op=="fill"&&verb.Text=="取列表行";
        if(nextTicket!=null||token!=null){notice.Text="请先结束当前建议或停止流式放行，再查找控件。";return;}
        int rev=revision;FlowField selected=null;bool useRow=false;
        using(var picker=new Form{Text="查找控件 · 本次读取",Font=Font,AutoScaleMode=AutoScaleMode.None,AutoScroll=true,
                ClientSize=new Size(842,530),MinimumSize=new Size(540,400),StartPosition=FormStartPosition.CenterParent,BackColor=BackColor,ForeColor=ink}){
            var intro=new Label{Text=asSource?"只为 "+to.Key+" 选择行来源。要改目标，请返回主面板切换动作。":"按编号、类型或名称筛选。只设置动作栏，不翻页、不选中原应用的行。"};
            intro.SetBounds(18,14,800,30);
            var query=new TextBox{AccessibleName="搜索当前窗口编号、控件名称或类型",MaxLength=100};query.SetBounds(18,50,353,30);
            var same=new CheckBox{Text="只看同名"};same.SetBounds(389,48,120,32);
            var rowsOnly=new CheckBox{Text="只看列表行",Checked=asSource,Enabled=!asSource&&snapshot.Any(f=>f.ListRow)};rowsOnly.SetBounds(513,48,141,32);
            var count=new Label{TextAlign=ContentAlignment.MiddleRight};count.SetBounds(665,48,156,32);
            var choices=new ListView{View=View.Details,MultiSelect=false,FullRowSelect=true,HideSelection=false,ShowItemToolTips=true,AccessibleName="本次读取的控件"};
            choices.SetBounds(18,91,806,247);choices.Columns.Add("编号",65);choices.Columns.Add("类型",89);choices.Columns.Add("名称",235);choices.Columns.Add("辨认依据",388);
            var description=new TextBox{ReadOnly=true,BackColor=Color.White,Multiline=true,WordWrap=true,ScrollBars=ScrollBars.Vertical,AccessibleName="所选控件及接收框"};
            description.SetBounds(18,348,806,105);
            var back=new Button{Text="返回",DialogResult=DialogResult.Cancel};back.SetBounds(330,472,110,37);
            var targetButton=new Button{Text="设为目标",DialogResult=DialogResult.OK,Enabled=false,Visible=!asSource};targetButton.SetBounds(452,472,142,37);
            var rowButton=new Button{Text=to!=null&&to.Item.Op=="fill"?"用作 "+to.Key+" 的行来源":"用作行来源",Enabled=false,Visible=asSource&&snapshot.Any(f=>f.ListRow)};
            rowButton.SetBounds(605,472,219,37);
            rowButton.Click+=(s,e)=>{useRow=true;picker.DialogResult=DialogResult.OK;};
            Action update=()=>{
                selected=choices.SelectedItems.Count==1?(FlowField)choices.SelectedItems[0].Tag:null;
                targetButton.Enabled=!asSource&&selected!=null;
                rowButton.Enabled=asSource&&selected!=null&&selected.ListRow&&to!=null&&to.Item.Op=="fill"&&to.Window!=selected.Window;
                if(selected==null){description.Text=choices.Items.Count==0?"没有匹配项。请检查筛选条件；未显示的行需回到主面板另行翻页。":"选一行查看完整名称和位置。只查找已读取的控件。";return;}
                string prompt=selected.Item.Ambiguous&&!selected.Item.CanBind?"同名且缺少唯一标识，只可当次核对。":"";
                if(selected.ListRow)prompt+=rowButton.Enabled?"行名将作为以下输入框的来源："+to.Caption:"要转填行名，请先选另一窗口的输入框和「取列表行」，再查找来源。";
                description.Text=selected+Environment.NewLine+prompt;
            };
            Action filter=()=>{
                string term=query.Text.Trim();choices.BeginUpdate();
                try{
                    choices.Items.Clear();
                    foreach(var f in snapshot.Where(x=>!x.Column)){
                        if(same.Checked&&!f.Item.Ambiguous||rowsOnly.Checked&&!f.ListRow)continue;
                        if(term.Length!=0&&(f.Key+" "+f.Role+" "+f.Item.Label).IndexOf(term,StringComparison.OrdinalIgnoreCase)<0)continue;
                        var hint=f.Item.Detail??(f.Item.InitiallyDisabled?"初读未启用":"同窗同类中名称唯一");
                        choices.Items.Add(new ListViewItem(new[]{f.Key,f.Role,f.Item.Label,hint}){Tag=f,ToolTipText=f.ToString()});
                    }
                }finally{choices.EndUpdate();}
                count.Text=choices.Items.Count+" / "+snapshot.Count(f=>!f.Column)+" 项";update();
            };
            choices.SelectedIndexChanged+=(s,e)=>update();query.TextChanged+=(s,e)=>filter();same.CheckedChanged+=(s,e)=>filter();rowsOnly.CheckedChanged+=(s,e)=>filter();
            picker.Controls.AddRange(new Control[]{intro,query,same,rowsOnly,count,choices,description,back,targetButton,rowButton});picker.CancelButton=back;
            picker.Shown+=(s,e)=>{filter();query.Focus();};detail=picker;
            try{if(picker.ShowDialog(this)!=DialogResult.OK||selected==null||!Current(rev))return;}finally{detail=null;}
        }
        if(asSource!=useRow||snapshot!=fields||useRow&&target.SelectedItem!=to)return;
        InvalidatePlan("已选择新控件，旧预演已撤销。请重新核对。");rev=revision;
        var pick=selected;building=true;Buttons();
        try{
            State("reading","正在核对所选控件和原窗口…");
            await Task.Run(()=>FlowStore.ConfirmSnapshot(useRow?new[]{pick,to}:new[]{pick},()=>Current(rev)));
            if(!Current(rev)||snapshot!=fields||useRow&&target.SelectedItem!=to)return;
            if(useRow){verb.SelectedItem="取列表行";source.SelectedItem=pick;}else target.SelectedItem=pick;
            State("ready",(useRow?to.Key+" 将取 "+pick.Key+" 的行名。":"目标已定位到 "+pick.Key+"。")+"请核对动作栏，点「添加到步骤」后再预演。");
        }catch(Exception ex){if(Current(rev))State("stopped",Reason(ex));}
        finally{building=false;if(!ended)Buttons();}
    }
}
