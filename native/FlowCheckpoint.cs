using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Windows.Forms;

static partial class FlowStore {
    // Four isolated slots per workspace. The first keeps the original file identity.
    // Mutation and the first dispatch share the same inter-process lock.
    internal sealed class Graph {
        public string scope,generation,digest,payload,summary,reserved,reservedStep,settled;
        public int serial;
        public Graph(){}
        internal void Validate(bool preview=false){
            Guid attempt;
            if(!Regex.IsMatch(scope??"",@"\A[0-9a-f]{64}\z")||!Regex.IsMatch(digest??"",@"\A[0-9a-f]{64}\z")||
               !(preview&&generation=="")&&!Regex.IsMatch(generation??"",@"\A[0-9a-f]{32}\z")||serial<0||
               String.IsNullOrWhiteSpace(payload)||Encoding.UTF8.GetByteCount(payload)>42000||
               String.IsNullOrEmpty(summary)||summary.Length>10000||
               reserved!=""&&(!Guid.TryParseExact(reserved,"D",out attempt)||!Regex.IsMatch(reservedStep??"",@"\A[A-Za-z][A-Za-z0-9_-]{0,31}\z"))||
               reserved==""&&reservedStep!=""||settled!=""&&!Guid.TryParseExact(settled,"D",out attempt))throw new InvalidDataException();
        }
        internal string Details(){
            if(!payload.StartsWith("pz1:",StringComparison.Ordinal))return payload;
            using(var source=new MemoryStream(Convert.FromBase64String(payload.Substring(4))))
            using(var zip=new System.IO.Compression.DeflateStream(source,System.IO.Compression.CompressionMode.Decompress))
            using(var bytes=new MemoryStream()){
                byte[] buffer=new byte[8192];int n;
                while((n=zip.Read(buffer,0,buffer.Length))>0){
                    if(bytes.Length+n>262144)throw new InvalidDataException("断点展开过长，未移交。");
                    bytes.Write(buffer,0,n);
                }
                return new UTF8Encoding(false,true).GetString(bytes.ToArray());
            }
        }
        internal string Describe(){
            return summary+Environment.NewLine+"任务名称、条件和原始详情可能含私人信息。";
        }
    }
    internal sealed class NavigationMemory {
        public string Scope,Payload;public int Count;public NavigationMemory(){}
        internal void Check(string scope){
            if(Scope!=scope||Count<1||Count>256||String.IsNullOrEmpty(Payload)||Payload.Length>34000)throw new InvalidDataException();
        }
    }
    static string MemoryFile(string scope){
        if(!Regex.IsMatch(scope??"",@"\A[0-9a-f]{64}\z"))throw new InvalidDataException();
        return Path.Combine(Folder,"navigation-"+scope+".bin");
    }
    internal static string MemoryVersion(string scope){return FileVersion(MemoryFile(scope));}
    internal static NavigationMemory ReadMemory(string scope){
        var data=Load<NavigationMemory>(MemoryFile(scope));data.Check(scope);return data;
    }
    internal static void ChangeMemory(string scope,string expected,NavigationMemory next){
        if(MemoryVersion(scope)!=expected)throw new InvalidOperationException("任务经验已变化，请重新核对。");
        if(next==null){if(expected!="-")File.Delete(MemoryFile(scope));return;}
        next.Check(scope);Put(MemoryFile(scope),next,true);
    }
    static string GraphFile(string scope){
        if(!Regex.IsMatch(scope??"",@"\A[0-9a-f]{64}\z"))throw new InvalidDataException();
        return Path.Combine(Folder,"task-"+scope+".bin");
    }
    internal static Graph InspectGraph(string scope){
        string file=GraphFile(scope);if(FileVersion(file)=="-")return null;
        var row=Load<Graph>(file);row.Validate();if(row.scope!=scope)throw new InvalidDataException();return row;
    }
    internal static Graph DecodeGraph(string raw,bool preview=false){
        var row=new JavaScriptSerializer{MaxJsonLength=128000,RecursionLimit=8}.Deserialize<Graph>(raw);
        row.Validate(preview);return row;
    }
    static void Unchanged(string scope,Graph expected){
        var found=InspectGraph(scope);
        if(found==null?expected!=null:expected==null||found.generation!=expected.generation||found.serial!=expected.serial||found.digest!=expected.digest)
            throw new InvalidOperationException("断点在核对期间已更新，请重开本机数据。 ");
    }
    // Confirm under the same inter-process lock, before acknowledging a write.
    internal sealed class GraphWriteUncertain : IOException {
        internal GraphWriteUncertain(Exception e):base("断点已写入但未能回读。请重新检查当前归属，勿重复派发。",e){}
    }
    static void CommitGraph(Graph row){
        row.Validate();Put(GraphFile(row.scope),row,true);
        try{
            var saved=InspectGraph(row.scope);
            if(saved==null||saved.generation!=row.generation||saved.serial!=row.serial||saved.digest!=row.digest||
               saved.reserved!=row.reserved||saved.reservedStep!=row.reservedStep||saved.settled!=row.settled||
               saved.payload!=row.payload||saved.summary!=row.summary)throw new InvalidDataException();
        }catch(Exception e){throw new GraphWriteUncertain(e);}
    }
    internal static void ReplaceGraph(string scope,Graph expected,Graph next){
        Unchanged(scope,expected);
        if(next==null){File.Delete(GraphFile(scope));return;}
        if(scope!=next.scope)throw new InvalidDataException();CommitGraph(next);
    }
    internal static void AdvanceGraph(Graph row,string attempt){
        var previous=InspectGraph(row.scope);
        if(previous==null||row.generation!=previous.generation||row.serial<=previous.serial||row.reserved!=attempt||
           previous.reserved!=""&&(row.settled!=previous.reserved||attempt==previous.reserved))
            throw new InvalidOperationException("断点已移交、丢失或上次操作未核对。未派发新动作。 ");
        CommitGraph(row);
    }
    internal static Graph Journal(Dictionary<string,object> response,string attempt){
        object data;if(!response.TryGetValue("journal",out data))throw new InvalidDataException();
        if(data==null)return null;
        var row=DecodeGraph((string)data);if(row.reserved!=attempt)throw new InvalidDataException();return row;
    }
}

sealed partial class FlowDesk {
    void StoreGraph(Dictionary<string,object> packet){
        FlowStore.Graph row=null;bool ok=false;
        try{
            row=FlowStore.DecodeGraph(SceneText(packet,"journal"));
            using(FlowStore.Lock())FlowStore.AdvanceGraph(row,"");ok=true;
        }catch(FlowStore.GraphWriteUncertain ex){notice.Text=ex.Message;}
        catch{notice.Text="任务断点未更新。请先结束共享，在「本机数据 → 通用任务断点与经验」重新核对。";}
        if(row!=null)GraphReceipt(row,ok);
    }
    void GraphReceipt(FlowStore.Graph row,bool ok){
        emit(new{kind="flow-scene-stored",id="local",generation=row.generation,serial=row.serial,outcome=ok?"confirmed":"retired"});
    }
    async Task NavigationData(int rev,string scope,string op){
        string stamp;using(FlowStore.Lock())stamp=FlowStore.MemoryVersion(scope);
        const string note="保存入口、控件与转填来源的组合摘要、导航次数、动作反馈计数和耗时、更新时间、状态及转填步骤、依赖、窗口对应关系和核对轮数。不会保存填入的值。摘要可能被猜出。30 天后不再使用。只提供建议，不授予操作权限。";
        if(op=="memory-clear"){
            if(!Confirm("清除任务经验","清除本工作区的任务经验？","将删除此账户的加密副本并清空当前插件中这个工作区的统计、状态和转填草稿。不影响任务断点、技能或操作记录。","清除经验")||!Current(rev))return;
            var reply=await Exchange(rev,new{action="task-memory-clear",scope},"未能清空会话经验，本机副本仍保留。");
            if((string)reply["scope"]!=scope||!true.Equals(reply["cleared"]))throw new InvalidDataException();
            using(FlowStore.Lock())FlowStore.ChangeMemory(scope,stamp,null);
            notice.Text="已清除本工作区的任务经验。";return;
        }
        if(op.StartsWith("memory-forget-")){
            if(stamp=="-"){notice.Text="没有已保存的经验。清空会话内统计可选「清除全部工作区经验」。";return;}
            string section=op.Substring("memory-forget-".Length);
            string kind=section=="routes"?"导航统计":section=="effects"?"动作反馈统计":"状态和转填草稿";
            FlowStore.NavigationMemory saved;using(FlowStore.Lock())saved=FlowStore.ReadMemory(scope);
            if(!Confirm("选择性遗忘","清除本工作区的"+kind+"？","从当前插件和本机加密副本中清除此类经验，其他未过期的类别保留。已产生的会话记录不变。","清除这一类")||!Current(rev))return;
            var updated=await Exchange(rev,new{action="task-memory-filter",scope,section,payload=saved.Payload},"经验正在使用或内容不可读，本机副本未改变。");
            if((string)updated["scope"]!=scope||!true.Equals(updated["cleared"]))throw new InvalidDataException();
            int kept=(int)updated["count"];
            using(FlowStore.Lock())FlowStore.ChangeMemory(scope,stamp,kept==0?null:new FlowStore.NavigationMemory{Scope=scope,Count=kept,Payload=LinkText(updated,"payload",34000)});
            notice.Text="已清除"+kind+"，本机还保留 "+kept+" 条经验。";return;
        }
        if(op=="memory-save"){
            var draft=await Exchange(rev,new{action="task-memory-preview",scope},"请先核对未决动作并结束共享，再保存经验。");
            if((string)draft["scope"]!=scope)throw new InvalidDataException();
            int count=(int)draft["count"];
            if(count==0){notice.Text="暂时没有可保存的经验。请先在会话中观察并核对探路或状态操作组的读数。";return;}
            var data=new FlowStore.NavigationMemory{Scope=scope,Payload=LinkText(draft,"payload",34000),Count=count};
            int omitted=(int)draft["omitted"];
            string capacityNote=omitted>0?"按类别保留最近记录。有 "+omitted+" 条超出本机容量，未写入本次副本。"+Environment.NewLine:"";
            if(!Confirm("保存任务经验","加密保存 "+count+" 条经验（含 "+draft["drafts"]+" 份状态和转填草稿、"+draft["effects"]+" 条动作反馈）？",capacityNote+note+(stamp=="-"?"":" 将替换此前副本，不合并两份记录。"),stamp=="-"?"保存经验":"替换副本")||!Current(rev))return;
            using(FlowStore.Lock())FlowStore.ChangeMemory(scope,stamp,data);
            notice.Text="已加密保存 "+count+" 条经验。新任务前选择「载入经验」才会使用。";return;
        }
        if(stamp=="-"){notice.Text="本工作区没有已保存的任务经验。";return;}
        FlowStore.NavigationMemory row;using(FlowStore.Lock())row=FlowStore.ReadMemory(scope);
        if(!Confirm("载入任务经验","把本机的 "+row.Count+" 条经验提供给本次会话？",note+" 请在新任务开始前载入。会话可能看到匹配结果及次数。","载入经验")||!Current(rev))return;
        using(FlowStore.Lock())if(FlowStore.MemoryVersion(scope)!=stamp)throw new InvalidOperationException("副本已变化，请重新核对。");
        var loaded=await Exchange(rev,new{action="task-memory-load",scope,payload=row.Payload},"请在空任务中载入，或检查本机经验是否已过期。");
        if((string)loaded["scope"]!=scope)throw new InvalidDataException();
        notice.Text="已载入 "+loaded["count"]+" 条有效经验。现在可以共享控件并起草任务。";
    }
    async void GraphMenu(Button anchor){
        if(!linked||!CanStart(false))return;
        if(sharedScene!=null){notice.Text="请先结束模型共享，再打开通用任务断点。";return;}
        int rev=revision;building=true;Buttons();var labels=new List<string>();int activeSlot=0;
        try{
            var status=await Exchange(rev,new{action="task-scope"},"无法读取通用任务状态。");
            activeSlot=(int)status["activeSlot"];
            var slots=new[]{LinkText(status,"scope",64)}.Concat(LinkText(status,"other",194).Split(',')).ToArray();
            if(slots.Length!=4)throw new InvalidDataException();
            using(FlowStore.Lock())foreach(string key in slots){
                try{
                    var row=FlowStore.InspectGraph(key);
                    labels.Add(row==null?"空位":row.reserved!=""?"待核对原号":"已保存");
                }catch{labels.Add("无法读取");}
            }
        }catch{if(Current(rev))notice.Text="无法读取断点，请检查本地记录和工作区。";return;}
        finally{building=false;if(!ended)Buttons();}
        if(!Current(rev)||anchor.IsDisposed)return;
        var options=new ContextMenuStrip();
        options.Items.Add("本工作区 · 四份独立断点，不会自动执行").Enabled=false;
        for(int i=0;i<labels.Count;i++){
            int slot=i+1;
            var entry=new ToolStripMenuItem("任务 "+slot+" · "+labels[i]+(slot==activeSlot?" · 跟进中":""));
            if(activeSlot==0||activeSlot==slot)entry.DropDownItems.Add("保存当前任务并跟进进度…",null,(s,e)=>ManageGraph("save",slot));
            entry.DropDownItems.Add("查看或接续上次任务…",null,(s,e)=>ManageGraph("restore",slot));
            entry.DropDownItems.Add("清除通用任务断点…",null,(s,e)=>ManageGraph("clear",slot));
            options.Items.Add(entry);
        }
        options.Items.Add(new ToolStripSeparator());
        options.Items.Add("检查四份断点与回退条件…",null,(s,e)=>ManageGraph("audit"));
        options.Items.Add("保存任务经验…",null,(s,e)=>ManageGraph("memory-save"));
        options.Items.Add("载入经验（新任务前）…",null,(s,e)=>ManageGraph("memory-load"));
        var forget=new ToolStripMenuItem("选择性遗忘");
        forget.DropDownItems.Add("只清除导航统计…",null,(s,e)=>ManageGraph("memory-forget-routes"));
        forget.DropDownItems.Add("只清除状态和转填草稿…",null,(s,e)=>ManageGraph("memory-forget-drafts"));
        forget.DropDownItems.Add("只清除动作反馈统计…",null,(s,e)=>ManageGraph("memory-forget-effects"));
        options.Items.Add(forget);
        options.Items.Add("清除全部工作区经验…",null,(s,e)=>ManageGraph("memory-clear"));
        options.Closed+=(s,e)=>BeginInvoke(new Action(options.Dispose));options.Show(anchor,0,anchor.Height);
    }
    async void ManageGraph(string op,int slot=1){
        if(!CanStart(false)||!linked||detail!=null)return;
        if(sharedScene!=null||plan!=null||HasWords||token!=null||nextTicket!=null||!String.IsNullOrWhiteSpace(editor.Text)){
            notice.Text="请先结束共享并处理面板上的预演或输入，再管理会话任务。";return;
        }
        int rev=revision;building=true;Buttons();
        bool changedOwner=false,checking=false;
        const string unavailable="未连接到当前工作区，或任务有待核对的操作。请查看任务状态。";
        try{
            var origin=await Exchange(rev,new{action="task-scope",slot},unavailable);
            string scope=LinkText(origin,"scope",64);FlowStore.Graph prior;
            if(op=="audit"){
                var slots=new[]{scope}.Concat(LinkText(origin,"other",194).Split(',')).ToArray();
                if(slots.Length!=4)throw new InvalidDataException();
                var report=new List<string>();int number=0;
                using(FlowStore.Lock()){
                    foreach(string key in slots){
                        number++;string state;
                        try{
                            var row=FlowStore.InspectGraph(key);
                            if(row==null)state="空位";
                            else if(row.reserved!="")state="有未决原号。请先在原版本核对。";
                            else state=row.payload.StartsWith("pz1:",StringComparison.Ordinal)||row.payload.Contains("\"fileEvidence\":true")||Regex.IsMatch(row.payload,"\"slot\":\"[E-Z]\"")||row.payload.Contains("\"program\"")||row.payload.Contains("\"receipt\":true")||row.payload.Contains("\"followTap\"")||
                                row.payload.Contains("\"key:")||row.payload.Contains("\"pointerTap\"")||row.payload.Contains("\"dropToB\"")?
                                "包含新版条件，回退前请先处理。":"已保存。请在当前版本确认可接续。";
                        }catch{state="无法读取，请保留原件。";}
                        report.Add("任务 "+number+" · "+state);
                    }
                    report.Add(FlowStore.MemoryVersion(scope)=="-"?"无已保存的经验。":"有本机经验。回退前在本版处理，旧版可能无法载入。");
                    report.Add("回退 .55 前请先处理本版的转填经验；旧版可能无法载入含来源摘要的副本。");
                    report.Add("回退 .54 前请另行核对：新窗口 E–Z、扩展清单、转填结构、加长序列及文件对照条件不能保证由旧版载入。");
                    var priorTicket=FlowStore.Previous();
                    if(priorTicket!=null&&priorTicket.Unresolved||FlowStore.WaitingBusiness(priorTicket))report.Add("还有未决操作或业务记录。请先核对原号。");
                }
                Confirm("切换前检查 · 本工作区","只检查当前账户记录，不切换插件，不验证其他版本。",String.Join(Environment.NewLine,report),"知道了");return;
            }
            if(op.StartsWith("memory-")){await NavigationData(rev,scope,op);return;}
            using(FlowStore.Lock())prior=FlowStore.InspectGraph(scope);
            if(op=="save"){
                var response=await Exchange(rev,new{action="task-preview",slot},"请先在当前会话建立任务，再保存断点。");
                var draft=FlowStore.DecodeGraph((string)response["journal"],true);
                if(draft.scope!=scope||draft.reserved!=""||prior!=null&&(prior.reserved!=""||draft.generation!=""&&prior.generation!=draft.generation))
                    throw new InvalidOperationException("上次断点待核对或已被其他会话接续。请先查看上次任务。");
                string replace=prior==null?"":"将替换下面的上次断点："+Environment.NewLine+prior.summary+Environment.NewLine+Environment.NewLine;
                if(!Confirm("保存通用任务断点","位置 "+slot+"。后续修订及进度也会加密保存，直到任务结束。",
                    "保留名称、目标条件、依赖、用量和进度。省略填写值、图片、位置、触发区和授权。恢复后须重新共享。"+Environment.NewLine+
                    replace+draft.Describe(),prior==null?"保存并跟进":"替换并跟进",false,draft.Details()))return;
                string generation=draft.generation==""?Guid.NewGuid().ToString("N"):draft.generation;
                var armed=await Exchange(rev,new{action="task-arm",slot,generation,digest=draft.digest},"任务已变化，请重新核对并保存。");
                var bound=FlowStore.DecodeGraph((string)armed["journal"]);
                if(bound.scope!=scope||bound.digest!=draft.digest||bound.generation!=generation||bound.reserved!="")throw new InvalidDataException();
                try{using(FlowStore.Lock())FlowStore.ReplaceGraph(scope,prior,bound);}
                catch{GraphReceipt(bound,false);throw;}
                GraphReceipt(bound,true);
                notice.Text="已加密保存。后续动作先记录操作号再派发。重新共享后才能继续。";return;
            }
            if(prior==null){notice.Text="任务 "+slot+" 暂无断点。";return;}
            if(op=="clear"){
                if(true.Equals(origin["linked"])||prior.reserved!="")throw new InvalidOperationException("断点仍在跟进或有未核对步骤。请先处理原号并结束任务。");
                if(!Confirm("清除任务 "+slot+" 的断点","只删除这一份任务草稿和其中的进度，不清除原生操作回执。",prior.summary,"确认清除断点"))return;
                using(FlowStore.Lock())FlowStore.ReplaceGraph(scope,prior,null);notice.Text="通用任务断点已清除。";return;
            }
            bool active=true.Equals(origin["hasTask"]);
            if(active){Confirm("任务 "+slot+" · 只读查看","当前会话已有任务，本次不移交。接续请先结束当前任务或使用同工作区新会话。",prior.Describe(),"知道了",false,prior.Details());return;}
            FlowStore.Ticket ticket;using(FlowStore.Lock())ticket=FlowStore.Previous();
            bool matching=prior.reserved!=""&&ticket!=null&&ticket.SceneAttempt==prior.reserved;
            if(matching&&ticket.Unresolved&&ticket.Business==null){notice.Text="请先点「核对上次」，在原应用核对后再接续断点。";return;}
            if(matching&&FlowStore.NeedsProof(ticket)){notice.Text="请先点「查业务回执」按原号核实业务流水。未移交。";return;}
            bool confirmed=matching&&ticket.Business==null&&ticket.TaskReview=="confirmed";
            string pending=prior.reserved==""?"":"上次保留号 "+prior.reservedStep+(confirmed?" 已人工确认。":" 不作成功处理，原步骤停用。请修订相关依赖。")+Environment.NewLine;
            if(!Confirm("接续任务 "+slot,"把下方任务交给当前会话并继续加密跟进。仍须重新选窗、授权和逐步确认。",
                pending+"旧进度仅供参考。各窗口请重新选择并共享，输入值和图案需重新提供。旧会话将不能沿用此断点。"+Environment.NewLine+prior.Describe(),"交给当前会话",false,prior.Details()))return;
            checking=true;
            var compatibility=await Exchange(rev,new{action="task-preflight",slot,scope,settled=prior.reserved,generation=prior.generation,payload=prior.payload,reservedStep=prior.reservedStep,confirmed},
                "新版不能完整读取此位置，未转移旧断点。请在原版本处理未决项并核对范围。");
            if(!Current(rev)||(string)compatibility["scope"]!=scope||!true.Equals(compatibility["compatible"]))throw new InvalidDataException();
            var copy=FlowStore.DecodeGraph(new JavaScriptSerializer().Serialize(prior));
            copy.generation=Guid.NewGuid().ToString("N");copy.serial=0;
            using(FlowStore.Lock()){
                if(FlowStore.Ref(ticket)!=FlowStore.Ref(FlowStore.Previous()))throw new InvalidOperationException("核对期间操作记录已变，请重新查看。");
                FlowStore.ReplaceGraph(scope,prior,copy);changedOwner=true;
            }
            notice.Text="任务 "+slot+" 已更新归属，等待当前会话确认。原会话已不能写入此位置。";
            var result=await Exchange(rev,new{action="task-restore",slot,scope,settled=copy.reserved,generation=copy.generation,payload=copy.payload,reservedStep=copy.reservedStep,confirmed},
                "未收到接续回执。请先检查当前任务状态。");
            if((string)result["scope"]!=scope)throw new InvalidDataException();
            notice.Text=true.Equals(result["needsRevision"])?"已接续。请查草稿，补回值、控件引用、标记及触发条件，移除失效路径并修订依赖。":"已接续任务草稿。请重新选窗、共享并观察，旧进度不代表当前状态。";
        }catch(FlowStore.GraphWriteUncertain ex){if(Current(rev))notice.Text=ex.Message;}
        catch(Exception ex){if(Current(rev))notice.Text=changedOwner?
            "任务 "+slot+" 已更新归属，未确认接续。旧会话不能再写入。请在当前会话查状态；无任务时重新接续此位置。":
            (checking?"预检或移交失败，未更改归属。":"")+Reason(ex);}
        finally{building=false;if(!ended)Buttons();}
    }
}
