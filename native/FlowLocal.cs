using System;
using System.Linq;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using System.Threading.Tasks;

sealed partial class FlowDesk {
    static string RoleName(string field,string op){
        var m=Regex.Match(field.Trim(),@"^([A-Za-z])(?:窗口)?(?:的|[.．:：])(.+)$");
        if(!m.Success||String.IsNullOrWhiteSpace(m.Groups[2].Value)||m.Groups[2].Value.Length>100)throw new ArgumentException("跨页步骤须写窗口和标签，例如 A的城市。请不要使用旧页编号。");
        return m.Groups[1].Value.ToUpperInvariant()+" / "+op+" / "+m.Groups[2].Value.Trim();
    }
    static FlowStore.SavedStep FutureStep(string raw){
        string t=raw.Trim();
        if(t.Length>360||t.Any(c=>Char.IsControl(c)||c==0x2028||c==0x2029))throw new ArgumentException("后续步骤必须为单行。");
        var s=new FlowStore.SavedStep{Literal=""};
        var bridge=Regex.Match(t,@"^(网页行转填到|业务核验|打开另存为)([A-Za-z].+)$");
        if(bridge.Success){
            var kind=bridge.Groups[1].Value;s.Destination=RoleName(bridge.Groups[2].Value,kind=="网页行转填到"?"web":kind=="业务核验"?"receipt":"save");return s;
        }
        var branch=Regex.Match(t,@"^(展开|收起)([A-Za-z].+)$");
        var toggle=Regex.Match(t,@"^(勾选|取消勾选)([A-Za-z].+)$");
        var option=Regex.Match(t,@"^选中(单选项|列表项|标签页)([A-Za-z].+)$");
        var slider=Regex.Match(t,@"^把([A-Za-z].+?)调到(-?[0-9]{1,9}(?:[.][0-9]{1,6})?)$");
        var copy=Regex.Match(t,@"^(?:把|将)?([A-Za-z].*?)(?:转填到|复制到|转到)([A-Za-z].+)$");
        var fill=Regex.Match(t,@"^(?:把|将)?([A-Za-z].*?)(?:填为|填入|改为|改成|设为|填写|=)(.+)$");
        var press=Regex.Match(t,@"^点击([A-Za-z].+)$");
        var scroll=Regex.Match(t,@"^([A-Za-z].+?)(上翻|下翻)$");
        if(branch.Success){s.Destination=RoleName(branch.Groups[2].Value,"branch");s.Literal=branch.Groups[1].Value=="展开"?"expand":"collapse";}
        else if(toggle.Success){s.Destination=RoleName(toggle.Groups[2].Value,"toggle");s.Literal=toggle.Groups[1].Value=="勾选"?"on":"off";}
        else if(option.Success){var type=option.Groups[1].Value;s.Destination=RoleName(option.Groups[2].Value,type=="标签页"?"tab":type=="列表项"?"item":"radio");s.Literal="select";}
        else if(slider.Success){s.Destination=RoleName(slider.Groups[1].Value,"range");s.Literal="set "+slider.Groups[2].Value;}
        else if(copy.Success){s.Destination=RoleName(copy.Groups[2].Value,"fill");s.Source=RoleName(copy.Groups[1].Value,"fill");}
        else if(fill.Success){s.Destination=RoleName(fill.Groups[1].Value,"fill");s.Literal=fill.Groups[2].Value.Trim();if(s.Literal.Length==0||s.Literal.Length>160)throw new ArgumentException("固定值须为 1–160 个字符。");}
        else if(press.Success)s.Destination=RoleName(press.Groups[1].Value,"press");
        else if(scroll.Success){s.Destination=RoleName(scroll.Groups[1].Value,"scroll");s.Literal=scroll.Groups[2].Value=="上翻"?"up":"down";}
        else throw new ArgumentException("请使用带标签的指令，例如「A的城市填为上海」。");
        if(s.Destination==s.Source)throw new ArgumentException("目标不能同时是自己的转填来源。");
        return s;
    }
    static FlowStore.Edition FutureEdition(string[] lines){
        return new FlowStore.Edition{Revision=1,Saved="新页面待绑定",Steps=lines.Select(FutureStep).ToArray()};
    }
    string ParseLocal(string raw){return ResolveLine(raw,fields,true);}
    static string ResolveLine(string raw,List<FlowField> snapshot,bool allowIds){
        var t=raw.Trim();
        if(Regex.IsMatch(t,@"^[A-Z][0-9]{1,2}(?:=|<-|!| )")){
            if(!allowIds)throw new ArgumentException("下一页必须使用字段标签，不能复用上一页编号。");
            return t;
        }
        var intent=FutureEdition(new[]{t});
        var mapped=intent.Match(snapshot);
        if(mapped.Count!=intent.Keys().Length)throw new ArgumentException("目标不存在或重名，请按窗口与唯一标签定位，或在列表选择。");
        return intent.Render(mapped,snapshot)[0];
    }
    void LocalPlan(){
        if(!CanStart())return;
        try{
            if(remainder!=null){
                if(!String.IsNullOrWhiteSpace(editor.Text)){Preview();return;}
                ContinueRemaining();return;
            }
            var text=goal.Text.Trim();
            if(text.StartsWith("使用技能",StringComparison.Ordinal)){recipes.Text=text.Substring(4).Trim();LoadSkill();return;}
            string[] later;
            var here=Segments(text.Split(';','；').Select(x=>x.Trim()).ToArray(),out later);
            var visible=here.Select(ParseLocal).ToArray();
            foreach(var l in visible)FlowStep.Parse(l,fields);
            var lines=visible.Concat(later).ToArray();
            Remember();InvalidatePlan("");Edit(String.Join(Environment.NewLine,lines));mode.SelectedIndex=0;Preview();
        }catch(Exception e){notice.Text=Reason(e);}
    }
    void VoiceHint(string text){
        if(fields.Count==0||detail!=null||busy||text.Length>FlowLimits.Goal)return;
        try{
            var first=ParseLocal(text.Split(';','；')[0]);
            var action=FlowStep.Parse(first,fields);
            banner.Text="听取中 · 可能是 "+action.Dest.Caption+"，未执行";
        }catch(ArgumentException){}catch(InvalidOperationException){}
    }
}
