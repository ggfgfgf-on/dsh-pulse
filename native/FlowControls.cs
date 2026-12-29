using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Windows.Automation;

// Extra UIA operations are private to the reviewed workbench. Ordinary previews
// and the single-action planner keep their previous numbering and capabilities.
sealed partial class Surface {
    static readonly Condition flowCapabilities=new OrCondition(capabilities,
        new PropertyCondition(AutomationElement.IsExpandCollapsePatternAvailableProperty,true),
        new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.CheckBox),
        new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.RadioButton),
        new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.TabItem),
        new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.ListItem),
        new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Slider));
    static string ExtraKind(AutomationElement node,ControlType kind){
        object pattern;
        if((kind==ControlType.MenuItem||kind==ControlType.TreeItem||kind==ControlType.ComboBox||kind==ControlType.SplitButton)&&
            node.TryGetCurrentPattern(ExpandCollapsePattern.Pattern,out pattern)){
            var expansion=((ExpandCollapsePattern)pattern).Current.ExpandCollapseState;
            if(expansion==ExpandCollapseState.Collapsed||expansion==ExpandCollapseState.Expanded)return "branch";
            if(expansion!=ExpandCollapseState.LeafNode)return null;
        }
        if((kind==ControlType.MenuItem||kind==ControlType.Hyperlink||kind==ControlType.Custom||kind==ControlType.SplitButton)&&
            node.TryGetCurrentPattern(InvokePattern.Pattern,out pattern))return "press";
        if(kind==ControlType.CheckBox&&node.TryGetCurrentPattern(TogglePattern.Pattern,out pattern))return "toggle";
        if(kind==ControlType.Slider&&node.TryGetCurrentPattern(RangeValuePattern.Pattern,out pattern)&&!((RangeValuePattern)pattern).Current.IsReadOnly)return "range";
        if((kind==ControlType.RadioButton||kind==ControlType.TabItem||kind==ControlType.ListItem)&&
            node.TryGetCurrentPattern(SelectionItemPattern.Pattern,out pattern)){
            return kind==ControlType.RadioButton?"radio":kind==ControlType.TabItem?"tab":"item";
        }
        return null;
    }
}

static class ControlState {
    static readonly CultureInfo Numbers=CultureInfo.InvariantCulture;
    internal static bool Choice(string op){return op=="radio"||op=="tab"||op=="item";}
    internal static bool Supported(string op){return op=="branch"||op=="toggle"||op=="range"||Choice(op);}
    internal static string Label(string op){
        switch(op){
            case "radio":return "单选项";case "tab":return "标签页";case "item":return "列表项";
            case "branch":return "可展开控件";
            case "toggle":return "复选框";case "range":return "滑块";
            case "fill":return "填写";case "scroll":return "滚动";case "press":return "按钮";
            default:throw new ArgumentException("未知控件类型。");
        }
    }
    static string Key(AutomationElement node){
        int[] id=node.GetRuntimeId();if(id==null||id.Length==0)throw new InvalidOperationException("无法确认选择组。");
        return String.Join(".",id);
    }
    static string Number(double n){
        if(Double.IsNaN(n)||Double.IsInfinity(n))throw new InvalidOperationException("滑块当前范围无效。");
        return n.ToString("R",Numbers);
    }
    static string StateOf(Surface.Target row,out object raw){
        var node=row.Node;var info=node.Current;
        if(info.IsPassword||info.IsOffscreen||!info.IsEnabled)throw new InvalidOperationException("控件不可用。");
        if(row.Op=="branch"){
            raw=node.GetCurrentPattern(ExpandCollapsePattern.Pattern);
            var current=((ExpandCollapsePattern)raw).Current.ExpandCollapseState;
            if(current==ExpandCollapseState.Collapsed)return "collapse";
            if(current==ExpandCollapseState.Expanded)return "expand";
            throw new InvalidOperationException("展开状态不明确，请重新读取。");
        }
        if(row.Op=="toggle"){
            raw=node.GetCurrentPattern(TogglePattern.Pattern);var v=((TogglePattern)raw).Current.ToggleState;
            if(v!=ToggleState.On&&v!=ToggleState.Off)throw new InvalidOperationException("复选框处于混合状态，先在原应用核对。");
            return v==ToggleState.On?"on":"off";
        }
        if(row.Op=="range"){
            raw=node.GetCurrentPattern(RangeValuePattern.Pattern);var range=((RangeValuePattern)raw).Current;
            double lo=range.Minimum,hi=range.Maximum,value=range.Value;
            if(range.IsReadOnly||lo>=hi||value<lo||value>hi)throw new InvalidOperationException("滑块不可写或范围不正确。");
            return Number(lo)+";"+Number(hi)+";"+Number(value);
        }
        if(!Choice(row.Op))throw new ArgumentException("不支持的选择操作。");
        raw=node.GetCurrentPattern(SelectionItemPattern.Pattern);var item=((SelectionItemPattern)raw).Current;
        var owner=item.SelectionContainer;object group;
        if(owner==null||owner.Current.ProcessId!=info.ProcessId||!owner.TryGetCurrentPattern(SelectionPattern.Pattern,out group))
            throw new InvalidOperationException("应用没有公开可核对的单选组。");
        var selection=((SelectionPattern)group).Current;
        if(selection.CanSelectMultiple)throw new InvalidOperationException("多选列表不能当作单选组处理。");
        var selected=selection.GetSelection();
        if(selected==null||selected.Length>1||selected.Any(x=>x==null||x.Current.ProcessId!=info.ProcessId))throw new InvalidOperationException("选择组的读数不一致。");
        string target=Key(node),old=selected.Length==0?"-":Key(selected[0]);
        if(item.IsSelected!=(target==old))throw new InvalidOperationException("选中状态与容器不符，请重新读取。");
        return Key(owner)+";"+target+";"+old;
    }
    internal static string Read(Surface.Target row){object unused;return StateOf(row,out unused);}
    internal static string Predict(FlowStep step){
        if(step.Op=="toggle"||step.Op=="branch")return step.Value;
        var data=step.Before.Split(';');
        if(Choice(step.Op))return data[0]+";"+data[1]+";"+data[1];
        double requested=Double.Parse(step.Value.Substring(4),Numbers);
        if(requested<Double.Parse(data[0],Numbers)||requested>Double.Parse(data[1],Numbers))
            throw new ArgumentException(step.Dest.Key+" 只接受 "+data[0]+" 到 "+data[1]+" 之间的值。");
        return data[0]+";"+data[1]+";"+Number(requested);
    }
    internal static void UpdateExpected(Dictionary<FlowField,string> state,FlowStep step){
        if(!Choice(step.Op)){state[step.Dest]=step.After;return;}
        // A single selection also clears the old item. Verify both sides when
        // another step addresses an item from this same selection container.
        var chosen=step.After.Split(';');
        foreach(var f in state.Keys.Where(f=>f.Window==step.Dest.Window&&Choice(f.Item.Op)).ToArray()){
            var row=state[f].Split(';');
            if(row[0]==chosen[0])state[f]=row[0]+";"+row[1]+";"+chosen[1];
        }
    }
    internal static bool Teachable(FlowField field){return field.Item.Op=="fill"||field.Item.Op!="branch"&&Supported(field.Item.Op);}
    internal static string Observed(string op,string state){
        if(Choice(op)){var row=state.Split(';');return row[1]==row[2]?"select":"unselected";}
        if(op=="range")return "set "+state.Split(';')[2];
        return state;
    }
    internal static string Display(string op,string value){
        if(value==null)return "—";
        if(op=="branch")return value=="expand"?"已展开":"已收起";
        if(op=="toggle")return value=="on"?"已勾选":"未勾选";
        if(!Supported(op))return value;
        var parts=value.Split(';');
        if(op=="range")return parts[2]+"（"+parts[0]+"–"+parts[1]+"）";
        return parts[1]==parts[2]?"已选中":"未选中";
    }
    internal static Action Prepare(Surface.Target row,FlowStep step){
        object raw;
        if(StateOf(row,out raw)!=step.Before)throw new InvalidOperationException("控件状态在确认后发生变化。");
        if(step.Op=="branch"){
            var branch=(ExpandCollapsePattern)raw;
            if(step.After=="expand")return branch.Expand;
            if(step.After=="collapse")return branch.Collapse;
            throw new InvalidOperationException("请明确展开或收起。");
        }
        if(step.Op=="toggle")return ((TogglePattern)raw).Toggle;
        if(Choice(step.Op))return ((SelectionItemPattern)raw).Select;
        var range=(RangeValuePattern)raw;var wanted=Double.Parse(step.After.Split(';')[2],Numbers);
        return ()=>range.SetValue(wanted);
    }
}
