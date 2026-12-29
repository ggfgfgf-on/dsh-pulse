using System;
using System.Globalization;
using System.Linq;
using System.Collections.Generic;
using System.Text.RegularExpressions;

sealed partial class FlowDesk {
    static int RequireRemainingIndex(string phrase,Match match,int count){
        if(!Regex.IsMatch(phrase,@"^(?:(?:不对|更正|改口)[，, ]*)?(?:把|将|跳过|去掉|取消)?(?:剩下的?|剩余的?)第[一二三四五六七八九十两0-9]{1,3}步"))
            throw new ArgumentException("为避免把原步骤号当作余项号，请明确说「剩下第几步」，或点「改口与回看」选择。");
        int at=Ordinal(match.Groups[1].Value)-1;
        if(at<0||at>=count)throw new ArgumentException("余项号从当前页未派发项的 1 开始，请在「改口与回看」核对。");
        return at;
    }
    // Display numbers identify the original instructions, not the operation journal ordinal.
    int[] draftNumbers;
    int OriginalNumber(int at){
        var map=remainder==null?draftNumbers:remainder.DisplayNumbers;
        if(map!=null&&at>=0&&at<map.Length)return map[at];
        return (remainder!=null?remainder.Completed:restoredPartial?restoredOffset:0)+at+1;
    }
    string StepPosition(int at){return "余项 "+(at+1)+" / 原 "+OriginalNumber(at);}
    bool restoredPartial;int restoredOffset;
    static readonly Regex SkipPhrase=new Regex(@"^(?:跳过|去掉|取消)(?:剩下的?|剩余的?)?第([一二三四五六七八九十两0-9]{1,3})步$");
    static readonly Regex RepeatChange=new Regex(@"^(?:不对|更正|改口)[，, ]*(?:改成|改为|换成|调到|设为)(.+)$");
    static readonly Regex SwitchChange=new Regex(@"^(勾选|取消勾选|不勾选)(.+)$");
    static readonly Regex StopLead=new Regex(@"^(?:先停一下|先别动|暂停|停止|停一下|停)[，。 ,、：:]*(.+)$");
    static string RemovePrefix(string phrase){
        string line=phrase.Trim();
        var pause=StopLead.Match(line);if(pause.Success)line=pause.Groups[1].Value;
        return Regex.Replace(line,@"^(?:然后|接着)[，, ]*","").Trim();
    }
    static bool RevisionPhrase(string phrase){
        string line=RemovePrefix(phrase);
        return RoutingPhrase(line)||SkipPhrase.IsMatch(line)||SwitchChange.IsMatch(line)||Correction.IsMatch(line);
    }
    static bool Editable(FlowStep s){
        return s.Bridge==null&&s.From==null&&(s.Op=="fill"||s.Op=="toggle"||s.Op=="range");
    }
    static string ChoiceText(FlowStep step){
        if(!Editable(step))return step.Action;
        if(step.Op=="toggle")return step.Value=="on"?"勾选":"取消勾选";
        return step.Op=="range"?step.Value.Substring(4):"「"+step.Value+"」";
    }
    static string SpokenNumber(string number){
        number=number.Trim().Normalize(System.Text.NormalizationForm.FormKC);
        if(Regex.IsMatch(number,@"^-?[0-9]{1,9}(?:[.][0-9]{1,6})?$"))return number;
        bool signed=number.StartsWith("负",StringComparison.Ordinal);if(signed)number=number.Substring(1);
        var parts=number.Replace('两','二').Replace('〇','零').Split('点');
        if(parts.Length>2||parts[0].Length==0||parts[0].Length>9||parts.Length==2&&(parts[1].Length==0||parts[1].Length>6))throw new ArgumentException("滑块只接受明确数值，例如四十或 40.5。");
        const string digits="零一二三四五六七八九";
        int total=0,next=-1,priorUnit=10000;bool empty=false;
        foreach(char c in parts[0]){
            int d=digits.IndexOf(c);
            if(d>=0){
                if(next>=0||empty&&d==0)throw new ArgumentException("数值读法不明确。请直接输入数字。");
                if(d==0&&parts[0].Length>1){if(priorUnit==10000||priorUnit<=10)throw new ArgumentException("请核对零的位置。");empty=true;continue;}
                next=d;continue;
            }
            int unit=c=='千'?1000:c=='百'?100:c=='十'?10:0;
            if(unit==10&&next<0&&priorUnit==10000)next=1;
            if(unit==0||unit>=priorUnit||next<=0||priorUnit<10000&&(empty?unit*10>=priorUnit:unit*10!=priorUnit))
                throw new ArgumentException("滑块数字有歧义，请输入明确数值。");
            total+=unit*next;next=-1;priorUnit=unit;empty=false;
        }
        if(empty&&next<0||next>=0&&priorUnit>10&&priorUnit<10000&&!empty)throw new ArgumentException("请用完整数值，例如一百二十或 120。");
        string value=(signed?"-":"")+(total+Math.Max(0,next)).ToString(CultureInfo.InvariantCulture);
        if(parts.Length==2){
            value+=".";foreach(char c in parts[1]){int d=digits.IndexOf(c);if(d<0)throw new ArgumentException("小数请按位说出，或直接输入数字。");value+=d.ToString(CultureInfo.InvariantCulture);}
        }
        return value;
    }
    static FlowStep ReplaceValue(FlowStep step,string desired,List<FlowField> controls){
        if(!Editable(step))throw new ArgumentException("仅可修改未派发的固定文字、勾选状态和滑块数值。网页行、转填、按钮或换页不能改口替换。");
        string value=desired.Trim(),suffix;
        if(step.Op=="fill")suffix="="+value;
        else if(step.Op=="toggle"){
            if(new[]{"选中","勾选","打开","开启","开"}.Contains(value))suffix=" on";
            else if(new[]{"不勾选","未勾选","取消勾选","关闭","关"}.Contains(value))suffix=" off";
            else throw new ArgumentException("复选框请明确说勾选或取消勾选，不支持只说切换。");
        }else suffix=" set "+SpokenNumber(value);
        return FlowStep.Parse(step.Dest.Key+suffix,controls);
    }
    static bool DependsOn(FlowStep[] steps,int at,int following){
        var changed=new HashSet<FlowField>{steps[at].Dest};
        for(int j=at+1;j<=following;j++){
            var step=steps[j];bool receives=step.From!=null&&changed.Contains(step.From);
            if(j==following)return receives;
            if(receives)changed.Add(step.Dest);else changed.Remove(step.Dest);
        }
        return false;
    }
    internal static void AllowSkip(FlowStep[] steps,int at,bool later){
        if(at<0||at>=steps.Length||!Editable(steps[at]))throw new ArgumentException("只能按余项步号跳过独立的固定文字、勾选或滑块步骤。");
        if(later||steps.Any(s=>s.Bridge!=null||s.Op=="tab"||s.Op=="scroll"||s.Op=="press"))
            throw new ArgumentException("这份清单含交接、按钮、滚动或后续页面，无法确认省略后果。请保留该步或重新规划。");
        if(steps.Where((s,i)=>i!=at).Any(s=>s.Dest==steps[at].Dest||s.From==steps[at].Dest))
            throw new ArgumentException("这一步被转填引用或同一目标重复使用，不能单独跳过。");
    }
    sealed class RevisionDraft {
        internal FlowStep[] After;internal int[] Kept;internal string[] Lines;internal string Description;
        internal string[] Routes;
        internal FlowStore.Carry[] Protected;internal SelectedPage Anchor;
        internal FlowStep[] Earlier;internal List<FlowField> OriginalFields;
        internal readonly HashSet<int> Changed=new HashSet<int>();
        internal bool Removed;
    }
    RevisionDraft ReviseHere(string[] clauses,FlowStep[] source,string[] deferred){
        bool later=deferred.Length>0;
        if(clauses.Any(s=>RoutingPhrase(RemovePrefix(s))))return RouteDraft(clauses,source,deferred);
        var draft=new RevisionDraft();var states=source.ToArray();
        var removed=new HashSet<int>();var changes=new List<string>();int previous=-1;
        foreach(string raw in clauses){
            string phrase=RemovePrefix(raw);int index;
            var skip=SkipPhrase.Match(phrase);
            if(skip.Success){
                index=RequireRemainingIndex(phrase,skip,source.Length);AllowSkip(source,index,later);
                if(!draft.Changed.Add(index))throw new ArgumentException("同一个步骤不能同时修改和跳过，请核对听写。");
                removed.Add(index);previous=-1;continue;
            }
            var follow=RepeatChange.Match(phrase);var toggle=SwitchChange.Match(phrase);
            bool refine=follow.Success&&previous>=0;string value;
            if(follow.Success&&!refine)throw new ArgumentException("没有紧邻的更正对象。请重说字段名或余项号。");
            if(refine){index=previous;value=follow.Groups[1].Value;}
            else{
                if(toggle.Success)phrase=toggle.Groups[2].Value+"改成"+toggle.Groups[1].Value;
                var match=Correction.Match(phrase);
                if(!match.Success)throw new ArgumentException("请说「把城市改成南京」「取消勾选A的提醒」「把音量调到四十」或「跳过剩下第二步」。");
                index=match.Groups[1].Success?RequireRemainingIndex(phrase,match,source.Length):CorrectionTarget(match,source,fields);value=match.Groups[4].Value;
            }
            if(toggle.Success&&source[index].Op!="toggle")throw new ArgumentException("勾选命令只能指向复选框。");
            if(removed.Contains(index)||!draft.Changed.Add(index)&&!refine)throw new ArgumentException("同一步有多个不一致的要求。要更正刚才的值，请接着说「不对，改成…」。");
            states[index]=ReplaceValue(source[index],value,fields);previous=index;
        }
        draft.Removed=removed.Count!=0;
        draft.Kept=Enumerable.Range(0,states.Length).Where(i=>!removed.Contains(i)).ToArray();
        if(draft.Kept.Length==0)throw new ArgumentException("不能把全部步骤改为空。请用「清空步骤」，有断点时另行核对。");
        draft.After=draft.Kept.Select(i=>states[i]).ToArray();draft.Lines=draft.After.Select(s=>s.Script).ToArray();
        foreach(int i in draft.Changed.OrderBy(x=>x)){
            var step=source[i];
            if(!removed.Contains(i)&&step.Script==states[i].Script)continue;
            changes.Add(StepPosition(i)+" · "+step.Dest.Caption+"："+ChoiceText(step)+" → "+(removed.Contains(i)?"本次跳过（未派发）":ChoiceText(states[i])));
            for(int j=i+1;j<source.Length;j++)if(DependsOn(source,i,j))changes.Add("  影响转填 → "+StepPosition(j)+" · "+source[j].Dest.Caption);
        }
        if(changes.Count==0)throw new InvalidOperationException("改口与原清单相同。请清除听写或重新修改。");
        changes.Add("");changes.Add("更正后的本页 · "+draft.Lines.Length+" 步（未执行）");
        changes.AddRange(draft.After.Select((s,i)=>(i+1)+". "+s.Dest.Caption+" · "+ChoiceText(s)));
        draft.Description=String.Join(Environment.NewLine,changes);return draft;
    }
    static void CheckRanges(RevisionDraft draft,Func<bool> live){
        foreach(var step in draft.After.Where(s=>s.Op=="range")){
            if(!live())throw new OperationCanceledException();
            step.Before=FlowField.Read(step.Dest.Resolve());ControlState.Predict(step);
        }
    }
    // Only a reviewed tail whose exact original role/value sequence remains the
    // suffix of the current skill may be merged back into that complete version.
    sealed class SkillRevision {
        internal Remainder Owner;internal string[] Before,After;internal int Binding,Intent;internal string Name,Stamp;
        internal bool Routed;
    }
    SkillRevision correctionVersion;
    void RememberCorrection(Remainder original,string[] prior,string[] revised,bool removal,bool routed){
        if(original==null||original.Skill==null||original.Stamp==null||original.Binding!=bindings||original.Intention!=intention||removal){correctionVersion=null;return;}
        var previous=correctionVersion;
        if(previous!=null&&previous.Owner==original&&previous.Binding==bindings&&previous.Intent==intention&&previous.After.SequenceEqual(prior)){prior=previous.Before;routed|=previous.Routed;}
        correctionVersion=new SkillRevision{Owner=original,Routed=routed,Before=prior.ToArray(),After=revised.ToArray(),Name=original.Skill,Stamp=original.Stamp,Binding=bindings,Intent=intention};
    }
    static bool SameStep(FlowStore.SavedStep a,FlowStore.SavedStep b){
        return a.Source==b.Source&&a.Destination==b.Destination&&(a.Literal??"")==(b.Literal??"");
    }
    bool SaveCorrectedSuffix(string name,FlowPlan p,string stamp){
        var c=correctionVersion;var tail=remainder;
        if(restoredPartial||c==null||tail==null||c.Owner!=tail||c.Name!=tail.Skill||stamp!=c.Stamp||c.Binding!=bindings||c.Intent!=intention||
            !c.After.SequenceEqual(p.Steps.Select(s=>s.Script))||!p.NextPage.SequenceEqual(tail.Deferred))return false;
        var history=FlowStore.Versions(name);var old=history[0];int size=c.Before.Length;
        var prior=c.Before.Select(line=>FlowStore.DescribeStep(FlowStep.Parse(line,fields))).ToArray();
        var updated=p.Steps.Select(FlowStore.DescribeStep).ToArray();
        if(size!=updated.Length||size==0||!c.Routed&&prior.Where((s,i)=>s.Destination!=updated[i].Destination||s.Source!=updated[i].Source).Any())return false;
        var first=old.Steps.Select(s=>s.Flat()).ToArray();var future=old.Deferred.ToArray();
        int end=old.Steps.Length+old.Deferred.Length-tail.Deferred.Length,start=end-size;
        if(start<0||tail.Deferred.Length>old.Deferred.Length||!old.Deferred.Skip(old.Deferred.Length-tail.Deferred.Length).SequenceEqual(tail.Deferred))return false;
        if(c.Routed){
            if(tail.Unknown||old.Lesson!=null||!OpenRoute(p.Steps.ToArray(),tail))
                throw new InvalidOperationException("有未决步骤、网页提示或不可改道的动作，请另存新名称。");
            var all=first.Concat(future.Select(line=>FutureStep(PageStart(line)?line.Substring(PageTag.Length):line))).ToArray();
            var changed=new HashSet<string>(updated.Select(s=>s.Destination));
            changed.SymmetricExceptWith(prior.Select(s=>s.Destination));
            if(all.Take(start).Concat(all.Skip(end)).Any(s=>changed.Contains(FlowStore.RoleForMatch(s.Destination))||s.Source!=null&&changed.Contains(s.Source)))
                throw new InvalidOperationException("改道涉及前面或后续页引用的字段，请保留原技能或另存新名称。");
            if(tail.Completed!=start||!prior.Select((s,i)=>SameStep(s,all[start+i])).All(ok=>ok))
                throw new InvalidOperationException("原技能对应段或进度已变化，请重新载入。未覆盖完整技能。");
            if(!CanRoute(p.Steps.Last())&&!SameStep(prior.Last(),updated.Last()))
                throw new InvalidOperationException("原切页或滚动动作不符，不能替换。");
        }
        if(end==first.Length){
            if(!prior.Select((s,i)=>SameStep(s,first[start+i])).All(x=>x))return false;
            Array.Copy(updated,0,first,start,size);
        }else{
            int offset=start-first.Length;if(offset<0||offset+size>future.Length)return false;
            for(int i=0;i<size;i++){
                string line=future[offset+i];bool boundary=PageStart(line);
                if(i>0&&boundary||!SameStep(FutureStep(boundary?line.Substring(PageTag.Length):line),prior[i]))return false;
                future[offset+i]=(boundary?PageTag:"")+LabelStep(p.Steps[i]);
            }
        }
        var diff=prior.Select((s,i)=>SameStep(s,updated[i])?null:"原技能第 "+(start+i+1)+" 步："+s.Describe()+" → "+updated[i].Describe()).Where(x=>x!=null).ToArray();
        if(diff.Length==0)throw new InvalidOperationException("本次更正与技能原值相同。");
        int rev=revision;
        if(!Confirm("保存改口 · "+name,(c.Routed?"更新已核对的目标、转填关系和顺序。":"只替换核对过的值。")+"保留原技能前 "+start+" 步及后续页，不重放。固定文字也会保存。",Eviction(history)+String.Join(Environment.NewLine,diff),"保存完整新版本"))return true;
        if(!Current(rev)||plan!=p||p.Expired||p.Index!=0||tail!=remainder||c!=correctionVersion||HasWords)throw new InvalidOperationException("预演已改变，未更新技能。");
        int version;using(FlowStore.Lock()){
            if(!Current(rev))throw new OperationCanceledException();
            version=FlowStore.SaveRevision(name,stamp,first,future,old.Lesson);tail.Stamp=loadedStamp=FlowStore.Stamp(name);
        }
        correctionVersion=null;notice.Text="已保存完整技能第 "+version+" 版。没有重新执行前面的步骤。";return true;
    }
}
