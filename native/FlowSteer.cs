using System;
using System.Linq;
using System.Collections.Generic;
using System.Text.RegularExpressions;

sealed partial class FlowDesk {
    static readonly Regex Redirect=new Regex(@"^(?:把|将)?(?:(?:剩下的?|剩余的?)第([一二三四五六七八九十两0-9]{1,3})步|([A-Za-z](?:窗口)?的.{1,100}?))(?:改填到|改写到|换到|改到)([A-Za-z](?:窗口)?的.{1,100})$");
    static readonly Regex Prioritize=new Regex(@"^(?:先做|先执行|优先处理)(?:剩下的?|剩余的?)第([一二三四五六七八九十两0-9]{1,3})步$");
    static bool RoutingPhrase(string phrase){return Redirect.IsMatch(phrase)||Prioritize.IsMatch(phrase);}
    internal static bool CanRoute(FlowStep step){
        return !step.NativeSource&&step.Bridge==null&&!step.Dest.Window.ColumnSet&&
            (step.Op=="fill"||step.Op=="range"||step.Op=="toggle");
    }
    static int RouteIndex(Match match,int count){
        int at=Ordinal(match.Groups[1].Value)-1;
        if(at<0||at>=count)throw new ArgumentException("按当前未派发顺序从 1 开始计数，请在「改口与回看」核对步号。");
        return at;
    }
    // Every reference names a step in the original suffix. A redirect moves
    // that write and its later readers, never a previous input or a sent step.
    internal static FlowStep[] Reroute(FlowStep[] original,string[] commands,List<FlowField> fields,out int[] order){
        if(!original.All(CanRoute)||original.Any(s=>s.Dest.Exact||s.From!=null&&s.From.Exact))throw new ArgumentException("只能调整本页普通填写、转填、勾选或滑块。不能改动表格、网页、按钮或导航顺序。");
        var map=new Dictionary<FlowField,FlowField>();var priorities=new List<int>();
        foreach(string raw in commands){
            string line=RemovePrefix(raw);var move=Prioritize.Match(line);
            if(move.Success){
                int focus=RouteIndex(move,original.Length);
                if(priorities.Contains(focus))throw new ArgumentException("同一步被重复指定优先顺序。");
                priorities.Add(focus);continue;
            }
            var redirect=Redirect.Match(line);
            if(!redirect.Success)throw new ArgumentException("请先单独调整目标或先后。修改数值、跳过步骤请在下一次改口中处理。");
            int at;
            if(redirect.Groups[1].Success)at=RouteIndex(redirect,original.Length);
            else{
                string label=RoleName(redirect.Groups[2].Value,"fill");
                var matches=Enumerable.Range(0,original.Length).Where(i=>original[i].Dest.RoleKey==label).ToArray();
                if(matches.Length!=1)throw new ArgumentException("找不到唯一的原填写目标。请说「剩下第一步改填到B的城市」。");
                at=matches[0];
            }
            var from=original[at].Dest;string target=RoleName(redirect.Groups[3].Value,from.Item.Op);
            var choices=fields.Where(f=>f.RoleKey==target).ToArray();
            if(choices.Length!=1||from.Exact||choices[0].Exact||from==choices[0])
                throw new ArgumentException("新旧目标须是本次已读取、不同且不重名的同类控件。请核对窗口和标签。");
            if(map.ContainsKey(from)||map.ContainsValue(choices[0])||original.Any(s=>s.Dest==choices[0]||s.From==choices[0]))
                throw new ArgumentException("目标在清单中已被使用。不能把两项合并或覆盖原来的转填来源。");
            if(original.Count(s=>s.Dest==from)!=1||original.Take(at+1).Any(s=>s.From==from))
                throw new ArgumentException("原字段有多次写入或先读后写，无法唯一确定后续引用。");
            map.Add(from,choices[0]);
        }
        var next=original.Select(s=>{
            FlowField dest,source=null;if(!map.TryGetValue(s.Dest,out dest))dest=s.Dest;
            if(s.From!=null&&!map.TryGetValue(s.From,out source))source=s.From;
            return FlowStep.Parse(new FlowStep{Dest=dest,From=source,Value=s.Value}.Script,fields);
        }).ToArray();
        var sorted=new List<int>();
        Action<int> add=null;
        add=i=>{
            if(sorted.Contains(i))return;
            for(int j=0;j<i;j++)if(Coupled(next[j],next[i]))add(j);
            sorted.Add(i);
        };
        foreach(int i in priorities)add(i);
        for(int i=0;i<next.Length;i++)add(i);
        order=sorted.ToArray();return sorted.Select(i=>next[i]).ToArray();
    }
    static bool OpenRoute(FlowStep[] steps,Remainder pending){
        if(steps.Length==0||pending!=null&&(pending.Unknown||pending.Collecting||pending.WebLeft!=null&&pending.WebLeft.Length>0))return false;
        var last=steps.Last();int count=steps.Length-(last.Op=="scroll"||last.Op=="tab"?1:0);
        return count>0&&steps.Take(count).All(s=>CanRoute(s)&&!s.Dest.Exact&&(s.From==null||!s.From.Exact));
    }
    internal static FlowStep[] ReviseRoute(FlowStep[] original,string[] clauses,List<FlowField> snapshot,string[] later,
            FlowStore.Carry[] guards,out int[] order){
        if(!OpenRoute(original,null))throw new ArgumentException("只能调整本页尚未派发的普通填写、转填、勾选或滑块。请先核对交接动作。");
        var last=original.Last();bool boundary=last.Op=="scroll"||last.Op=="tab";
        if(!boundary&&later.Length!=0)throw new ArgumentException("未找到原来的页签或滚动动作，请重新核对清单。");
        var body=boundary?original.Take(original.Length-1).ToArray():original;
        int[] sequence;var moved=Reroute(body,clauses,snapshot,out sequence);
        var laterKeys=new HashSet<string>(StringComparer.Ordinal);
        foreach(string line in later){
            var step=FutureStep((PageStart(line)?line.Substring(PageTag.Length):line).Trim());
            laterKeys.Add(FlowStore.RoleForMatch(step.Destination));if(step.Source!=null)laterKeys.Add(step.Source);
        }
        for(int i=0;i<moved.Length;i++){
            var from=body[sequence[i]];var to=moved[i];
            if(from.Dest!=to.Dest&&(laterKeys.Contains(from.Dest.RoleKey)||laterKeys.Contains(to.Dest.RoleKey)))
                throw new ArgumentException("后续页仍引用原目标或新目标。请保留引用关系，换页后再核对。");
            if(guards.Any(g=>g.Is(to.Dest)||g.Is(from.Dest)||g.HasRole(to.Dest.ResumeKey)||g.HasRole(from.Dest.ResumeKey)))
                throw new ArgumentException("不能覆盖已核对的前缀或交接字段。请改选其他空闲目标。");
            if(guards.Any(g=>(from.From!=null&&g.Is(from.From))!=(to.From!=null&&g.Is(to.From))))
                throw new ArgumentException("改道会改变已确认的来源，请保留原引用。");
        }
        order=boundary?sequence.Concat(new[]{body.Length}).ToArray():sequence;
        return boundary?moved.Concat(new[]{last}).ToArray():moved;
    }
    RevisionDraft RouteDraft(string[] clauses,FlowStep[] source,string[] later){
        if(!OpenRoute(source,remainder))throw new ArgumentException("有未决、网页、表格或专用动作，不能在这里改道。");
        FlowStore.Carry[] guards=remainder==null?null:remainder.Guards;
        if(SameDraft){
            using(FlowStore.Lock()){
                var t=FlowStore.Previous();
                if(t==null||FlowStore.Ref(t)!=resumeRef||t.Unresolved||t.Gather!=null||t.Batch!=null||t.State=="reviewed")
                    throw new InvalidOperationException("原任务已变化或结果未明，不能更换目标。");
                guards=t.Guards;
            }
        }
        guards=guards??new FlowStore.Carry[0];
        int[] order;var result=ReviseRoute(source,clauses,fields,later,guards,out order);
        if(result.Select(s=>s.Script).SequenceEqual(source.Select(s=>s.Script)))
            throw new ArgumentException("保持原顺序即可，转填依赖的来源必须先完成。");
        var notes=new List<string>{"新顺序（含必须先执行的来源） · 只更新未派发草稿"};
        if(guards.Length>0)notes.Add("保留 "+guards.Length+" 个已核对字段。它们可以作为来源，不会重新写入。");
        if(later.Length>0)notes.Add("本页末步和后续 "+later.Length+" 步保持原顺序；不会跨页提前派发。");
        for(int i=0;i<order.Length;i++){
            int at=order[i];var before=source[at];var step=result[i];
            notes.Add((i+1)+". 修改前"+StepPosition(at)+" · "+(before.Dest!=step.Dest?before.Dest.Caption+" → ":"")+step.Dest.Caption+
                (step.From!=null?" ← "+(before.From!=step.From?before.From.Caption+" 改为 ":"")+step.From.Caption:" · "+ChoiceText(step)));
        }
        return new RevisionDraft{After=result,Kept=order,Lines=result.Select(s=>s.Script).ToArray(),
            Description=String.Join(Environment.NewLine,notes),Routes=clauses.ToArray(),Protected=guards,Anchor=selectedPage,Earlier=source};
    }
    static Dictionary<FlowField,string> InspectRevision(RevisionDraft draft,Func<bool> live){
        CheckRanges(draft,live);if(draft.Earlier==null)return null;
        if(draft.Anchor!=null)draft.Anchor.Verify();
        var involved=draft.After.Concat(draft.Earlier).SelectMany(s=>new[]{s.Dest,s.From}).Where(f=>f!=null).Distinct().ToList();
        foreach(var g in draft.Protected){
            var f=draft.OriginalFields.SingleOrDefault(g.Is);if(f==null)throw new InvalidOperationException("前缀控件已变化，未修改余项。");
            if(!involved.Contains(f))involved.Add(f);
        }
        var actual=Comparison.Snapshot(involved,live);
        foreach(var g in draft.Protected)if(!actual.Any(x=>g.Matches(x.Key,x.Value)))throw new InvalidOperationException("前面已核对的值发生变化，未修改草稿。");
        if(draft.Anchor!=null)draft.Anchor.Verify();return actual;
    }
}

static partial class FlowStore {
    internal static string RouteTail(string expected,string[] before,string[] after,string[] routes,List<FlowField> fields,Func<bool> live){
        var t=Previous();
        if(t==null||t.Rest==null||t.Unresolved||WaitingBusiness(t)||Ref(t)!=expected||t.Gather!=null||t.State=="reviewed"||
            t.ColumnSet||(t.WaitingRows!=null&&t.WaitingRows.Length>0))
            throw new InvalidOperationException("断点已经变化或有交接依赖，未改变清单。");
        ValidateWindows(t,fields.Select(f=>f.Window));
        var old=Temporary(before,fields);
        if(!old.Deferred.SequenceEqual(t.Rest.Deferred)||old.Steps.Length!=t.Rest.Steps.Length||old.Steps.Where((s,i)=>{
            var saved=t.Rest.Steps[i];return s.Destination!=saved.Destination||s.Source!=saved.Source||s.Literal!=saved.Literal;
        }).Any())throw new InvalidOperationException("原字段、内容或次序已变化。请恢复原断点。");
        int[] order;var checkedSteps=FlowDesk.ReviseRoute(before.Take(old.Steps.Length).Select(s=>FlowStep.Parse(s,fields)).ToArray(),
            routes,fields,old.Deferred,t.Guards??new Carry[0],out order);
        if(!checkedSteps.Select(s=>s.Script).Concat(old.Deferred).SequenceEqual(after))throw new InvalidOperationException("重排结果和已确认的清单不符。");
        t.OriginalNumbers=Renumber(t.OriginalNumbers,old.Steps.Length,order);
        t.Rest=Temporary(after,fields);t.Revision=checked(t.Revision+1);
        if(!live())throw new OperationCanceledException();
        Put(Last,t,true);return Ref(t);
    }
}
