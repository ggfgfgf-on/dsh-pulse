using System;
using System.Linq;
using System.Collections.Generic;
using System.Windows.Automation;
using System.Windows.Forms;
using System.Threading.Tasks;
using System.Drawing;

sealed partial class Surface {
    internal sealed class ListArea {
        internal Surface App;internal string Slot,Key,Name,Location;
        public override string ToString(){return Slot+" · "+Name+" · "+Location;}
    }
    static string WidgetKey(AutomationElement e){
        int[] ids=e.GetRuntimeId();
        if(ids==null||ids.Length==0)throw new InvalidOperationException("无法取得控件身份。");
        return String.Join(".",ids)+"/"+e.Current.AutomationId;
    }
    internal static string PlaceOf(AutomationElement el){
        var r=el.Current.BoundingRectangle;
        if(r.IsEmpty||r.Width<=0||r.Height<=0)return "";
        return "左 "+Math.Round(r.Left)+"，上 "+Math.Round(r.Top);
    }
    static bool UsableRow(AutomationElement item,AutomationElement container,int process){
        var info=item.Current;var r=info.BoundingRectangle;var box=container.Current.BoundingRectangle;
        if(info.IsOffscreen||!info.IsEnabled||info.IsPassword||info.ProcessId!=process||r.IsEmpty||r.Height<1||r.Width<1||box.IsEmpty||
            r.Top<box.Top-1||r.Bottom>box.Bottom+1||r.Left<box.Left-1||r.Right>box.Right+1)return false;
        object raw;if(!item.TryGetCurrentPattern(SelectionItemPattern.Pattern,out raw))return false;
        var group=((SelectionItemPattern)raw).Current.SelectionContainer;
        return group!=null&&WidgetKey(group)==WidgetKey(container);
    }
    IEnumerable<AutomationElement> ListContainers(){
        var filter=new PropertyCondition(AutomationElement.IsScrollPatternAvailableProperty,true);
        var root=AutomationElement.FromHandle(hwnd);
        foreach(AutomationElement el in root.FindAll(TreeScope.Subtree,filter)){
            var info=el.Current;object raw;
            if(info.ProcessId!=pid||info.IsOffscreen||!info.IsEnabled||info.IsPassword||info.Name.Length>100||info.Name.Any(Char.IsControl))continue;
            if(!el.TryGetCurrentPattern(ScrollPattern.Pattern,out raw)||!((ScrollPattern)raw).Current.VerticallyScrollable)continue;
            if(!el.TryGetCurrentPattern(SelectionPattern.Pattern,out raw)||((SelectionPattern)raw).Current.CanSelectMultiple)continue;
            yield return el;
        }
    }
    internal IEnumerable<ListArea> ListAreas(string slot){
        Pin();Check();
        foreach(var el in ListContainers().Take(24)){
            var label=el.Current.Name.Trim();
            yield return new ListArea{App=this,Slot=slot,Name=label==""?"未命名单选列表":label,Key=WidgetKey(el),Location=PlaceOf(el)};
        }
        Tie();Check();
    }
    List<Target> ReadSlice(ListArea area){
        Check();
        var group=ListContainers().SingleOrDefault(e=>WidgetKey(e)==area.Key);
        if(group==null||area.App!=this||(group.Current.Name.Trim()==""?"未命名单选列表":group.Current.Name.Trim())!=area.Name)
            throw new InvalidOperationException("列表已切换，请重新选择。");
        var header=new Target{Id=1,Op="scroll",Label=area.Name,Key=area.Key,Node=group};
        string before=FlowField.Read(header);var result=new List<Target>{header};
        var condition=new AndCondition(new PropertyCondition(AutomationElement.IsOffscreenProperty,false),
            new PropertyCondition(AutomationElement.IsSelectionItemPatternAvailableProperty,true));
        var slice=new List<Tuple<double,double,Target>>();var handles=new HashSet<string>();
        foreach(AutomationElement el in group.FindAll(TreeScope.Descendants,condition)){
            if(!UsableRow(el,group,pid))continue;
            var name=el.Current.Name.Trim();if(name.Length==0||name.Length>100||name.Any(c=>Char.IsControl(c)||c==0x2028||c==0x2029))continue;
            var rect=el.Current.BoundingRectangle;string position=PlaceOf(el),logical="";
            var id=el.GetRuntimeId();
            if(id==null||id.Length==0||!handles.Add(String.Join(".",id))||position=="")
                throw new InvalidOperationException("可见行标识缺失、重复或位置已变，请等待列表稳定后重新读取。");
            object raw;
            if(el.TryGetCurrentPattern(GridItemPattern.Pattern,out raw)){
                var cell=((GridItemPattern)raw).Current;
                if(cell.Row>=0&&cell.Row<Int32.MaxValue&&cell.ContainingGrid!=null&&WidgetKey(cell.ContainingGrid)==area.Key)
                    logical="表格行 "+(cell.Row+1)+" · ";
            }
            var row=new Target{Op="item",Label=name,Node=el,Detail=logical+position,
                Key=Projection(new[]{WidgetKey(el),area.Key,before,logical,position})};
            slice.Add(Tuple.Create(rect.Top,rect.Left,row));
            if(slice.Count>46)throw new InvalidOperationException("可见行超过 46 项，请缩小列表窗口后重读。");
        }
        foreach(var tuple in slice.OrderBy(x=>x.Item1).ThenBy(x=>x.Item2)){
            tuple.Item3.Id=result.Count+1;result.Add(tuple.Item3);
        }
        if(FlowField.Read(header)!=before)throw new InvalidOperationException("读取期间列表滚动，请重新读取。");
        Check();return result;
    }
}

sealed partial class FlowDesk {
    async void ChooseList(){
        if(!CanStart(false))return;
        if(nextTicket!=null||token!=null){notice.Text="请先停止流式放行或结束当前建议，再浏览列表。";return;}
        if(!String.IsNullOrWhiteSpace(editor.Text)){
            if(remainder!=null&&remainder.Pinned){notice.Text="请先核对原任务余项，或清空当前步骤后再浏览。加密断点仍会保留。";return;}
            try{FlowStore.Temporary(editor.Lines,fields);}
            catch(ArgumentException){notice.Text="当前步骤无法按原控件恢复。请先核对或清空当前草稿，再浏览列表。";return;}
        }
        Dictionary<string,Surface> chosen;try{chosen=CurrentWindows();}catch(Exception ex){notice.Text=Reason(ex);return;}
        int rev=revision;building=true;Buttons();string priorNotice=notice.Text;
        notice.Text="正在查找可翻页的单选列表…成功读取后才替换现有步骤。";
        try{
            var areas=await Task.Run(()=>chosen.SelectMany(kv=>kv.Value.ListAreas(kv.Key)).ToArray());
            if(!Current(rev))return;
            if(areas.Length==0)throw new InvalidOperationException("选定窗口没有公开可读的垂直单选列表。请用「读取控件」或在原应用查看。");
            Surface.ListArea area;bool withOthers;
            using(var pick=new Form{Text="浏览列表 · 选择滚动区",Font=Font,ClientSize=new Size(690,371),StartPosition=FormStartPosition.CenterParent,MinimizeBox=false,MaximizeBox=false,AutoScroll=true}){
                var note=new Label{Text="选择一处单选列表。只读取当前可见行，翻页和选中须另行确认。成功读取后才替换旧步骤。"};note.SetBounds(18,14,654,46);
                var rows=new ListBox{HorizontalScrollbar=true,IntegralHeight=false,AccessibleName="可见单选列表"};rows.SetBounds(18,64,654,168);rows.Items.AddRange(areas);
                var extra=new CheckBox{Text=chosen.Count>1?"同时读取其他已选窗口的普通控件，用于跨窗转填":"要跨窗转填，请先在主面板再选一个目标窗口。",Enabled=chosen.Count>1};
                extra.SetBounds(18,241,654,47);
                var back=new Button{Text="返回",DialogResult=DialogResult.Cancel};back.SetBounds(372,312,106,38);
                var go=new Button{Text="读取可见行",DialogResult=DialogResult.OK,Enabled=false};go.SetBounds(490,312,182,38);
                rows.SelectedIndexChanged+=(s,e)=>go.Enabled=rows.SelectedIndex>=0;pick.Controls.AddRange(new Control[]{note,rows,extra,go,back});pick.CancelButton=back;detail=pick;
                try{if(pick.ShowDialog(this)!=DialogResult.OK||!Current(rev)){if(Current(rev))notice.Text=priorNotice;return;}area=(Surface.ListArea)rows.SelectedItem;withOthers=extra.Checked;}finally{detail=null;}
            }
            notice.Text="正在核对列表和已选窗口的可见内容…";
            Func<bool> live=()=>Current(rev);
            var windows=await Task.Run(()=>{
                var parts=new List<Surface.FlowWindow>{new Surface.FlowWindow(area.App,area.Slot,area)};
                if(withOthers)foreach(var kv in chosen.Where(k=>k.Key!=area.Slot)){
                    if(!live())throw new OperationCanceledException();
                    parts.Add(new Surface.FlowWindow(kv.Value,kv.Key,null,true));
                }
                return parts.ToArray();
            });
            if(!live())return;
            await Task.Delay(135);if(!live())return;
            var firstRead=windows.SelectMany(w=>w.Targets.Select(t=>new FlowField{Window=w,Item=t})).ToList();
            var secondRead=await Task.Run(()=>{
                var result=new List<FlowField>();
                foreach(var w in windows){
                    if(!live())throw new OperationCanceledException();
                    result.AddRange(w.Fresh().Select(t=>new FlowField{Window=w,Item=t}));
                }
                return result;
            });
            if(!live())return;
            if(!SelectedPage.Same(firstRead,secondRead))throw new InvalidOperationException("列表或其他窗口仍在变化，请等待后重新读取。");
            var rowCount=secondRead.Count(f=>f.ListRow);
            if(rowCount==0){
                notice.Text="未找到完整可选行。请在原应用调整列表窗口或翻页后重读。没有替换当前草稿。";
                return;
            }
            SelectionChanged();
            rev=revision;mode.SelectedIndex=0;
            BindRows(secondRead);
            State("ready","已双读 "+rowCount+" 行。用「查找控件」核对行名和位置。"+(withOthers?"转填时选目标输入框，再选「取列表行」。":"选首项可翻页。要跨窗转填，请重新浏览并勾选其他窗口。"));
        }catch(Exception ex){if(Current(rev))notice.Text=Reason(ex);}
        finally{building=false;if(!ended)Buttons();}
    }
}
