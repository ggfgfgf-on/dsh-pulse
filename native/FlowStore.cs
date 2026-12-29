using System;
using System.IO;
using System.Text;
using System.Collections.Generic;
using System.Linq;
using System.Security.Cryptography;
using System.Web.Script.Serialization;

// Skills and opt-in remainder drafts are protected by Windows DPAPI.
// Tickets store salted comparisons; they carry no execution permission.
static partial class FlowStore {
    static readonly string Folder=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"DSH-Pulse","Flows");
    static readonly string Last=Path.Combine(Folder,"last.bin");
    static string Recipe(string name){
        if(String.IsNullOrWhiteSpace(name)||name.Length>36||name.Any(c=>!Char.IsLetterOrDigit(c)&&c!='-'&&c!='_'))
            throw new ArgumentException("名称限 1–36 个汉字、字母、数字、下划线或短横线。");
        return Path.Combine(Folder,"skill-"+name+".bin");
    }
    static byte[] Context(string path){return Encoding.UTF8.GetBytes("Pulse/flows/1/"+Path.GetFileName(path).ToUpperInvariant());}
    static void Put(string path,object record,bool overwrite){
        Directory.CreateDirectory(Folder);
        var raw=Encoding.UTF8.GetBytes(new JavaScriptSerializer().Serialize(record));
        byte[] encrypted=ProtectedData.Protect(raw,Context(path),DataProtectionScope.CurrentUser);
        if(encrypted.Length>131072)throw new InvalidOperationException("保存内容过长，请缩短固定文字或另存新技能。");
        string temp=path+"."+Guid.NewGuid().ToString("N")+".tmp";
        try{
            using(var f=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){f.Write(encrypted,0,encrypted.Length);f.Flush(true);}
            if(overwrite&&File.Exists(path))File.Replace(temp,path,null);else File.Move(temp,path);
        }finally{if(File.Exists(temp))File.Delete(temp);}
    }
    static T Load<T>(string path){
        var item=new FileInfo(path);
        if(!item.Exists||item.Length>131072||(item.Attributes&FileAttributes.ReparsePoint)!=0)throw new IOException();
        var data=ProtectedData.Unprotect(File.ReadAllBytes(path),Context(path),DataProtectionScope.CurrentUser);
        return new JavaScriptSerializer().Deserialize<T>(Encoding.UTF8.GetString(data));
    }
    // Keep the old encrypted array format: older versions can still read the current
    // steps. Only the first step carries history, and past snapshots never nest.
    internal sealed class SavedStep {
        public string Destination,Source,Literal;
        public int Revision;
        public string Saved;
        public Edition[] History;
        public string[] Deferred;
        public WebLesson Lesson;
        public SavedStep(){}
        internal SavedStep Flat(){return new SavedStep{Destination=Destination,Source=Source,Literal=Literal};}
        internal string Describe(){
            if(LinkKind(Destination)!=null)return RoleText(RoleForMatch(Destination))+"  ←  "+FlowStep.LinkCaption(LinkKind(Destination));
            return RoleText(Destination)+"  ←  "+(Source==null?(String.IsNullOrEmpty(Literal)?"点击":Literal):"从 "+RoleText(Source)+" 转填");
        }
    }
    internal sealed class Edition {
        public int Revision;
        public string Saved;
        public SavedStep[] Steps;
        public string[] Deferred=new string[0];
        public WebLesson Lesson;
        public Edition(){}
        public override string ToString(){return "第 "+Revision+" 版 · "+Saved+" · "+(Steps.Length+Deferred.Length)+" 步";}
        internal string[] Keys(){return Steps.SelectMany(s=>new[]{RoleForMatch(s.Destination),s.Source}).Where(k=>k!=null).Distinct().ToArray();}
        internal Dictionary<string,FlowField> Match(List<FlowField> fields){
            var map=new Dictionary<string,FlowField>();
            foreach(var key in Keys()){
                var matching=fields.Where(f=>FitsRole(key,f)).ToArray();
                if(matching.Length==1)map.Add(key,matching[0]);
            }
            return map;
        }
        internal string[] Render(Dictionary<string,FlowField> mapping,List<FlowField> fields){
            var seen=new HashSet<FlowField>();
            foreach(string key in Keys()){
                FlowField target;
                if(!mapping.TryGetValue(key,out target)||!fields.Contains(target)||target.Item.InvokeRole!=null&&!FixedRole(key)||target.Item.Op!=Operation(key)||FixedRole(key)&&!FitsRole(key,target))
                    throw new InvalidOperationException("有字段缺失或重名，请点「版本与改绑」手动指定。");
                if(!seen.Add(target))throw new InvalidOperationException("两个不同的原字段不能绑定到同一控件。");
            }
            var draft=new List<string>();
            foreach(var step in Steps){
                var dest=mapping[RoleForMatch(step.Destination)];var bridge=LinkKind(step.Destination);
                var line=dest.Key+(bridge!=null?FlowStep.LinkSuffix(bridge):dest.Item.Op=="press"?"!":dest.Item.Op!="fill"?" "+step.Literal:
                    step.Source==null?"="+step.Literal:(Operation(step.Source)=="cell"?"<-cell:":Operation(step.Source)=="item"?"<-row:":"<-")+mapping[step.Source].Key);
                FlowStep.Parse(line,fields);draft.Add(line);
            }
            return draft.Concat(Deferred).ToArray();
        }
    }
    internal static string Operation(string key){
        var parts=RoleForMatch(key).Split(new[]{" / "},3,StringSplitOptions.None);
        if(parts.Length!=3||!FlowLimits.Slot(parts[0])||(!(parts[1]=="cell"&&FixedRole(key))&&!ControlState.Supported(parts[1])&&!new[]{"fill","press","scroll"}.Contains(parts[1])))throw new InvalidDataException();
        return parts[1];
    }
    internal static string[] Names(){
        if(!Directory.Exists(Folder))return new string[0];
        return Directory.GetFiles(Folder,"skill-*.bin").Select(s=>Path.GetFileNameWithoutExtension(s).Substring(6)).OrderBy(s=>s).ToArray();
    }
    internal static string Stamp(string name){
        var path=Recipe(name);if(!File.Exists(path))return null;
        var info=new FileInfo(path);if(info.Length>131072||(info.Attributes&FileAttributes.ReparsePoint)!=0)throw new IOException();
        using(var h=SHA256.Create())return Convert.ToBase64String(h.ComputeHash(File.ReadAllBytes(path)));
    }
    internal static Edition[] Versions(string name){
        var steps=Load<SavedStep[]>(Recipe(name));
        if(steps==null||steps.Length<1||steps.Length>FlowLimits.Steps)throw new InvalidDataException();
        if(steps.Any(s=>s==null)||steps.Skip(1).Any(s=>s.Lesson!=null))throw new InvalidDataException();
        var head=steps[0];var history=head.History??new Edition[0];
        var latest=new Edition{Lesson=head.Lesson,Deferred=head.Deferred??new string[0],Revision=Math.Max(1,head.Revision),Saved=head.Saved??"旧版技能",Steps=steps.Select(s=>s.Flat()).ToArray()};
        var versions=new[]{latest}.Concat(history).ToArray();
        if(versions.Length>5)throw new InvalidDataException();
        for(int i=0;i<versions.Length;i++){
            var v=versions[i];
            if(v==null||v.Steps==null)throw new InvalidDataException();
            if(v.Deferred==null)v.Deferred=new string[0];
            if(v.Steps.Length+v.Deferred.Length>FlowLimits.Steps||v.Deferred.Any(l=>l==null||l.Any(Char.IsControl))||v.Steps.Any(s=>s==null||s.Deferred!=null))throw new InvalidDataException();
            if(v.Revision!=latest.Revision-i||v.Revision<1||v.Steps.Length<1||v.Steps.Length>FlowLimits.Steps||v.Steps.Any(s=>s.History!=null||s.Lesson!=null))throw new InvalidDataException();
            foreach(string key in v.Keys()){if(FixedRole(key))throw new InvalidDataException();Operation(key);}
            if(v.Lesson!=null)v.Lesson.Validate(v.Steps);
        }
        return versions;
    }
    static void CheckStamp(string name,string expected){
        if(Stamp(name)!=expected)throw new InvalidOperationException("技能已被另一窗口修改，请重新载入。");
    }
    internal static int Save(string name,FlowPlan plan,string expected){
        if(plan==null||plan.Expired||plan.Index!=0)throw new InvalidOperationException("请重新预演后再保存。");
        if(plan.Steps.Any(s=>s.NativeSource))throw new InvalidOperationException("列表或表格列转填只在原任务中使用，不能存为技能。");
        var steps=plan.Steps.Select(DescribeStep).ToArray();
        return SaveRevision(name,expected,steps,plan.NextPage,plan.Lesson);
    }
    internal static int SaveRevision(string name,string expected,SavedStep[] steps,string[] deferred,WebLesson lesson=null){
        CheckStamp(name,expected);
        var history=expected==null?new Edition[0]:Versions(name).Take(4).ToArray();
        if(steps.Length==0||steps.Length+deferred.Length>FlowLimits.Steps)throw new InvalidOperationException("请保留 1–48 个技能步骤。");
        FlowDesk.ValidateBackup(new Edition{Lesson=lesson,Steps=steps,Deferred=deferred});
        foreach(var prior in history)FlowDesk.ValidateBackup(prior);
        steps[0].Deferred=deferred.ToArray();
        steps[0].Lesson=lesson;
        steps[0].History=history;steps[0].Revision=history.Length==0?1:checked(history[0].Revision+1);
        steps[0].Saved=DateTime.UtcNow.ToString("yyyy-MM-dd HH:mm:ss")+" UTC";
        Put(Recipe(name),steps,expected!=null);return steps[0].Revision;
    }
    internal static void Remove(string name,string expected){CheckStamp(name,expected);File.Delete(Recipe(name));}
    internal static Edition Temporary(IEnumerable<string> lines,List<FlowField> fields){
        string[] later;var here=FlowDesk.Segments(lines.Where(l=>!String.IsNullOrWhiteSpace(l)).ToArray(),out later);
        var steps=here.Select(l=>FlowStep.Parse(l,fields)).ToArray();
        if(steps.Length==0||steps.Length>FlowLimits.Steps)throw new ArgumentException("草稿格式不完整，不能跨窗口恢复。");
        return new Edition{Deferred=later,Revision=1,Saved="上次草稿",Steps=steps.Select(ForResume).ToArray()};
    }
    internal static string[] Restore(string name,List<FlowField> fields){
        var latest=Versions(name)[0];return latest.Render(latest.Match(fields),fields);
    }
    // The last ticket carries a bounded, display-only timeline. It has no values,
    // permissions or selectors and is dropped when exporting to either archive.
    static string TrailLine(Ticket t){
        string kind,result;
        if(WebMove(t))kind=t.Operation=="web-open"?"网页打开":t.Operation=="web-next"?"网页下翻":"网页上翻";
        else if(t.Operation=="canvas-tap")kind=t.CanvasInput??"画面点击";
        else if(t.Operation=="grid-scroll")kind="表格向下查找";
        else if(t.Operation=="branch")kind="展开或收起";
        else if(t.Operation=="batch-draft")kind="批次草稿";
        else if(t.Business!=null)kind="业务核验";
        else if(t.DialogOwner!=null)kind="打开另存为";
        else if(t.Operation=="save-as")kind="保存新文件";
        else if(t.ColumnTransfer)kind="表格列转填";
        else if(t.RowTransfer)kind="列表行名转填";
        else if(t.WebRow!=null)kind="网页转填";
        else if(t.Operation=="fill")kind="原生填写";
        else if(t.Operation=="press")kind="仅点击";
        else kind=t.Operation=="scroll"?"原生滚动":t.Operation=="tab"?"切换页签":"控件状态";
        if(t.State=="unsent")result="未派发";
        else if(t.Business!=null)result=t.Business.Outcome=="applied"?"业务生效":t.Business.Outcome=="refused"?"业务拒绝":t.Business.Outcome=="pending"?"处理中":"业务待查";
        else if(t.TaskReview=="confirmed")result="用户已确认达成，非业务回执";
        else if(t.TaskReview=="retired")result="未确认，已结束此步";
        else if(t.State=="reviewed")result="人工核对结束，未判成功";
        else if(t.State=="skipped")result="同值跳过";
        else if(t.VisualChange)result="结果区出现变化，待核对";
        else if(t.State=="matched")result=WebMove(t)?"已双读落点":"读回相符";
        else if(t.State=="file-observed")result="文件首次双读";
        else if(IsWaitingDialog(t))result="弹窗已核对，未确认文件";
        else if(t.State=="dispatched")result="已派发，待核对";
        else result="可能已派发，待核对";
        return "第 "+t.Ordinal+" 步 · "+t.When+" · "+t.Window+" · "+kind+" · "+result+Environment.NewLine+"本机号 "+t.Run+" / "+t.Position;
    }
    static void JoinTrail(Ticket record,Ticket prior){
        if(prior==null||prior.Origin!=record.Origin)return;
        var rows=prior.Trail??new string[0];
        record.Trail=rows.Skip(Math.Max(0,rows.Length-22)).Concat(new[]{TrailLine(prior)}).ToArray();
        record.Earlier=prior.Earlier||rows.Length>22;
    }
    internal static string TrailText(Ticket t){
        string title="原任务 "+t.Origin+" · 仅当前任务最近 24 条记录";
        if(t.Earlier)title+="（更早记录已省略）";
        return title+Environment.NewLine+"打开另存和确认路径使用同一任务步号，分列本机号。"+Environment.NewLine+Environment.NewLine+
            String.Join(Environment.NewLine+Environment.NewLine,(t.Trail??new string[0]).Concat(new[]{TrailLine(t)}));
    }
    internal sealed class Ticket {
        public string[] Trail;public bool Earlier;
        public string Run,State,Window,Target,Value,Operation,When;
        public string Output,OutputProof,SavePhase;
        public string SceneAttempt,TaskReview,CanvasInput;public bool SceneExpects,VisualChange;
        public BusinessEntry Business;public string WebRow;
        public WebPin[] WaitingRows;
        public WebStage Gather;
        public string WebTarget;public int WebOffset;
        public string Origin,AnchorKey,AnchorValue;
        public string[] Pins;
        public int[] OriginalNumbers;
        public bool ExactBindings,RowTransfer,ColumnTransfer,ColumnSet;
        public BatchState Batch;
        public Carry[] Guards;public string DialogOwner,DialogKey,OpenedBy;
        internal Carry[] DuringCall;
        public int Ordinal;
        public int Position,Count,Revision;
        public Edition Rest;
        public Ticket(){}
        public string Mark(string s){using(var h=SHA256.Create())return Convert.ToBase64String(h.ComputeHash(Encoding.UTF8.GetBytes(Run+"|"+s)));}
        public bool Unresolved {get{return State=="pending"||State=="dispatched";}}
    }
    internal static IDisposable Lock(){
        Directory.CreateDirectory(Folder);
        return File.Open(Path.Combine(Folder,"active.lock"),FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None);
    }
    internal static Ticket Previous(){
        try{File.GetAttributes(Last);}catch(FileNotFoundException){return null;}catch(DirectoryNotFoundException){return null;}
        var t=Load<Ticket>(Last);
        if(t==null||String.IsNullOrEmpty(t.Run)||t.Position<1||t.Position>t.Count||t.Count>FlowLimits.Steps||
            !new[]{"pending","dispatched","file-observed","reviewed","skipped","unsent","matched"}.Contains(t.State))throw new InvalidDataException();
        if(t.Origin==null){t.Origin=t.Run;t.Ordinal=t.Position;}
        if(t.Batch!=null)t.Batch.Validate(t);
        return t;
    }
    internal static Ticket Prepare(FlowPlan plan,FlowStep s,string output=null,Ticket opening=null){
        var prev=Previous();
        if(plan.OpenRef!=null&&(output==null||opening==null||Ref(opening)!=plan.OpenRef||!HandingOff(plan,prev)))
            throw new InvalidOperationException("原另存票据无效，请核对原窗口。");
        CheckResume(plan,prev);
        if(plan.Linked!=null)CheckUnused(plan.Linked);
        ArchiveFile(prev);
        KeepReceipt(prev);
        var f=s.Dest;
        var r=new Ticket{Run=plan.RunId,When=DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"),State="pending",Window=f.Window.Slot,
            Output=output,Operation=output==null?s.Op:"save-as",Position=plan.Index+1,Count=plan.Steps.Count};
        r.SceneAttempt=plan.PartRequest??plan.SceneRequest;r.SceneExpects=plan.SceneExpects;
        if(opening!=null)r.OpenedBy=Ref(opening);
        r.Business=plan.Linked;r.WebRow=s.Bridge=="web"?plan.Input.Row:plan.WebRow;
        r.RowTransfer=s.FromRow;
        r.ColumnTransfer=s.FromColumn;r.ColumnSet=plan.Windows.Any(w=>w.ColumnSet);
        if(plan.BatchContext!=null)r.Batch=prev.Batch;
        r.DuringCall=plan.Consequences(s);
        if(s.Bridge=="save")r.DialogOwner=r.Mark(s.Dest.Window.App.Tie());
        r.Target=r.Mark(f.Window.Identity(f.Item));
        if(s.After!=null)r.Value=r.Mark(s.After);
        r.Revision=1;r.Rest=Tail(plan,plan.Index+1);
        if(r.Rest!=null)r.OriginalNumbers=plan.TailNumbers(plan.Index+1);
        if(r.Rest!=null)r.Guards=r.DuringCall;
        SealWebTail(r,plan,plan.Index+1);
        bool continuing=prev!=null&&(prev.Rest!=null||prev.Run==r.Run);
        r.Origin=continuing?prev.Origin:r.Run;r.Ordinal=continuing?prev.Ordinal+(prev.State=="unsent"?0:1):1;
        if(!continuing&&plan.ParentRun!=null){r.Origin=plan.ParentRun;r.Ordinal=plan.StartAt+plan.Index+1;}
        if(plan.Persist){
            r.ExactBindings=continuing&&prev.ExactBindings||plan.UnsentAt(plan.Index).Any(item=>item.Dest.Exact||item.From!=null&&item.From.Exact);
            r.Pins=WindowPins(r,plan.Windows);
            if(plan.page!=null)plan.page.Seal(r);
            if(r.Rest!=null&&(s.Op=="tab"||s.Op=="scroll"))SetLanding(r,s.Dest,s.After);
        }
        JoinTrail(r,prev);
        Put(Last,r,true);plan.ResumeRef=Ref(r);return r;
    }
    internal static void Finish(Ticket r,string state){
        var current=Previous();
        if(current==null||Ref(current)!=Ref(r)||current.State!=r.State)throw new IOException();
        CompleteColumn(r,state);
        r.State=state;r.Revision++;Put(Last,r,true);
    }
    internal static string Inspect(Ticket r,List<FlowField> current,Func<bool> valid){
        if(WebMove(r))return DescribeMove(r);
        string summary="操作 "+r.Run+" / "+r.Position+" · "+r.When+" · "+r.Window+" 窗口 · 第 "+r.Position+"/"+r.Count+" 步。";
        if(r.Origin!=r.Run)summary+=" 续自 "+r.Origin+" · 原序列第 "+r.Ordinal+" 步。";
        if(r.DialogOwner!=null)return summary+(r.State=="reviewed"?"已人工结束另存核对，未判定保存成功。":r.State=="unsent"?"没有派发打开另存为。":r.DialogKey==null?"未确认对话框归属，请核对原应用，不会自动重开。":"只核对了另存对话框。文件尚未确认，可点「继续另存」核对。");
        if(r.Business!=null)return BusinessText(r);
        if(r.TaskReview!=null)return summary+(r.TaskReview=="confirmed"?"已由用户在原应用确认目标达成，非独立业务回执。":"用户已结束核对，未判定成功。");
        if(r.Operation=="canvas-tap")return summary+(r.CanvasInput??"画面点击")+"。"+(r.VisualChange?"局部画面出现稳定变化；未判定业务生效。":
            r.State=="unsent"?"未派发。":r.State=="reviewed"?"已由用户结束核对，结果未推定。":"可能已派发，需在原窗口核对，不会自动重试。");
        if(r.Operation=="grid-scroll")summary+=" 表格向下查找。结果不明时请在原应用核对位置，不要重复翻动。";
        if(r.Batch!=null)summary+=" "+r.Batch.Caption+(r.Batch.Ready?" 待处理下一条。":" 本条需要核对。");
        if(r.ColumnTransfer)summary+=" 按编号转填表格列，字段相符不代表已提交。";
        if(r.RowTransfer)summary+=" 可见列表行名转填，未调用选中。";
        if(r.WebRow!=null)summary+=" 受控网页文字转填。";
        if(r.Operation=="save-as")return FileEvidence(r,valid);
        if(!r.Unresolved)return summary+(r.State=="skipped"?"原值相符，没有派发。":r.State=="unsent"?"已在派发前停止。":r.State=="matched"?"当时读回相符，不代表已提交。":"已由用户结束核对，结果未推定。");
        if(r.Value!=null&&(r.Operation=="fill"||ControlState.Supported(r.Operation))){
            var f=current.SingleOrDefault(x=>x.Window.Slot==r.Window&&r.Mark(x.Window.Identity(x.Item))==r.Target);
            if(f!=null&&r.Mark(FlowField.Read(f.Resolve()))==r.Value)return summary+"当前值相符，写入归属未确认。";
        }
        return summary+"结果未确认，请在原应用核对。没有自动重发。";
    }
}
