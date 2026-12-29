using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows.Forms;

sealed partial class FlowDesk {
    sealed class RoleSlot {
        internal string Id,Slot,Op,Name;
        internal FlowField[] Pool,Order;
        internal FlowField Local,Remote,Chosen,Memory,Independent;
        internal bool Asked;
        internal bool Divided {get{return Chosen==null&&Local!=null&&Remote!=null&&Remote!=Local;}}
        internal string Title {get{return Slot+" · "+ControlState.Label(Op)+" · "+Name;}}
    }

    // One pairwise logistic ranker per draft. Refit from CURRENT human choices
    // so undoing a choice removes its effect. Saved hints are loaded only on request.
    sealed class RoleRanker {
        readonly Dictionary<string,double> weights=new Dictionary<string,double>(StringComparer.Ordinal);
        static string Clean(string text){
            return new string(text.Normalize(NormalizationForm.FormKC).Where(Char.IsLetterOrDigit).Select(Char.ToLowerInvariant).ToArray());
        }
        static IEnumerable<string> Grams(string text){
            for(int i=0;i<text.Length;i++){
                yield return text.Substring(i,1);
                if(i>0)yield return text.Substring(i-1,2);
            }
        }
        sealed class Features {
            internal FlowField Field;internal string[] Context;internal double Prior;
        }
        static Features Describe(string query,HashSet<string> wanted,FlowField field){
            string text=Clean(field.Item.Label);
            var all=new HashSet<string>(Grams(text),StringComparer.Ordinal);
            int common=all.Count(wanted.Contains);
            double score=4.0*common/Math.Max(1,all.Count+wanted.Count);
            if(query.Length>0&&text.Contains(query))score+=0.9;
            if(query.Length>0&&text==query)score+=4;
            var other=all.Where(x=>!wanted.Contains(x)).OrderBy(x=>x,StringComparer.Ordinal).Take(32).ToArray();
            return new Features{Field=field,Prior=score,Context=other};
        }
        double Score(Features x){
            double bias=0;
            foreach(var term in x.Context){double v;if(weights.TryGetValue(term,out v))bias+=v;}
            return x.Prior+Math.Max(-1.8,Math.Min(1.8,bias/Math.Sqrt(Math.Max(1,x.Context.Length))));
        }
        void Adjust(Features x,double amount){
            foreach(var term in x.Context){
                double prior;weights.TryGetValue(term,out prior);
                weights[term]=prior+amount/Math.Sqrt(x.Context.Length);
            }
        }
        // One assignment per window and operation. Extra zero-score columns
        // let the solver abstain instead of forcing a weak or tied match.
        static int[] Assign(double[,] score,int skipRow,int skipColumn,out double total){
            int n=score.GetLength(0),real=score.GetLength(1),m=n+real;
            var u=new double[n+1];var v=new double[m+1];var who=new int[m+1];var via=new int[m+1];
            for(int i=1;i<=n;i++){
                var used=new bool[m+1];var cost=Enumerable.Repeat(Double.PositiveInfinity,m+1).ToArray();
                who[0]=i;int col=0;
                do{
                    used[col]=true;int row=who[col],next=0;double step=Double.PositiveInfinity;
                    for(int j=1;j<=m;j++)if(!used[j]){
                        double merit=j>real?0:row-1==skipRow&&j-1==skipColumn?-100:score[row-1,j-1];
                        double delta=-merit-u[row]-v[j];
                        if(delta<cost[j]){cost[j]=delta;via[j]=col;}
                        if(cost[j]<step){step=cost[j];next=j;}
                    }
                    for(int j=0;j<=m;j++)if(used[j]){u[who[j]]+=step;v[j]-=step;}else cost[j]-=step;
                    col=next;
                }while(who[col]!=0);
                do{int last=via[col];who[col]=who[last];col=last;}while(col!=0);
            }
            total=0;var result=Enumerable.Repeat(-1,n).ToArray();
            for(int j=1;j<=real;j++)if(who[j]>0){result[who[j]-1]=j-1;total+=score[who[j]-1,j-1];}
            return result;
        }
        static void ResolveTogether(RoleSlot[] roles,Dictionary<RoleSlot,Features[]> features,RoleRanker model){
            foreach(var group in roles.Where(r=>r.Chosen==null).GroupBy(r=>r.Slot+"/"+r.Op)){
                var pending=group.ToArray();var pool=pending[0].Order;
                if(pending.Length<2)continue;
                var scores=new double[pending.Length,pool.Length];
                for(int i=0;i<pending.Length;i++){
                    var byId=features[pending[i]].ToDictionary(f=>f.Field,model.Score);
                    for(int j=0;j<pool.Length;j++)scores[i,j]=byId[pool[j]];
                }
                double best;var order=Assign(scores,-1,-1,out best);
                for(int i=0;i<pending.Length;i++){
                    var r=pending[i];int j=order[i];r.Local=null;
                    if(j<0||scores[i,j]<.15||r.Pool.Count(x=>x.Item.Label==pool[j].Item.Label)!=1)continue;
                    double alternate;Assign(scores,i,j,out alternate);
                    if(best-alternate<.09)continue;
                    r.Local=pool[j];r.Order=r.Order.OrderByDescending(f=>f==r.Local).ToArray();
                }
            }
        }
        internal static void Rank(RoleSlot[] roles){
            var chosen=new HashSet<FlowField>(roles.Where(x=>x.Chosen!=null).Select(x=>x.Chosen));
            var model=new RoleRanker();
            var features=roles.ToDictionary(r=>r,r=>{
                string name=Clean(r.Name);var terms=new HashSet<string>(Grams(name),StringComparer.Ordinal);
                return r.Pool.Select(f=>{
                    var feature=Describe(name,terms,f);if(f==r.Memory)feature.Prior+=3;return feature;
                }).ToArray();
            });
            foreach(var role in roles.Where(r=>r.Chosen!=null)){
                var items=features[role];var positive=items.Single(x=>x.Field==role.Chosen);
                var alternatives=items.Where(x=>x.Field!=role.Chosen&&!chosen.Contains(x.Field)).OrderByDescending(x=>x.Prior).Take(4).ToArray();
                foreach(var alt in alternatives){
                    double step=1.25/(1+Math.Exp(model.Score(positive)-model.Score(alt)))/alternatives.Length;
                    model.Adjust(positive,step);model.Adjust(alt,-step);
                }
            }
            foreach(var r in roles){
                var sorted=features[r].Where(x=>x.Field==r.Chosen||!chosen.Contains(x.Field)).OrderByDescending(model.Score).ToArray();
                r.Order=sorted.Select(x=>x.Field).ToArray();
                r.Local=sorted.Length>0&&model.Score(sorted[0])>0&&
                    (sorted.Length==1||model.Score(sorted[0])-model.Score(sorted[1])>0.00001)?sorted[0].Field:null;
                if(r.Remote!=null&&!r.Order.Contains(r.Remote)){r.Independent=null;r.Remote=null;r.Asked=false;}
            }
            ResolveTogether(roles,features,model);
        }
    }

    sealed class RolePlan {
        internal readonly FlowStore.Edition Draft;
        internal readonly RoleSlot[] Fields;
        internal readonly int Generation,Intent;
        internal readonly string Goal,Editor,Record;
        internal readonly List<FlowField> Snapshot;
        internal readonly SelectedPage Page;
        internal long Expires;
        internal bool Consulted;
        internal int Resolved {get{return Fields.Count(x=>x.Chosen!=null);}}
        internal int Disputes {get{return Fields.Count(x=>x.Divided);}}
        internal static string Journal(){
            using(FlowStore.Lock()){
                var ticket=FlowStore.Previous();
                if(FlowStore.WaitingBusiness(ticket)||ticket!=null&&(ticket.Unresolved||FlowStore.HasRemainder(ticket)))
                    throw new InvalidOperationException("请先处理待核对操作或原断点，不能新建协作草稿。");
                return FlowStore.Ref(ticket);
            }
        }
        internal RolePlan(FlowDesk desk){
            Record=Journal();Snapshot=desk.fields;Generation=desk.bindings;Intent=desk.intention;
            Page=desk.selectedPage;Goal=desk.goal.Text;Editor=desk.editor.Text;
            var parts=Goal.Split(';','；').Select(x=>x.Trim()).ToArray();
            if(parts.Length>FlowLimits.Steps||parts.Any(x=>x.Length==0||PageStart(x)))
                throw new ArgumentException("请写本页 1–48 步，用分号分开。例如：A的城市填为上海；把A的城市转填到B的地区。");
            Draft=FutureEdition(parts);
            if(Draft.Steps.Any(s=>FlowStore.LinkKind(s.Destination)!=null||
                  !new[]{"fill","toggle","range","item","radio"}.Contains(FlowStore.Operation(s.Destination))))
                throw new ArgumentException("协作配对只处理本页填写、转填、勾选、滑块、列表项或单选项。其他动作请用原清单。");
            Fields=Draft.Keys().Select(key=>{
                var name=key.Split(new[]{" / "},3,StringSplitOptions.None);
                if(Regex.IsMatch(name[2],@"=|<-|填为|填入|改为|改成|设为|填写|转填到|复制到|转到|调到|[\u202a-\u202e\u2066-\u2069]"))
                    throw new ArgumentException("无法区分字段名与填写内容。请拆开复合指令，或在原清单中直接选择目标。");
                var candidates=Snapshot.Where(f=>f.Window.Slot==name[0]&&f.Item.Op==name[1]&&!f.Item.InitiallyDisabled).ToArray();
                if(candidates.Length==0)throw new ArgumentException(name[0]+" 窗口没有可选的"+ControlState.Label(name[1])+"，请重读控件。");
                return new RoleSlot{Id=key,Slot=name[0],Op=name[1],Name=name[2],Pool=candidates};
            }).ToArray();
            if(Fields.GroupBy(r=>r.Slot+"/"+r.Op).Any(g=>g.Count()>g.First().Pool.Length))
                throw new ArgumentException("同窗同类字段多于可用控件。同一个字段请使用相同的叫法，或重读窗口。");
            RoleRanker.Rank(Fields);
        }
        internal bool Attached(FlowDesk desk){
            return Snapshot==desk.fields&&Page==desk.selectedPage&&Generation==desk.bindings&&Intent==desk.intention&&
                Goal==desk.goal.Text&&Editor==desk.editor.Text&&desk.remainder==null&&!desk.restoredPartial&&
                desk.resumeRef==null&&!desk.held&&!desk.hasTail&&!desk.HasWords&&!desk.SpeechPending;
        }
        internal void Check(Func<bool> live){
            if(!live()||Journal()!=Record)throw new OperationCanceledException();
            if(Page!=null)Page.Verify();
            foreach(var window in Fields.SelectMany(r=>r.Pool).Distinct().GroupBy(f=>f.Window)){
                if(!live()||!window.Key.App.EnabledNow)throw new OperationCanceledException();
                var current=window.Key.Fresh();
                foreach(var f in window){if(!live())throw new OperationCanceledException();window.Key.Locate(f.Item,current);}
                foreach(var type in window.GroupBy(f=>f.Item.Op))
                    if(current.Count(t=>t.Op==type.Key&&!t.InitiallyDisabled)!=type.Count())throw new InvalidOperationException();
            }
            if(!live()||Journal()!=Record)throw new OperationCanceledException();
        }
        internal string[] Render(){
            if(Resolved!=Fields.Length)throw new ArgumentException("还有字段未确认。");
            return Draft.Render(Fields.ToDictionary(r=>r.Id,r=>r.Chosen),Snapshot);
        }
        internal string Usage(RoleSlot role){
            return String.Join("、",Draft.Steps.Select((s,i)=>s.Source==role.Id?"第 "+(i+1)+" 步来源":
                s.Destination==role.Id?"第 "+(i+1)+" 步目标":null).Where(x=>x!=null));
        }
    }

    readonly Button pairRoles=new Button();
    RolePlan parkedRoles;
    RoleReview roleDialog;
    void ForgetRoles(){
        if(parkedRoles!=null)emit(new{kind="flow-role-clear"});
        parkedRoles=null;pairRoles.Text="协作配对";
    }
    void ExpireRoles(){
        if(parkedRoles==null)return;
        if(!parkedRoles.Attached(this)||clock.ElapsedMilliseconds>=parkedRoles.Expires){
            ForgetRoles();notice.Text="暂存的配对已过期或目标有变。请重新配对，未执行。";
        }
    }
    TaskCompletionSource<bool> roleScope;
    string scopeRequest;
    void CancelRoleScope(){
        var pending=roleScope;roleScope=null;scopeRequest=null;
        if(pending!=null)pending.TrySetCanceled();
    }
    void RoleScopeReply(Dictionary<string,object> packet){
        object id,ok;
        if(roleScope==null||!packet.TryGetValue("token",out id)||!Object.Equals(id,scopeRequest))return;
        roleScope.TrySetResult(packet.TryGetValue("ok",out ok)&&Object.Equals(ok,true));
    }
    async Task RequireRoleScope(RolePlan draft,int rev){
        if(!draft.Consulted)return;
        if(!Current(rev)||!draft.Attached(this))throw new OperationCanceledException();
        var reply=roleScope=new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        var key=scopeRequest=Guid.NewGuid().ToString("N");
        try{
            emit(new{kind="flow-role-check",token=key});
            if(await Task.WhenAny(reply.Task,Task.Delay(1800))!=reply.Task||!await reply.Task)
                throw new ArgumentException("不能确认原会话和工作区，未继承模型建议。请在原工作区重新配对。");
        }finally{if(roleScope==reply)CancelRoleScope();}
        if(!Current(rev)||!draft.Attached(this))throw new OperationCanceledException();
    }
    async Task CheckRoles(RolePlan draft,int rev,Func<bool> open=null){
        if(!Current(rev)||!draft.Attached(this))throw new OperationCanceledException();
        using(var stop=new System.Threading.CancellationTokenSource()){
            var pending=Task.Run(()=>draft.Check(()=>!stop.IsCancellationRequested&&Current(rev)&&(open==null||open())));
            if(await Task.WhenAny(pending,Task.Delay(2400))!=pending){
                stop.Cancel();
                ObserveLateFailure(pending);throw new InvalidOperationException("复核控件超时。请重新读取，未发送或采用建议。");
            }
            await pending;
        }
        if(!Current(rev)||!draft.Attached(this))throw new OperationCanceledException();
    }
    async void PairRoles(){
        if(!CanStart()||detail!=null)return;
        RefreshTicket();
        if(columnQueue!=null||HasWords||held||hasTail||remainder!=null||restoredPartial||resumeRef!=null||busy||plan!=null&&plan.Index!=0){
            notice.Text="请先处理听写、已开始的任务、待核对操作或断点。协作配对仅用于新草稿。";return;
        }
        if(String.IsNullOrWhiteSpace(goal.Text)){notice.Text="在任务描述写标签步骤，例如 A的城市填为上海；把A的城市转填到B的地区，再点「协作配对」。";goal.Focus();return;}
        ExpireRoles();var draft=parkedRoles;
        InvalidatePlan("");mode.SelectedIndex=0;int rev=revision;bool preview=false;
        building=true;Buttons();
        try{
            if(draft==null)draft=new RolePlan(this);
            State(draft.Consulted?"planning":"reading","正在复核同窗同类控件，未提交新请求。",0,0);
            await CheckRoles(draft,rev);
            await RequireRoleScope(draft,rev);
            State("planning","逐项确认字段。只有查看发送内容并明确确认后才询问主模型。");
            using(var dialog=new RoleReview(this,draft,rev)){
                detail=roleDialog=dialog;DialogResult result;
                try{result=dialog.ShowDialog(this);}finally{detail=null;roleDialog=null;emit(new{kind="flow-cut"});}
                if(!Current(rev)||!draft.Attached(this))return;
                if(result==DialogResult.Retry){
                    parkedRoles=draft;draft.Expires=clock.ElapsedMilliseconds+120000;pairRoles.Text="继续配对";
                    State("ready","已暂存 "+draft.Resolved+" / "+draft.Fields.Length+" 个配对，2 分钟内点「继续配对」。编辑、切窗、停止或开始其他任务会清除。未执行。");
                    emit(new{kind="flow-role-park",counts=new{total=draft.Fields.Length,resolved=draft.Resolved,disputed=draft.Disputes,waiting=false}});return;
                }
                if(result!=DialogResult.OK){State("ready","已放弃本次配对，原草稿保留。");return;}
            }
            await CheckRoles(draft,rev);
            await RequireRoleScope(draft,rev);
            string text=String.Join(Environment.NewLine,draft.Render());
            if(text.Length>editor.MaxLength)throw new ArgumentException("草稿过长，请拆成两次配对。");
            Remember();loadedName=loadedStamp=null;correctionVersion=null;pendingRoute=null;
            Edit(text);preview=true;
        }catch(Exception e){
            if(Current(rev))State("stopped",e is ArgumentException?Reason(e):"窗口、页签、控件或原任务已变化，不能接续。请检查并重新读取控件。");
        }finally{building=false;if(!ended)Buttons();}
        if(preview&&Current(rev))Preview();
    }
}
