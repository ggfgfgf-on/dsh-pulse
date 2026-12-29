using System;
using System.Linq;
using System.Diagnostics;
using System.Collections.Generic;
using System.Threading.Tasks;
using System.Windows.Forms;

// A page is pinned to the original process, window and selected tab or scroll
// group state. Neither numeric control indices nor old approvals cross pages.
sealed class SelectedPage {
    readonly FlowField anchor;
    readonly string expected;
    internal readonly Surface.FlowWindow[] Windows;
    internal string Caption {get{return anchor.Caption;}}
    internal void Seal(FlowStore.Ticket t){FlowStore.SetLanding(t,anchor,expected);}
    internal bool MatchesTicket(FlowStore.Ticket t){return t.Mark(anchor.Window.Identity(anchor.Item))==t.AnchorKey&&t.Mark(expected)==t.AnchorValue;}
    internal SelectedPage(FlowStep step,List<FlowField> snapshot){
        if((step.Op!="tab"&&step.Op!="scroll")||step.After==null)throw new ArgumentException("缺少可核对的目标页签或滚动位置。");
        anchor=step.Dest;expected=step.After;
        Windows=snapshot.Select(f=>f.Window).Distinct().ToArray();
    }
    internal bool Matches(Dictionary<string,Surface> chosen){
        return (Windows.Length==chosen.Count||Windows.Length==1&&Windows[0].Area!=null)&&Windows.All(w=>chosen.ContainsKey(w.Slot)&&w.App.SameWindow(chosen[w.Slot]));
    }
    internal void Verify(){
        if(FlowField.Read(anchor.Resolve())!=expected)throw new InvalidOperationException("页签或列表位置已变化，请重新读取窗口。");
    }
    internal List<FlowField> Snapshot(Func<bool> current){
        var result=new List<FlowField>();
        foreach(var window in Windows){
            if(!current())throw new OperationCanceledException();
            var rows=window.Fresh();
            if(rows.Count==0)throw new InvalidOperationException("页面还没有可读控件。");
            if(anchor.Window==window&&FlowField.Read(window.Locate(anchor.Item,rows))!=expected)
                throw new InvalidOperationException("目标页已变化。");
            foreach(var row in rows)result.Add(new FlowField{Window=window,Item=row});
        }
        if(!current())throw new OperationCanceledException();
        return result;
    }
    internal static bool Same(List<FlowField> left,List<FlowField> right){
        return left!=null&&left.Count==right.Count&&left.Zip(right,(a,b)=>
            a.Window==b.Window&&a.Key==b.Key&&a.Item.InitiallyDisabled==b.Item.InitiallyDisabled&&a.Item.Key==b.Item.Key&&a.Item.Op==b.Item.Op&&a.Item.Label==b.Item.Label).All(v=>v);
    }
}

sealed partial class FlowDesk {
    SelectedPage selectedPage;
    const string PageTag="下一页：";
    bool scanningPage;volatile int intention;
    void NewPageLine(){
        if(!CanStart())return;
        var last=editor.Lines.LastOrDefault(l=>!String.IsNullOrWhiteSpace(l));
        if(last==null){notice.Text="先选中标签页或滚动列表，添加到步骤，再插入下一页。";return;}
        if(editor.Lines.Length>=FlowLimits.Steps||editor.Text.Length>FlowLimits.Script-24){notice.Text="当前清单已满。";return;}
        editor.Text=editor.Text.TrimEnd('\r','\n')+Environment.NewLine+PageTag;
        editor.SelectionStart=editor.TextLength;editor.Focus();editor.ScrollToCaret();
        notice.Text="输入目标标签，例如 A的城市填为上海。切换后只准备下一页的预演。";
    }
    static bool PageStart(string line){return line.StartsWith(PageTag,StringComparison.Ordinal)||line.StartsWith("下一页:",StringComparison.Ordinal);}
    internal static string[] Segments(string[] lines,out string[] deferred){
        if(lines.Length==0||lines.Length>FlowLimits.Steps)throw new ArgumentException("一次任务共 1–48 步。");
        int index=Array.FindIndex(lines,PageStart);
        if(index==0||lines.Count(PageStart)>=FlowLimits.Pages)throw new ArgumentException("先选中标签页或滚动列表，再写下一页；一次最多 16 页。");
        if(index<0){deferred=new string[0];return lines;}
        deferred=lines.Skip(index).ToArray();
        string lastOp=null;bool canImport=true;
        foreach(var raw in deferred){
            if(raw.Length>360||raw.Any(c=>Char.IsControl(c)||c==0x2028||c==0x2029))throw new ArgumentException("后续页请使用 360 字以内的单行文字，不要包含制表符。");
            string line=(PageStart(raw)?raw.Substring(PageTag.Length):raw).Trim();
            if(String.IsNullOrWhiteSpace(line)||PageStart(line)||System.Text.RegularExpressions.Regex.IsMatch(line,@"^[A-Za-z][0-9]+(?:=|<-|!| |$)"))
                throw new ArgumentException("后续页面只按唯一标签定位，请写「下一页：A的城市填为上海」，不要复用控件编号。");
            if(PageStart(raw)&&lastOp!=null&&lastOp!="tab"&&lastOp!="scroll")throw new ArgumentException("请在每个下一页标记前选中目标标签或滚动列表。");
            if(!PageStart(raw)&&(lastOp=="tab"||lastOp=="scroll"))throw new ArgumentException("每次换页后请写下一页标记。");
            if(lastOp=="press")throw new ArgumentException("按钮只能放在最后一步。");
            var destination=FutureStep(line).Destination;
            if(PageStart(raw))canImport=true;
            if(FlowStore.LinkKind(destination)!="web")canImport=false;
            else if(!canImport)throw new ArgumentException("后续页的取网页行步骤须连续放在本段开头。");
            lastOp=FlowStore.Operation(destination);
        }
        return lines.Take(index).ToArray();
    }
    static bool HasSpecialAction(string line){
        return FlowStore.LinkKind(FutureStep((PageStart(line)?line.Substring(PageTag.Length):line).Trim()).Destination)!=null;
    }
    static string[] AdvancePage(string[] lines){
        var next=lines.ToArray();if(next.Length>0)next[0]=next[0].Substring(PageTag.Length).Trim();return next;
    }
    void BindRows(List<FlowField> result){
        fields=result;target.Items.Clear();source.Items.Clear();verb.Items.Clear();literal.Clear();
        foreach(var field in result.Where(f=>!f.Column)){target.Items.Add(field);}
        if(target.Items.Count>0)target.SelectedIndex=0;
        selection.Text="共 "+target.Items.Count+" 个控件。转填从下拉框选来源。";
    }
    static void ValidatePageEnd(FlowPlan p){
        if(p.NextPage.Length>0&&p.Steps.Last().Op!="tab"&&p.Steps.Last().Op!="scroll")
            throw new ArgumentException("每段最后一步须选中标签页或滚动。例如：选中标签页A的配送；下一页：A的城市填为上海。");
        if(p.NextPage.Length>0&&p.NextPage.Sum(l=>l.Length+2)+p.Steps.Sum(s=>s.Script.Length+2)>FlowLimits.Script)throw new ArgumentException("分段草稿超过编辑器容量，请拆成两次任务。");
    }
    // The transition is read-only. It never calls ExecuteStep and never forwards
    // the last approval. Late results are ignored after Stop, edits or reselection.
    async void AfterBoundary(SelectedPage page,int rev,int generation){
        if(!Current(rev)||busy||building||generation!=bindings)return;
        bool handoff=false;scanningPage=true;building=true;var elapsed=Stopwatch.StartNew();
        Func<bool> live=()=>Current(rev)&&elapsed.ElapsedMilliseconds<2000;
        State("reading","已核对标签页或滚动位置。正在读取新页面，等两次控件一致后准备下一段。");
        try{
            List<FlowField> previous=null,current=null;bool stable=false;
            for(int round=0;round<8&&live();round++){
                await Task.Delay(round==0?150:125);
                if(!live())break;
                var pending=Task.Run(()=>page.Snapshot(live));
                var limit=Task.Delay((int)Math.Max(1,2000-elapsed.ElapsedMilliseconds));
                if(await Task.WhenAny(pending,limit)!=pending){
                    ObserveLateFailure(pending);break;
                }
                current=await pending;
                if(!live())break;
                if(SelectedPage.Same(previous,current)){stable=true;break;}
                previous=current;
            }
            if(!Current(rev)||generation!=bindings)return;
            if(!stable||!live())throw new InvalidOperationException("新页读取未稳定，未重复切页。");
            selectedPage=page;bindings++;generation=bindings;BindRows(current);mode.SelectedIndex=0;
            if(remainder==null){State("ready","已核对 "+page.Caption+"，新页面就绪，可添加下一步。");return;}
            var left=remainder;var intent=left.ByName?FutureEdition(left.Lines):left.Labels;
            if(intent==null)throw new InvalidOperationException("原目标重名，不可按旧编号恢复。请在当前页重新指定。");
            var mapping=intent.Match(current);string[] active;
            if(mapping.Count==intent.Keys().Length)active=intent.Render(mapping,current);
            else{
                scanningPage=false;
                using(var window=new SkillWindow("新页有缺失或重名字段",new[]{intent},current,Font,left.Checkpoint!=null)){
                    detail=window;
                    try{
                        if(window.ShowDialog(this)!=DialogResult.OK||window.Draft==null||!Current(rev)){
                            if(Current(rev))State("partial","已取消改绑，未执行新页步骤。点「续做剩余」重新核对。");return;
                        }
                        active=window.Draft;
                    }finally{detail=null;}
                }
            }
            if(!Current(rev)||generation!=bindings)return;
            AttachRemaining(left,active);scanningPage=false;
            handoff=true;building=false;Preview();
        }catch(Exception e){
            if(Current(rev)&&generation==bindings){
                selection.Text="自动读取已结束，未执行新页步骤。";
                State("partial",Reason(e)+(remainder==null?" 请手动重读。":" 点「续做剩余」重新核对新页。"));
            }
        }finally{scanningPage=false;if(!ended&&!handoff){building=false;Buttons();}}
    }
    static void ObserveLateFailure(Task task){task.ContinueWith(t=>{var ignored=t.Exception;},TaskContinuationOptions.OnlyOnFaulted);}
    static string[] ResolveNamedPage(string[] lines,List<FlowField> current){
        var active=lines.Select(s=>ResolveLine(s,current,false)).ToArray();
        foreach(var line in active)FlowStep.Parse(line,current);
        return active;
    }
    void AttachRemaining(Remainder pending,string[] active){
        bool retained=HasWords&&!WordTargetChanged&&pending==remainder&&pending.Binding==bindings&&pending.Intention==intention&&
            pending.Landing==null&&!pending.ByName&&active.SequenceEqual(pending.Lines);
        if(pending.Pinned){
            var before=pending.ByName?FutureEdition(pending.Lines):pending.Labels;
            if(before!=null)FlowStore.CheckRoles(before,active.Select(l=>FlowStep.Parse(l,fields)),pending.Guards);
        }
        pending.Binding=bindings;pending.Lines=active;pending.ByName=false;pending.Landing=null;
        pending.Intention=intention;
        try{pending.Labels=FlowStore.Temporary(active,fields);}catch(ArgumentException){pending.Labels=null;}
        loadedName=pending.Skill;loadedStamp=pending.Stamp;
        Edit(String.Join(Environment.NewLine,active.Concat(pending.Deferred)));mode.SelectedIndex=0;
        ConnectDraft(pending.Checkpoint);
        if(retained)wordRevision=textRevision;
    }
}
