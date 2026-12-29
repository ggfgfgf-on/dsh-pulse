using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Text.RegularExpressions;

static partial class FlowStore {
    // Compare the unchanged original sequence under the same file lock. Only
    // reviewed values or explicitly skipped independent fields may differ.
    internal static string ReviseTail(string expected,string[] before,string[] after,int[] kept,List<FlowField> fields,Func<bool> live){
        var t=Previous();
        if(t==null||t.Unresolved||WaitingBusiness(t)||t.Rest==null||Ref(t)!=expected)throw new InvalidOperationException("原断点已变化或待核对，请重新恢复。");
        ValidateWindows(t,fields.Select(f=>f.Window));
        var old=Temporary(before,fields);var next=Temporary(after,fields);
        if(!t.Rest.Deferred.SequenceEqual(old.Deferred)||!old.Deferred.SequenceEqual(next.Deferred)||
            t.Rest.Steps.Length!=old.Steps.Length||kept.Length!=next.Steps.Length||kept.Length==0||
            !kept.SequenceEqual(kept.Distinct().OrderBy(x=>x))||kept.Any(i=>i<0||i>=old.Steps.Length))throw new InvalidOperationException("分段或顺序已变化，请重新核对断点。");
        var steps=before.Take(old.Steps.Length).Select(line=>FlowStep.Parse(line,fields)).ToArray();
        for(int i=0;i<old.Steps.Length;i++){
            var saved=t.Rest.Steps[i];var prior=old.Steps[i];int index=Array.IndexOf(kept,i);
            if(saved.Destination!=prior.Destination||saved.Source!=prior.Source||saved.Literal!=prior.Literal)
                throw new InvalidOperationException("原断点的目标或内容已变。请重新恢复后改口。");
            if(index<0){FlowDesk.AllowSkip(steps,i,old.Deferred.Length!=0);continue;}
            var revised=next.Steps[index];
            if(prior.Destination!=revised.Destination||prior.Source!=revised.Source||prior.Literal!=revised.Literal&&
                (LinkKind(prior.Destination)!=null||prior.Source!=null||!new[]{"fill","toggle","range"}.Contains(Operation(prior.Destination))))
                throw new InvalidOperationException("不允许更换转填、导航或按钮意图。");
        }
        if(kept.Length!=steps.Length&&((t.Guards!=null&&t.Guards.Length!=0)||(t.WaitingRows!=null&&t.WaitingRows.Length!=0)))
            throw new InvalidOperationException("保留的交接依赖未结束，不能跳过。");
        if(!live())throw new OperationCanceledException();
        t.OriginalNumbers=Renumber(t.OriginalNumbers,steps.Length,kept);
        t.Rest=next;t.Revision=checked(t.Revision+1);Put(Last,t,true);return Ref(t);
    }
}

sealed partial class FlowDesk {
    static readonly Regex Correction=new Regex(@"^(?:(?:不对|更正|改口)[，, ]*)?(?:把|将)?(?:(?:剩下的?|剩余的?)?第([一二三四五六七八九十两0-9]{1,3})步|(?:([A-Za-z])(?:窗口)?的)?(.{1,100}?))?(?:改成|改为|改到|换成|调到|设为)(.+)$");
    static int Ordinal(string value){
        int n;if(Int32.TryParse(value,out n))return n;
        const string digits="零一二三四五六七八九";value=value.Replace('两','二');
        if(value.Length==1&&value!="十")return digits.IndexOf(value[0]);
        var parts=value.Split('十');if(parts.Length!=2||parts.Any(x=>x.Length>1))return -1;
        int ten=parts[0]==""?1:digits.IndexOf(parts[0][0]);
        int one=parts[1]==""?0:digits.IndexOf(parts[1][0]);
        return ten<1||one<0?-1:ten*10+one;
    }
    static int CorrectionTarget(Match edit,FlowStep[] steps,List<FlowField> fields){
        if(edit.Groups[1].Success){
            int index=Ordinal(edit.Groups[1].Value)-1;
            if(index<0||index>=steps.Length)throw new ArgumentException("口述步号只按本页未派发项从一开始计数。");
            return index;
        }
        string name=edit.Groups[3].Value.Trim(),slot=edit.Groups[2].Value.ToUpperInvariant();
        var candidates=Enumerable.Range(0,steps.Length).Where(i=>Editable(steps[i])&&(slot==""||steps[i].Dest.Window.Slot==slot)&&
            (name==""||steps[i].Dest.Item.Label==name)).ToArray();
        if(candidates.Length!=1)throw new ArgumentException("未派发项中没有唯一匹配。请按剩余顺序说「剩下第一步改成南京」。");
        int found=candidates[0];var dest=steps[found].Dest;
        if(fields.Count(f=>f.RoleKey==dest.RoleKey)!=1)throw new ArgumentException("同名控件请按未派发步号明确指定，再核对位置。");
        return found;
    }
    string[] CompileUtterances(string[] words,out string[] later){
        var local=new List<FlowStep>();int mostRecent=-1;
        foreach(string part in Segments(words,out later)){
            string phrase=RemovePrefix(part);
            var refinement=RepeatChange.Match(phrase);
            if(refinement.Success){
                if(mostRecent<0||!Editable(local[mostRecent]))throw new ArgumentException("刚才的步骤不能省略目标改口。请指明一个未派发的字段。");
                local[mostRecent]=ReplaceValue(local[mostRecent],refinement.Groups[1].Value,fields);continue;
            }
            var correction=Correction.Match(phrase);
            var addRange=Regex.Match(phrase,@"^把([A-Za-z](?:窗口)?的.+?)调到(.+)$");
            if(addRange.Success){
                string key=RoleName(addRange.Groups[1].Value,"range");
                if(!local.Any(step=>step.Dest.RoleKey==key)){
                    string line="把"+addRange.Groups[1].Value+"调到"+SpokenNumber(addRange.Groups[2].Value);
                    local.Add(FlowStep.Parse(ParseLocal(line),fields));mostRecent=local.Count-1;continue;
                }
            }
            if(local.Count>0&&correction.Success){
                int at=CorrectionTarget(correction,local.ToArray(),fields);mostRecent=at;
                local[at]=ReplaceValue(local[at],correction.Groups[4].Value,fields);
            }else{
                local.Add(FlowStep.Parse(ParseLocal(phrase),fields));mostRecent=local.Count-1;
            }
        }
        if(local.Any(s=>s.Bridge!=null||s.NativeSource)||later.Any(HasSpecialAction))
            throw new ArgumentException("取列表行、表格列、网页、业务核验和打开另存为须在动作栏手动添加。听写不能新增这些操作。");
        return local.Select(s=>s.Script).ToArray();
    }
    async void UseWords(){
        if(!CanStart()||!HasWords)return;
        if(WordTargetChanged){notice.Text="听写期间任务或窗口已换，请清除旧听写并重说。";return;}
        if(LostReference(heardWords.Text)){notice.Text=gapHint;return;}
        RefreshTicket(true);if(held)return;
        try{
            var clauses=heardWords.Text.Split(';','；').Select(x=>x.Trim()).Where(x=>x.Length>0).ToArray();
            if(clauses.Length<1||clauses.Length>FlowLimits.Steps)throw new ArgumentException("请提供 1–48 个分句。");
            var pending=remainder;
            string[] current=editor.Lines.Where(x=>!String.IsNullOrWhiteSpace(x)).ToArray();
            if(pending!=null){
                if(pending.ByName||pending.Landing!=null||pending.Binding!=bindings||pending.Intention!=intention)
                    throw new InvalidOperationException("请先用「续做剩余」核对原页和未派发步骤，再改口。");
                var tail=pending.Lines.Concat(pending.Deferred).ToArray();
                if(current.Length>0&&!current.SequenceEqual(tail))throw new InvalidOperationException("左侧草稿已变，请先核对「续做剩余」。");
                current=tail;
            }
            if(current.Length==0){
                if(clauses.Any(x=>RoutingPhrase(RemovePrefix(x))))throw new ArgumentException("先载入原草稿，再调整未派发的目标和顺序。");
                if(clauses.Any(x=>SkipPhrase.IsMatch(RemovePrefix(x))))throw new ArgumentException("只有当前页存在未派发步骤时才能按余项步号跳过。");
                if(interruptedTask||busy)throw new InvalidOperationException("原清单已无可更正步骤。请清除旧听写后再开始新任务。");
                if(hasTail)throw new InvalidOperationException("请先点「恢复断点」载入未派发步骤。");
                string task=String.Join("；",clauses);
                if(clauses.Any(x=>x.StartsWith("使用技能",StringComparison.Ordinal)))throw new ArgumentException("请在技能栏选择技能，再单独载入。");
                string[] later;var lines=CompileUtterances(clauses,out later);
                if(missingClause||lines.Length!=clauses.Length-later.Length){
                    string resolved=String.Join(Environment.NewLine,lines.Concat(later));
                    if(!Confirm("核对本轮听写更正","下面是合并改口后的草稿。仅生成预演。",resolved,"采用并预演"))return;
                }
                InvalidatePlan("");mode.SelectedIndex=0;AdoptWords();
                internalEdit=true;try{goal.Text=task;}finally{internalEdit=false;}intention++;
                Edit(String.Join(Environment.NewLine,lines.Concat(later)));Preview();return;
            }
            string[] deferred;var visible=Segments(current,out deferred).Select(ParseLocal).ToArray();
            var steps=visible.Select(line=>FlowStep.Parse(line,fields)).ToArray();
            var draft=ReviseHere(clauses,steps,deferred);
            var newNumbers=FlowStore.Renumber(Enumerable.Range(0,current.Length).Select(OriginalNumber).ToArray(),steps.Length,draft.Kept);
            if(draft.Removed&&pending!=null&&pending.Pinned)throw new InvalidOperationException("已有网页来源或转填依赖，不能跳过步骤。");
            string checkpoint=pending!=null?pending.Checkpoint:SameDraft?resumeRef:null;
            if(hasTail&&(checkpoint==null||!protectDraft.Checked))throw new InvalidOperationException("原断点未与当前草稿关联。请重新恢复后更正。");
            string[] before=visible.Concat(deferred).ToArray(),after=draft.Lines.Concat(deferred).ToArray();
            string next=String.Join(Environment.NewLine,after);if(next.Length>editor.MaxLength)throw new ArgumentException("更正后超出草稿长度。请缩短文字。");
            string staged=heardWords.Text;var original=fields;
            draft.OriginalFields=original;
            if(draft.Routes==null&&OpenRoute(steps,pending)){
                draft.Earlier=steps;draft.Anchor=selectedPage;draft.Protected=pending==null?null:pending.Guards;
                if(checkpoint!=null){
                    using(FlowStore.Lock()){
                        var last=FlowStore.Previous();
                        if(last==null||FlowStore.Ref(last)!=checkpoint||last.Unresolved)throw new InvalidOperationException("原任务已变化，未修改草稿。");
                        draft.Protected=last.Guards;
                    }
                }
                if(draft.Protected==null)draft.Protected=new FlowStore.Carry[0];
                if(draft.Changed.Any(i=>draft.Protected.Any(g=>g.Is(steps[i].Dest)||g.HasRole(steps[i].Dest.ResumeKey))))
                    throw new InvalidOperationException("不能修改已核对的手填项或交接值。");
            }
            var note=checkpoint==null?"只更新当前草稿。":"同步更新此账户加密断点。";
            if(missingClause)note+="有语句未采纳，请检查差异。";
            if(pending!=null&&pending.Unknown)note+="上次未决项已排除。";
            InvalidatePlan("正在核对改口内容…",true);int rev=revision;
            Func<bool> live=()=>Current(rev)&&!WordTargetChanged&&remainder==pending&&fields==original&&staged==heardWords.Text;
            building=true;Buttons();
            try{
                if(!live())return;
                var routeState=await System.Threading.Tasks.Task.Run(()=>InspectRevision(draft,()=>Current(rev)));
                if(!live())return;
                if(!Confirm("核对未派发的改口",note+"步号按修改前的本页余项计算。已派发项不回放，确认后仅重新预演。",draft.Description,"采用并只读预演")||!live())return;
                var check=await System.Threading.Tasks.Task.Run(()=>InspectRevision(draft,()=>Current(rev)));
                if(routeState!=null&&!Comparison.Equal(routeState,check))throw new InvalidOperationException("改口期间字段值已变。请重新核对，原余项未改。");
                if(!live())return;
                using(FlowStore.Lock()){
                    var t=FlowStore.Previous();
                    if(FlowStore.WaitingBusiness(t)||t!=null&&(t.Unresolved||FlowStore.HasRemainder(t)&&checkpoint==null))throw new InvalidOperationException("上次操作状态已改变，请先核对。");
                    if(!live())return;
                    if(checkpoint!=null)checkpoint=draft.Routes==null?FlowStore.ReviseTail(checkpoint,before,after,draft.Kept,fields,live):
                        FlowStore.RouteTail(checkpoint,before,after,draft.Routes,fields,live);
                }
                ForgetBackup();RememberCorrection(pending,visible,draft.Lines,draft.Removed,draft.Routes!=null);
                if(pending!=null){
                    pending.Lines=draft.Lines;pending.Checkpoint=checkpoint;pending.Check=null;
                    pending.DisplayNumbers=newNumbers;
                    try{pending.Labels=FlowStore.Temporary(draft.Lines,fields);}catch(ArgumentException){pending.Labels=null;}
                }
                Edit(next);draftNumbers=newNumbers;ConnectDraft(checkpoint);AdoptWords();mode.SelectedIndex=0;
            }finally{building=false;if(!ended)Buttons();}
            if(Current(rev))Preview();
        }catch(Exception e){if(!ended&&!SpeechPending)notice.Text=Reason(e);}
    }
}
