using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Automation;
using System.Windows.Forms;

sealed partial class Surface {
    internal sealed class SceneItem {
        public string key,label,op,role,group,state,@ref,feedback,family;
        public bool enabled,stable;
        public int[] box;
    }
    // Keep native runtime ids, window titles and automation ids on this machine.
    internal SceneItem DescribeScene(FlowField f,FlowStore.Ticket salt,LookLayout layout){
        var row=f.Item;var node=row.Node;var info=node.Current;
        if(info.ProcessId!=pid||info.IsOffscreen||info.IsPassword)throw new InvalidOperationException("控件已隐藏或改变。");
        string group="";var parent=node;var lineage=new List<string>();
        for(int i=0;i<5;i++){
            parent=TreeWalker.ControlViewWalker.GetParent(parent);if(parent==null)break;
            var p=parent.Current;
            if(p.ProcessId!=pid||p.IsPassword||p.IsOffscreen||p.ControlType==ControlType.Window)break;
            lineage.Add(Projection(new object[]{parent.GetRuntimeId(),ControlId(parent)}));
            if(group.Length==0&&(p.ControlType==ControlType.Group||p.ControlType==ControlType.TabItem||
                p.ControlType==ControlType.ToolBar||p.ControlType==ControlType.Menu||p.ControlType==ControlType.TreeItem)){
                string caption=(p.Name??"").Trim();
                if(caption.Length<=100&&!caption.Any(Char.IsControl))group=caption;
            }
        }
        string role=info.ControlType.ProgrammaticName.Replace("ControlType.","").ToLowerInvariant();
        string state=info.IsEnabled?"enabled":"disabled",family=null;
        if(info.IsEnabled&&ControlState.Supported(row.Op)){
            try{
                var raw=ControlState.Read(row);state=ControlState.Observed(row.Op,raw);
                if(ControlState.Choice(row.Op))family=SceneMark(salt,Projection(new object[]{f.Window.Slot,Tie(),"selection-group",raw.Split(';')[0]}));
            }
            catch(InvalidOperationException){state="unavailable";}
        }
        var identity=new object[]{f.Window.Slot,Tie(),node.GetRuntimeId(),ControlId(node),role,row.Op,lineage,family};
        var item=new SceneItem{key=f.Key,op=row.Op,role=role,label=row.Label,group=group,state=state,family=family,
            enabled=info.IsEnabled,stable=row.CanBind&&!f.InboxRegistration,
            @ref=SceneMark(salt,Projection(identity))};
        if(layout!=null)layout.Map(item,info.BoundingRectangle);
        return item;
    }
    internal sealed class TextOverflow : InvalidOperationException {
        internal TextOverflow(string slot):base(slot+" 窗口可见文字超过 128 项，未返回截断内容。缩小范围后再共享，或在现场推理中选「仅控件和状态」。"){}
    }
    internal IEnumerable<SceneItem> VisibleFeedback(string slot,FlowStore.Ticket salt,Func<bool> live,LookLayout layout){
        var root=AutomationElement.FromHandle(hwnd);Check();
        var query=new AndCondition(new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Text),
            new PropertyCondition(AutomationElement.IsOffscreenProperty,false));
        int count=0;
        foreach(AutomationElement node in root.FindAll(TreeScope.Descendants,query)){
            if(!live())throw new OperationCanceledException();
            var info=node.Current;
            if(info.ProcessId!=pid||info.IsPassword||info.IsOffscreen)continue;
            string label=(info.Name??"").Trim();
            if(label.Length==0||label.Length>100||label.Any(Char.IsControl))continue;
            var parent=node;bool known=false;string group="",feedback=null;
            for(int depth=0;depth<12;depth++){
                parent=TreeWalker.ControlViewWalker.GetParent(parent);if(parent==null)break;
                if(Automation.Compare(parent,root)){known=true;break;}
                var p=parent.Current;
                if(p.ProcessId!=pid||p.IsPassword||p.ControlType==ControlType.Edit||p.ControlType==ControlType.Document||
                    p.ControlType==ControlType.DataGrid||p.ControlType==ControlType.DataItem||p.ControlType==ControlType.Table)break;
                if(p.ControlType==ControlType.Group||p.ControlType==ControlType.StatusBar){
                    if(p.ControlType==ControlType.StatusBar)feedback="status";
                    string name=(p.Name??"").Trim();
                    if(group.Length==0&&name.Length<=100&&!name.Any(Char.IsControl))group=name;
                }
            }
            if(!known)continue;
            if(++count>128)throw new TextOverflow(slot);
            var id=node.GetRuntimeId();if(id==null||id.Length==0)continue;
            var identity=Projection(new object[]{slot,Tie(),"text",id,ControlId(node),group});
            var item=new SceneItem{key=slot+"T"+count,op="read",role="text",state="visible",label=label,
                group=group,feedback=feedback,enabled=info.IsEnabled,stable=true,@ref=SceneMark(salt,identity)};
            if(layout!=null)layout.Map(item,info.BoundingRectangle);
            yield return item;
        }
        Check();
    }
    internal static string SceneMark(FlowStore.Ticket salt,string content){
        return BitConverter.ToString(Convert.FromBase64String(salt.Mark(content)),0,16).Replace("-","").ToLowerInvariant();
    }
    internal static string SceneStamp(FlowStore.Ticket salt,SceneItem[] items){
        return SceneMark(salt,Projection(items));
    }
}

sealed partial class FlowPlan {
    internal string SceneRequest,SceneLease,SceneConditions;
    internal FlowStore.Graph SceneJournal;
    internal bool SceneExpects;
    internal Action<Func<bool>> CheckScene;
}

sealed partial class FlowDesk {
    sealed class SharedScene {
        internal Surface.FlowWindow[] Windows;
        internal bool Talk,Advice,FollowThrough,Episodes,EpisodeTurn,LocalTurn,ChangeTurn;internal string AnsweredTurn;internal long AnsweredUntil;internal string Turn,ModelMode;internal int Models=6;internal long TurnUntil;
        internal string RenewalId;internal long RenewalUntil;internal int PendingReads,PendingImages,PendingCalls,PendingMinutes;
        internal bool IncludeText,Narrate;internal string LastSpoken;internal long NextSpeech;
        internal CanvasState Canvas;
        internal long Until;internal int Reads,Looks,Renewals,ReadLimit=48;internal string LookSlots="";
        internal readonly FlowStore.Ticket Salt=new FlowStore.Ticket{Run=Guid.NewGuid().ToString("N")};
        internal string Id {get{return Salt.Run;}}
        internal LookReference Recent;internal HashSet<string> Initial;internal List<CandidateWindow> Options;internal long OptionsUntil;internal int OptionOffset;
        internal Snapshot Capture(Func<bool> live,bool mapping=false,string slot="A"){
            Surface.LookLayout layout=null;
            var fields=new List<FlowField>();var items=new List<Surface.SceneItem>();
            foreach(var w in Windows){
                if(!live())throw new OperationCanceledException();
                if(!w.App.EnabledNow)throw new ReadFailure("window-blocked",w.Slot+" 窗口已被阻塞。请在原应用检查是否有弹窗。");
                var view=mapping&&w.Slot==slot?w.App.MeasureLook():null;
                if(view!=null)layout=view;
                if(IncludeText)items.AddRange(w.App.VisibleFeedback(w.Slot,Salt,live,view));
                foreach(var row in w.Fresh()){
                    if(!live())throw new OperationCanceledException();
                    var f=new FlowField{Item=row,Window=w};
                    fields.Add(f);items.Add(w.App.DescribeScene(f,Salt,view));
                }
            }
            if(!live())throw new OperationCanceledException();
            var array=items.ToArray();
            if(array.Select(i=>i.@ref).Distinct().Count()!=array.Length)throw new InvalidOperationException("对象身份重复。");
            var result=new Snapshot{Items=array,Fields=fields,Stamp=Surface.SceneStamp(Salt,array),Layout=layout};
            // The ordinary control stamp must be independent of optional picture geometry.
            if(layout!=null){layout.Apply();result.MapStamp=Surface.SceneStamp(Salt,array);}
            return result;
        }
        internal sealed class ReadFailure : InvalidOperationException {
            internal readonly string Code;
            internal ReadFailure(string code,string message):base(message){Code=code;}
        }
        internal sealed class Snapshot {internal Surface.SceneItem[] Items;internal List<FlowField> Fields;internal string Stamp,MapStamp;internal Surface.LookLayout Layout;}
    }
    async Task<bool> CheckSceneOwner(FlowPlan p,int rev){
        building=true;Buttons();
        try{
            var response=await Exchange(rev,new{action="scene-check",lease=p.SceneLease,id=p.SceneRequest},"无法确认本次提议，未执行。");
            object active;
            if(Current(rev)&&p==plan&&!p.Expired&&ValidScene(sharedScene)&&p.SceneLease==sharedScene.Id&&
                response.TryGetValue("active",out active)&&true.Equals(active)&&!HasWords){
                p.SceneJournal=FlowStore.Journal(response,p.SceneRequest);return true;
            }
        }catch(Exception){ }
        finally{building=false;if(!ended)Buttons();}
        if(Current(rev)&&p==plan)InvalidatePlan("任务、窗口授权或工作区已改变。已取消本次提议。");
        return false;
    }
    // This per-panel salt links two separately granted views without sending
    // a handle, title, process id or reusable device identity to the host.
    readonly FlowStore.Ticket handoffSalt=new FlowStore.Ticket{Run=Guid.NewGuid().ToString("N")};
    string WindowTag(Surface app){return Surface.SceneMark(handoffSalt,"A|"+app.Tie());}
    volatile SharedScene sharedScene;string readingScene;FlowPlan applyingScene;
    void ShareOptions(){
        if(sharedScene!=null){EndScene("共享已结束。");return;}
        if(!CanStart(false)||detail!=null)return;
        var options=new ContextMenuStrip();
        options.Items.Add("授权程序窗口组 · 模型按需选窗…",null,(s,e)=>RequestWindows(null));
        options.Items.Add("共享画面 · 窗口 A（模型看图、规划程序）",null,(s,e)=>OpenCanvas());
        options.Items.Add(new ToolStripSeparator());
        options.Items.Add("共享控件名 · 单次",null,(s,e)=>Expose());
        options.Items.Add("现场推理 · 规划、纠错与语音问答…",null,(s,e)=>OpenAdvisor());
        options.Items.Add("共享现场 · 控件和状态",null,(s,e)=>OpenScene(false));
        options.Items.Add("共享现场 · 控件和状态并播报进度（不能提问）",null,(s,e)=>OpenScene(false,false,true));
        options.Items.Add("共享现场 · 控件及新窗口标题…",null,(s,e)=>OpenScene(false,false,false,false,true));
        options.Items.Add("共享现场 · 另含可见文字",null,(s,e)=>OpenScene(true));
        options.Items.Add("共享现场 · 控件、可见文字及按需补看 A",null,(s,e)=>OpenScene(true,true));
        options.Items.Add("共享现场 · 允许补看所有已选窗口",null,(s,e)=>OpenScene(true,true,false,true));
        options.Items.Add("共享画面及区域时序 · 窗口 A",null,(s,e)=>OpenCanvas(false,false,true));
        options.Items.Add("系统输入一次 · 窗口 A 的按键或鼠标…",null,(s,e)=>OpenCanvas(true));
        options.Items.Add("跨窗拖放一次 · A 到 B…",null,(s,e)=>OpenCanvas(true,true));
        options.Closed+=(s,e)=>BeginInvoke(new Action(options.Dispose));
        options.Show(share,0,share.Height);
    }
    void OpenAdvisor(){
        if(!CanStart()||sharedScene!=null||detail!=null||HasWords)return;
        int rev=revision;
        using(var dialog=new SceneDialog{Text="现场推理 · 仅生成草稿和分析",Font=Font,StartPosition=FormStartPosition.CenterParent,
            ClientSize=new System.Drawing.Size(630,530),FormBorderStyle=FormBorderStyle.FixedDialog,MinimizeBox=false,MaximizeBox=false}){
            var info=new Label{Text="会话可按需调用当前模型。每轮发送目标、当次共享的可见标签、状态和任务进度。初始 6 次模型请求，可手动追加。模型调用可能计费。模型建议不能放行动作。",AutoSize=false};
            info.SetBounds(18,16,590,78);
            var caption=new Label{Text="第二模型（可选）· 左侧填供应商编号，留空沿用当前；右侧填模型编号"};caption.SetBounds(18,100,592,32);
            var provider=new TextBox{MaxLength=64,AccessibleName="可选的第二供应商，留空用当前供应商"};provider.SetBounds(18,133,226,32);
            var name=new TextBox{MaxLength=120,AccessibleName="第二模型编号，留空只用当前模型"};name.SetBounds(252,133,356,32);
            var selective=new CheckBox{Text="简单单窗只读问答或诊断只用主模型；其余双模型复核",Enabled=false};
            selective.SetBounds(18,168,595,34);name.TextChanged+=(s,e)=>selective.Enabled=name.Text.Trim().Length>0;
            var controlsOnly=new CheckBox{Text="仅控件和状态：不共享额外文字及状态栏（文字过多时可用）"};
            controlsOnly.SetBounds(18,208,595,34);
            var vision=new CheckBox{Text="另允许按需发送窗口 A 的完整图片（会话附件，初始 3 张）"};vision.SetBounds(18,248,595,34);
            var follow=new CheckBox{Text="确认后继续送审：重读结果，准备下一项状态操作，仍逐项确认"};follow.SetBounds(18,288,595,34);
            var voice=new CheckBox{Text="语音问答：问进度、问下一步、问变化、问现场及追问"};voice.SetBounds(18,328,595,34);
            var episodes=new CheckBox{Text="允许分析另授声画摘要（不发原声，语音提问还需勾选上项）"};episodes.SetBounds(18,368,595,34);
            var hint=new Label{AutoSize=false,UseMnemonic=false};hint.SetBounds(18,412,594,50);
            Action update=()=>{hint.ForeColor=ink;hint.Text=voice.Checked&&episodes.Checked?
                "需降回声和中文语音。会话对照声画后 15 秒内可说「问声画」加问题，每段限一次。":
                voice.Checked?"先开启降回声与中文语音。问进度、问下一步、问变化均在本机处理。":
                controlsOnly.Checked?"不会读取状态栏，可能漏掉提示。另选的窗口图片仍含可见文字。":"核对共享范围后再开始。可按 Esc 退出。";};
            foreach(var box in new[]{voice,episodes,controlsOnly})box.CheckedChanged+=(s,e)=>update();
            provider.TextChanged+=(s,e)=>update();name.TextChanged+=(s,e)=>update();update();
            var stop=new Button{Text="返回",DialogResult=DialogResult.Cancel};stop.SetBounds(276,472,124,42);
            var next=new Button{Text="下一步：核对窗口",BackColor=green,ForeColor=System.Drawing.Color.White,FlatStyle=FlatStyle.Flat};next.SetBounds(414,472,196,42);
            next.Click+=(s,e)=>{
                string model=name.Text.Trim(),vendor=provider.Text.Trim();hint.ForeColor=System.Drawing.Color.Firebrick;
                if(vendor.Length>0&&!System.Text.RegularExpressions.Regex.IsMatch(vendor,@"\A[A-Za-z0-9_.-]{1,64}\z")){
                    hint.Text="请填写供应商编号，留空沿用当前供应商。不要输入网址或密钥。";provider.Focus();return;
                }
                if(vendor.Length>0&&model.Length==0||model.Length>0&&!System.Text.RegularExpressions.Regex.IsMatch(model,@"\A[A-Za-z0-9_.:/-]{1,120}\z")){
                    hint.Text="请填写对应的第二模型编号；若只用主模型，请清空两个编号。";name.Focus();return;
                }
                dialog.DialogResult=DialogResult.OK;
            };
            dialog.Controls.AddRange(new Control[]{info,caption,provider,name,selective,controlsOnly,vision,follow,voice,episodes,hint,stop,next});
            dialog.CancelButton=stop;dialog.ActiveControl=stop;detail=dialog;
            bool ok;try{ok=dialog.ShowDialog(this)==DialogResult.OK&&Current(rev);}finally{FinishDialog(dialog);}
            if(!ok)return;
            OpenScene(!controlsOnly.Checked,vision.Checked,voice.Checked,false,false,true,name.Text.Trim(),follow.Checked,episodes.Checked,provider.Text.Trim(),selective.Enabled&&selective.Checked);
        }
    }
    void OpenScene(bool includeText,bool allowLook=false,bool narrate=false,bool multiLook=false,bool discover=false,bool advice=false,string reviewer="",bool followThrough=false,bool episodes=false,string reviewProvider="",bool selective=false){
        if(narrate&&(micLease==null||micLease.Pair==null||!micLease.Pair.Paired||AudioReason()!="clear"||SpeakProgress==null)){
            notice.Text="请先勾选降回声、开启中文语音，待环境安静后再选进度播报。";return;
        }
        if(!CanStart()||!linked||detail!=null||busy||HasWords||token!=null||nextTicket!=null)return;
        if(remainder!=null||columnQueue!=null||plan!=null||!String.IsNullOrWhiteSpace(editor.Text)||selectedPage!=null){
            notice.Text="请先处理或清空当前清单，再为新任务共享现场。";return;
        }
        var windows=fields.Select(f=>f.Window).Distinct().OrderBy(w=>w.Slot).ToArray();
        string lookSlots=multiLook?String.Concat(windows.Select(w=>w.Slot)):allowLook?"A":"";
        if(multiLook&&windows.Length<2){notice.Text="请至少读取两个窗口，或选择仅补看 A。";return;}
        if(allowLook&&!multiLook&&!windows.Any(w=>w.Slot=="A")){notice.Text="请先选择并读取窗口 A 的控件。";return;}
        if(windows.Any(w=>w.Area!=null||w.ColumnSet)){notice.Text="需要普通窗口。请点「读取控件」后再共享。";return;}
        try{
            var details=WindowNames()+Environment.NewLine+Environment.NewLine+
                "当前会话可以按需读取这些窗口内可见控件的名称、类型、分组和状态，包括之后新出现的控件。名称可能含个人信息。"+Environment.NewLine+
                (includeText?"另含原生只读文字和状态栏内容，每窗最多 128 项；其中可能含私人信息。"+Environment.NewLine:advice?"仅控件和状态，未读取额外文字或状态栏，可能漏掉错误提示。"+Environment.NewLine:"")+
                (allowLook?(advice?"现场推理时，":"控件受阻或刚读回结果时，")+"模型可补看窗口 "+lookSlots+" 的完整客户区和控件位置。图片可能含输入内容，会作为会话附件留存。本机临时保留原帧至多 30 秒，圈区比对会再取一张，只在本机比较，返回相交控件的名称、类型、分组、状态、位置、临时引用、变化比例及指定颜色占比。补看和比对初始共 "+(multiLook?6:3)+" 张，不授权按图点击。":
                    "不共享屏幕图像、输入框值或原生标识。")+Environment.NewLine+
                (advice?"可向会话模型"+(reviewer.Length>0?"及 "+(reviewProvider.Length>0?"所选供应商「"+reviewProvider+"」":"当前供应商")+"的模型「"+reviewer+"」":"")+"发送目标、可见控件、状态与任务进度"+(allowLook?"及窗口 A 的完整画面":"")+"，初始 6 次模型请求，可能计费。只生成草稿。"+Environment.NewLine:"")+
                (reviewer.Length>0?(selective?"简单单窗只读问答和诊断可只调用主模型。":"双模型每轮占两次额度。")+"模型和供应商均相同时只调用一次。"+Environment.NewLine:"")+
                (discover?"可按需查找从属弹窗和新出现的可见窗口，包括其他应用。每页最多 12 个标题，可按需翻页（可能含文件名或私人信息）和父窗槽号。只提供标题，不读取新窗口内容。你选择后才能接入。"+Environment.NewLine:"")+
                (episodes?"会话可在 15 秒内向模型提交一次另授的声音与画面变化时序摘要，不含录音、图像或文件名。开启语音后可说「问声画」使用会话刚对照的片段，不会重新采集或触发动作。"+Environment.NewLine:"")+
                (followThrough?"会话请求连续送审时，每次确认并读回后，可自动再读控件、核验同一任务和准备下一项。新动作仍需你确认。不会后台调用模型。"+Environment.NewLine:"")+
                (advice&&narrate?"「问进度」「问下一步」只读任务记录；「问变化」重读一次共享控件并对照。以上均在本机完成，并结束上一轮追问。「问现场」加问题会发送识别文字和控件读数给上述模型，在本机朗读。45 秒内说「追问」会附带同一现场最近最多三轮问答，可能含窗口信息；不发送录音。"+Environment.NewLine:"")+
                (narrate?"本次共享会在本机播报就绪、异常等状态，不读标签和填写值。插话会停播并暂停操作，重叠时请待安静后重说。"+Environment.NewLine:"")+
                "临时标记仅供本面板在切换共享后核对原窗口。动作须在本机逐步或整组核对。「返回」取消本次确认。换窗、Esc 或点「结束共享」即停止。";
            if(!Confirm(multiLook?"共享现场 · 允许补看所选窗口 "+lookSlots:allowLook?"共享现场 · 允许补看 A":"共享现场","仅限本次会话，初始 3 分钟、48 次读取，可在顶部手动追加。",details,advice?"允许现场推理":allowLook?"共享并允许补看":narrate?"共享并播报":"开始只读共享"))return;
            if(narrate&&(SpeechPending||AudioReason()!="clear")){notice.Text="声音状态已变，未开始共享。请等安静后重试。";return;}
            InvalidatePlan("");var scope=new SharedScene{Windows=windows,Advice=advice,FollowThrough=advice&&followThrough,Episodes=advice&&episodes,Talk=advice&&narrate,Narrate=narrate,IncludeText=includeText,Until=clock.ElapsedMilliseconds+180000,LookSlots=lookSlots,Looks=multiLook?6:allowLook?3:0};
            if(discover)scope.Initial=new HashSet<string>(Surface.List().Select(w=>w.ShapeKey()));
            var windowA=windows.SingleOrDefault(w=>w.Slot=="A");
            var handoff=windowA==null?null:WindowTag(windowA.App);
            var groupTag=Surface.SceneMark(handoffSalt,String.Join(";",windows.Select(w=>w.Slot+":"+WindowTag(w.App)))+"|"+includeText);
            sharedScene=scope;share.Text="结束共享";share.BackColor=green;share.ForeColor=System.Drawing.Color.White;
            emit(new{kind="flow-scene-open",lease=scope.Id,looks=scope.Looks,lookSlots,handoff,groupTag,discover,advice,reviewer,reviewProvider,selective,talk=scope.Talk,followThrough=scope.FollowThrough,episodes});
            State("ready",(advice?"现场推理已开启。请回会话描述目标。初始 6 次模型请求。":discover?"可在会话查找新窗口标题。选定候选后须重新共享。":narrate?"本次已共享控件和状态，启用本机进度播报。":multiLook?"可补看窗口 "+lookSlots+"，初始共 6 张。":allowLook?"已共享控件及文字，补看和圈区比对 A 初始共 3 张。":includeText?"已共享控件和可见文字，不含图片。":"只共享控件和状态，不含额外文字和图片。")+"回会话说出最终目标，可中途改目标、按反馈续段或跨窗等待。本机确认后执行。点「结束共享」或按 Esc 撤销。");
        }catch(Exception e){notice.Text=Reason(e);}
    }
    void EndScene(string message){
        var old=sharedScene;if(old==null)return;old.Recent=null;sharedScene=null;editReport=null;
        UpdateGrantBar();
        programSpeech=programReview=null;EndDialogue();
        if((old.Narrate||old.Canvas!=null&&old.Canvas.VoiceUpdates)&&HaltPlayback!=null)HaltPlayback();
        if(canvasReview!=null||readingScene!=null||plan!=null&&plan.SceneRequest!=null||applyingScene!=null)InvalidatePlan(message,true);
        if(executingProgram!=null&&canvasReview==executingProgram)
            emit(new{kind="flow-scene-ending",lease=old.Id,id=executingProgram});
        else if(applyingScene!=null&&applyingScene.GroupSteps!=null&&applyingScene.SceneLease==old.Id)
            emit(new{kind="flow-scene-ending",lease=old.Id,id=applyingScene.SceneRequest});
        else emit(new{kind="flow-scene-close",lease=old.Id});
        share.Text="共享给模型";share.ForeColor=System.Drawing.Color.White;share.BackColor=green;
        if(!String.IsNullOrEmpty(message))notice.Text=message;
    }
    void SceneProgress(FlowPlan p,string status){
        if(p==null||p.SceneRequest==null)return;
        emit(new{kind="flow-scene-progress",lease=p.SceneLease,id=p.SceneRequest,status=status});
    }
    bool ValidScene(SharedScene scope){return !ended&&scope!=null&&scope==sharedScene&&clock.ElapsedMilliseconds<scope.Until;}
    static string SceneText(Dictionary<string,object> message,string name){
        object v;return message.TryGetValue(name,out v)?v as string:null;
    }
    void AnnounceScene(SharedScene scope,string result,bool review,string range,string prior,bool stageOnly){
        if(scope.Turn!=null||!scope.Narrate||!ValidScene(scope)||micLease==null||micLease.Pair==null||!micLease.Pair.Paired||
           SpeechPending||AudioReason()!="clear"||PlaybackActive==null||PlaybackActive()||SpeakProgress==null)return;
        // Speak only fixed status phrases, never untrusted labels or field content.
        bool conflict=prior=="rejected"||result=="conflict"||result=="new-warning"||result=="rejected";
        bool urgent=conflict||review||prior=="uncertain"||result=="uncertain"||result=="business-pending"||result=="business-check";
        string message=prior=="rejected"?"原任务出现拒绝条件。请先检查。":
            conflict?"读到异常，请先检查。":
            result=="business-pending"?"业务回执待核对。请勿重复提交。":
            result=="business-check"?"业务已生效，界面仍待核实。":
            review?"请核对上一次操作。":
            prior=="uncertain"?"原任务证据不足，请核对。":
            prior=="waiting"?"原任务尚有未满足的条件。":
            result=="steps-ready"?"有步骤可以核对。":
            result=="wave-ready"||result=="restore-ready"?"有新的方案，尚未执行。":
            result=="met"&&stageOnly?"仅本阶段条件符合。请继续核对最终目标。":
            result=="met"&&range=="standalone"?"独立核验条件符合，不代表原任务完成。":
            result=="met"&&range=="additional"?"补充条件符合，原任务和业务结果请另查。":
            result=="watch-met"?"等待的条件已出现。请核对原任务。":
            result=="met"?"本次观察条件符合，业务结果请另查。":
            result=="uncertain"?"证据不足，请核对。":
            result=="read-back"?"已读回界面变化。":null;
        if(message==null||clock.ElapsedMilliseconds<scope.NextSpeech&&(!urgent||message==scope.LastSpoken))return;
        scope.LastSpoken=message;scope.NextSpeech=clock.ElapsedMilliseconds+2000;
        try{SpeakProgress(message);}catch{scope.Narrate=false;notice.Text+=" 播报不可用，已关闭本次播报。";}
    }
    string reportedScene,reviewRequested,editReport;
    void SceneReport(SharedScene scope,string request,Dictionary<string,object> packet){
        if(!ValidScene(scope)||busy||building||detail!=null||plan!=null||HasWords||SpeechPending)return;
        string result=SceneText(packet,"result");
        if(result=="edit-discarded"){
            if(request==editReport&&!held){editReport=null;notice.Text="已放弃修改，保留原计划。请在会话中重新观察。";}
            return;
        }
        if(request!=reportedScene)return;
        reportedScene=null;
        if(result=="outcome-preview"||result=="stage-preview"||result=="step-preview"||result=="goal-preview"||result=="edit-paused"||result=="edit-reobserve"||result=="task-budget"||result=="share-budget")editReport=request;
        else if(result=="outcome-edited"||result=="stage-edited"||result=="step-edited"||result=="goal-edited")editReport=null;
        string editNote=SceneText(packet,"editNote")??"";
        if(editNote.Length>210||editNote.Any(Char.IsControl))editNote="";
        string reviewId=SceneText(packet,"reviewId");
        if(!String.IsNullOrEmpty(reviewId)&&reviewId==localAttempt){
            reviewRequested=reviewId;RefreshTicket();
        }
        string text=result=="thinking"?"正在分析当前目标和现场，可按 Esc 撤销。未执行。":
            result=="advice-ready"?"分析已返回会话。核对草稿和证据后再决定下一步。未执行。":
            result=="goal-preview"?"改口预览已交给当前会话。请核对新增、移除和优先项。原任务暂停提议。":
            result=="outcome-preview"?"任务暂停。"+editNote+"请在会话中核对差异，60 秒内采纳或说「放弃修改」。":
            result=="outcome-edited"?"最终条件已更新。已执行的操作保留，待办按新条件重新编排。":
            result=="seek-return-only"?"当前只剩核对原入口的返回路径。请在会话中查看；返回也须单独确认。":
            result=="seek-return-first"?"目标仍缺失，未见新入口。可优先核对返回路径，返回也须单独确认。":
            result=="seek-compare"?"有多条可核对的探路路径，尚无唯一首选。请回会话比较，一次只确认一步。":
            result=="seek-ready"?"缺少目标。会话里有可核对的展开或切页入口；探路一次只调整一个入口。":
            result=="handoff-ready"?"原任务暂停，交接限 120 秒。保留原面板和窗口 A，点「结束共享」后另选「共享画面 · 窗口 A」。仅可核对一次滚动。":
            result=="outcomes-met"?"全部最终条件已满足。没有执行列出的动作，也未建立新任务。业务回执仍需另查。":
            result=="plan-share-budget"?"读取次数不足。可在顶部追加读取，再重新观察。":
            result=="plan-task-budget"?"本任务余量不足，请核对已有进度后结束任务。":
            result=="edit-reobserve"?"修改未采纳。请先在会话中说「放弃修改」，再重新观察。":
            result=="task-budget"?"本任务余量不足。请放弃修改，核对已有进度并结束任务。":
            result=="share-budget"?"共享次数不足。请先放弃修改，再重新共享并核对原任务。":
            result=="outcomes-ready"?"已记录最终条件和先后要求。仅起草当前能核对的一段，余项将在重新观察后列出。":
            result=="outcomes-waiting"?"已保留最终条件。当前只观察，可等待控件出现或回到会话补充操作路径。":
            result=="wave-ready"?"当前读数支持规划下一段。回会话核对建议，采纳只会更新草稿。":
            result=="restore-ready"?"先前满足的状态已改变。有可核对的恢复建议，请在会话中查看；不会自动重做。":
            result=="watch-met"?"本次等待的控件条件已达到要求。未执行操作；继续前请重新观察。":
            result=="watch-ended"?"等待已结束，条件尚未确认。请在会话查看最后一次读数。":
            result=="stages-ready"?"已按阶段起草。每段须一次读到全部条件，未达标不会进入下一段。":
            result=="stage-preview"?"原计划暂停。"+editNote+"60 秒内在会话中采纳或说「放弃修改」。":
            result=="stage-guard"?"选段条件或控件已变化，已暂停。请重新观察，核对余下目标。":
            result=="stage-edited"?"阶段草稿已更新，尚未执行操作。":
            result=="step-preview"?"原计划暂停。请在会话中 60 秒内采纳或说「放弃修改」。"+editNote:
            result=="step-edited"?"步骤草稿已更新，保留历史和整组条件。":
            result=="edit-paused"?"改口未采纳，原任务暂停。请让模型重新预览，或说『放弃改口，重新观察原任务』。":
            result=="goal-edited"?"已更新目标草稿。完成记录保留；接下来重新观察，再逐项核对。":
            result=="new-warning"?"发现计划外的错误或警示信号。请先核对界面，未将它判为成功。":
            result=="read-back"?"已核对本步和当前提示。界面读回不代表业务已提交。":
            result=="working"?"应用仍在处理，请稍后再观察。未重复发出操作。":
            result=="new-feedback"?"上一步后出现了新状态文字。请核对结果，再决定是否继续。":
            result=="conflict"?"预期和失败信号同时出现，已暂停。请核对错误提示。":
            result=="rejected"?"观察到失败条件，已暂停。请检查原应用。":
            result=="uncertain"?"目标身份或读取范围不明确，暂时无法判断。":
            result=="review"?"上次操作仍需核对，不会重新派发。":
            result=="met"?"本次读到的全部目标条件同时满足。业务状态需另查回执。":
            result=="waiting"?"尚有条件未满足，请等待界面稳定后重读。":
            result=="route-return"?"仍缺目标，可返回刚才记录的上层。返回也需单独确认，不会撤销业务操作。":
            result=="route-compare"?"没有唯一推荐的入口。请核对候选含义，再决定是否改路。未执行。":
            result=="route"?"发现可复核的路线。修订只更新草稿，操作仍需逐步确认。":null;
        string checkScope=SceneText(packet,"scope"),prior=SceneText(packet,"planVerdict");
        string checkStage=SceneText(packet,"stageCheck"),watchNote=SceneText(packet,"watchNote");
        object ready;
        if(result=="steps-ready"&&packet.TryGetValue("ready",out ready)&&ready is int&&(int)ready>0&&(int)ready<=128)
            text="当前有 "+ready+" 个可提议步骤。请回会话查看，执行前仍需本机确认。";
        if(result=="outcome-edited"||result=="step-edited"||result=="stage-edited"){
            string next=SceneText(packet,"next");
            if(packet.TryGetValue("ready",out ready)&&ready is int&&(int)ready>0&&(int)ready<=128)
                text+="本次读数有 "+ready+" 步可提议，仍需本机确认。";
            else text+=next=="verify"?"请核对最终条件。":next=="evolve"?"已有后续建议，请回会话查看。":"请回会话查看阻塞或重新观察。";
        }
        if(checkScope=="standalone"||checkScope=="additional"){
            string range=checkScope=="standalone"?"独立核验":"补充核验";
            if(result=="met"){
                string overall=prior=="waiting"?"原任务尚有未满足的条件。":prior=="rejected"?"原任务出现拒绝条件。":
                    prior=="uncertain"?"原任务仍待核实。":prior=="met"?"原任务的条件本轮也已满足。":"不代表原任务达标。";
                text="本次"+range+"通过。"+overall+"业务状态需另查回执。";
            }else if(text!=null)text=range+" · "+text;
        }else if((checkScope=="plan"||checkScope=="plan-plus-checks")&&result=="met")
            text="整组最终条件本轮通过。业务状态仍需另查回执。";
        if(checkScope=="settle"&&result=="settling"&&!String.IsNullOrEmpty(watchNote)&&watchNote.Length<=120&&!watchNote.Any(Char.IsControl))text=watchNote;
        if(checkScope=="watch"&&!String.IsNullOrEmpty(watchNote)&&watchNote.Length<=160&&!watchNote.Any(Char.IsControl)){
            if(result=="watch-reading"||result=="watch-met"||result=="watch-ended")text=watchNote;
            else text=(text??"")+watchNote;
        }
        if(!String.IsNullOrEmpty(checkStage)&&checkStage.Length<=32&&!checkStage.Any(Char.IsControl)){
            if(result=="met")text="阶段 "+checkStage+" 本次核对通过，仅限这一阶段，不代表业务完成。";
            else if(result=="waiting")text="阶段 "+checkStage+" 尚有未满足的条件，请重新观察。";
            else if(text!=null)text="阶段 "+checkStage+" · "+text;
        }
        AnnounceScene(scope,result,held||reviewRequested!=null&&reviewRequested==localAttempt,checkScope,prior,!String.IsNullOrEmpty(checkStage));
        if(result=="business-pending"){notice.Text="请点「查业务回执」核对原号，未确认前不会重发。";return;}
        if(result=="business-check"){notice.Text="业务已生效，尚待核对界面。可在相同窗口组重新授权复查；如有冲突，请点「核对上次」→「结束本步核验」。";return;}
        if(reviewRequested!=null&&reviewRequested==localAttempt){
            notice.Text=(text??"上次结果未确认。")+" 请点「"+reviewPrevious.Text+"」。未达成可选「未确认，结束此步」。";
        }else if(text!=null)notice.Text=text+(held?" 请先点「"+reviewPrevious.Text+"」。":"");
    }
    void GrantReply(SharedScene scope,Dictionary<string,object> packet){
        if(!ValidScene(scope)||scope.RenewalId!=SceneText(packet,"id")||scope.RenewalId==null)return;
        object value,accepted;
        if(!packet.TryGetValue("serial",out value)||!(value is int)||(int)value!=scope.Renewals+1)return;
        scope.RenewalId=null;
        if(!packet.TryGetValue("accepted",out accepted)||!true.Equals(accepted)){
            notice.Text="本次追加未确认，未增加权限。请核对原共享状态，待操作结束后再试。";UpdateGrantBar();return;
        }
        object left,images,calls,minutes;
        if(!packet.TryGetValue("reads",out left)||!(left is int)||(int)left<0||(int)left>scope.PendingReads||
           !packet.TryGetValue("images",out images)||!(images is int)||(int)images<0||(int)images>scope.PendingImages||
           !packet.TryGetValue("calls",out calls)||!(calls is int)||(int)calls<0||(int)calls>scope.PendingCalls||
           !packet.TryGetValue("minutes",out minutes)||!(minutes is int)||(int)minutes!=scope.PendingMinutes){
            EndScene("额度回执不一致，已结束原共享。请重新核对窗口。");return;
        }
        scope.Renewals++;scope.Until+=(int)minutes*60000L;scope.ReadLimit=scope.Reads+(int)left;
        if(scope.Canvas!=null)scope.Canvas.ImageLimit=scope.Canvas.Images+(int)images;else scope.Looks=(int)images;
        if(scope.Advice)scope.Models=(int)calls;
        UpdateGrantBar();notice.Text="已确认本次额度，余量见顶部。原动作仍须核对。";
    }
    async void SceneRequest(string kind,Dictionary<string,object> packet){
        string request=SceneText(packet,"id"),lease=SceneText(packet,"lease");var scope=sharedScene;
        Guid nonce;if(scope==null||lease!=scope.Id||!Guid.TryParseExact(request,"D",out nonce))return;
        if(kind=="flow-scene-next"){
            if(ValidScene(scope)&&scope.FollowThrough&&request==localAttempt&&plan==null&&!busy&&!building&&detail==null&&!HasWords){
                string state=SceneText(packet,"state");
                notice.Text=state=="review-effect"?"已连续核对全部界面条件。实际保存或业务提交须另行核查。":
                    state=="review-file"?"原文件或指定原文尚未核实。请查看原文件，不要重复保存。":
                    state=="review-receipt"?"仍需核对原业务回执。请勿重复提交。":
                    state=="review-change"?"下一段或入口待核对，请回会话查看预览。":
                    state=="compare-routes"?"需要比较入口或返回路径。请回会话核对。":
                    state=="proceed"?"本段已核对。请回会话检查并推进下一段。":
                    state=="budget"?"剩余额度不足，请核对共享时间与次数。":
                    state=="check-original"?"请先核对原操作。没有送审下一项。":"已暂停连续送审。请回会话查看当前任务和下一步。";
            }
            return;
        }
        if(kind=="flow-scene-extended"){GrantReply(scope,packet);return;}
        if(kind=="flow-scene-budget"){
            object remaining,serial;string modelMode=SceneText(packet,"mode");
            if(scope.Advice&&ValidScene(scope)&&packet.TryGetValue("serial",out serial)&&serial is int&&(int)serial==scope.Renewals&&
               packet.TryGetValue("remaining",out remaining)&&remaining is int&&
               (int)remaining>=0&&(int)remaining<=scope.Models&&(modelMode=="single"||modelMode=="dual"||modelMode=="selective"||modelMode=="duplicate")){
                scope.Models=(int)remaining;scope.ModelMode=modelMode;UpdateGrantBar();
            }
            return;
        }
        if(kind=="flow-scene-report"){SceneReport(scope,request,packet);return;}
        if(kind=="flow-scene-cancel"){
            if(canvasReview==request||readingScene==request||plan!=null&&plan.SceneRequest==request||applyingScene!=null&&applyingScene.SceneRequest==request){
                InvalidatePlan("已撤回这一步；如已发出请核对原应用。",true);
            }
            return;
        }
        bool propose=kind=="flow-scene-propose";
        if((kind!="flow-scene-read"&&!propose)||!ValidScene(scope)||scope.RenewalId!=null||canvasReview!=null||busy||building||readingScene!=null||HasWords||SpeechPending||
           detail!=null||token!=null||nextTicket!=null||exitRequested||propose&&(plan!=null||remainder!=null||columnQueue!=null||
           held||hasTail||!String.IsNullOrWhiteSpace(editor.Text)||selectedPage!=null)){
            emit(new{kind="flow-scene-reply",lease,id=request,status="blocked",reason="panel-busy"});return;
        }
        reportedScene=null;
        if(!propose&&scope.Reads>=scope.ReadLimit){
            emit(new{kind="flow-scene-reply",lease,id=request,status="blocked",reason="read-budget"});
            notice.Text="本次读取已用完。需要继续时请点顶部「续时 / 加量」，或结束共享。";return;
        }
        if(!propose){
            scope.Reads++;
            emit(new{kind="flow-scene-spent",lease,id=request,serial=scope.Renewals,reads=scope.ReadLimit-scope.Reads,looks=scope.Looks});
        }
        string observed=SceneText(packet,"stamp"),line=SceneText(packet,"line");
        int rev=revision;long end=clock.ElapsedMilliseconds+4400;
        Func<bool> live=()=>ValidScene(scope)&&Current(rev)&&clock.ElapsedMilliseconds<end;
        building=true;readingScene=request;Buttons();
        try{
            if(scope.Canvas!=null){await CanvasRequest(scope,request,packet,propose,live,rev);return;}
            if(!propose&&SceneText(packet,"canvasAction")=="windows"){
                object page;if(!packet.TryGetValue("page",out page)||!(page is int)||(int)page<1||(int)page>10000)throw new ArgumentException("请用有效的标题页号。");
                await Discover(scope,request,live,(int)page);return;
            }
            bool compare=!propose&&SceneText(packet,"canvasAction")=="crosscheck";
            bool looking=compare||!propose&&SceneText(packet,"canvasAction")=="look";
            string slot=SceneText(packet,"view")??"A";
            var prior=compare?scope.Recent:null;scope.Recent=null;
            if(looking){
                if(scope.Looks<=0||String.IsNullOrEmpty(observed)||slot.Length!=1||!scope.LookSlots.Contains(slot)||
                    !scope.Windows.Any(w=>w.Slot==slot))throw new SharedScene.ReadFailure("look-scope","补看仅限本次同意的窗口。请核对窗口编号和余量。");
                scope.Looks--;
                emit(new{kind="flow-scene-spent",lease,id=request,serial=scope.Renewals,reads=scope.ReadLimit-scope.Reads,looks=scope.Looks});
                if(compare&&(prior==null||prior.Slot!=slot||prior.Expired||prior.Read+1!=scope.Reads||prior.Image.Id!=SceneText(packet,"pair")||!packet.ContainsKey("region")))
                    throw new SharedScene.ReadFailure("scene-changed","请使用最近一次补看，30 秒内圈区对照。");
            }else if(packet.ContainsKey("canvasAction"))throw new InvalidOperationException("未启用画面共享。");
            var first=await Task.Run(()=>scope.Capture(live,looking,slot));
            if(!live())throw new OperationCanceledException();
            await Task.Delay(100);
            var second=await Task.Run(()=>scope.Capture(live,looking,slot));
            if(!live()||first.Stamp!=second.Stamp||looking&&!SameLook(first,second))throw new SharedScene.ReadFailure("unstable-read","两次读取不一致，请等待界面稳定再观察。");
            if(!propose){
                RefreshTicket();
                string hold=held?"review":hasTail||plan!=null||remainder!=null||columnQueue!=null||selectedPage!=null||!String.IsNullOrWhiteSpace(editor.Text)?"draft":null;
                if(looking){
                    if(hold!=null||observed!=second.Stamp)throw new SharedScene.ReadFailure("scene-changed","补看前现场已变，请重新观察。");
                    await ReadLook(scope,second,prior,packet,request,live);return;
                }
                reportedScene=request;
                emit(new{kind="flow-scene-reply",lease,id=request,status="ok",scene=new{stamp=second.Stamp,remainingReads=scope.ReadLimit-scope.Reads,items=second.Items,hold=hold,textIncluded=scope.IncludeText}});return;
            }
            if(observed!=second.Stamp||String.IsNullOrEmpty(line))throw new SharedScene.ReadFailure("scene-changed","现场已经改变，请重新观察并定位。");
            if(packet.ContainsKey("batch")){await PrepareSceneGroup(scope,request,packet,second,live);return;}
            var snapshot=second.Fields;var action=FlowStep.Parse(line,snapshot);
            bool receipt=action.Bridge=="receipt";
            if(action.NativeSource||action.Bridge!=null&&!receipt||!action.Dest.Item.CanBind||action.From!=null&&!action.From.Item.CanBind)
                throw new InvalidOperationException("原件身份不清或需要特殊交接，请在面板核对。");
            var p=await Task.Run(()=>new FlowPlan(new[]{line},snapshot,live));
            if(!live()||HasWords||detail!=null||!String.IsNullOrWhiteSpace(editor.Text))throw new OperationCanceledException();
            using(FlowStore.Lock())FlowStore.CheckResume(p,FlowStore.Previous());
            p.SceneRequest=request;p.SceneLease=lease;p.DisplayNumbers=new[]{1};
            string conditions=SceneText(packet,"when")??"",effect=SceneText(packet,"expect")??"";
            string veto=SceneText(packet,"avoid")??"";
            if(conditions.Length>2600||effect.Length>2600||veto.Length>5200||veto.Any(Char.IsControl)||conditions.Any(Char.IsControl)||effect.Any(Char.IsControl)||
                action.Op=="press"&&effect.Length==0)throw new InvalidOperationException("现场核对条件不完整，未采纳提议。");
            p.SceneExpects=effect.Length>0||scope.IncludeText;
            object checkFile;p.NeedsFileComparison=packet.TryGetValue("fileEvidence",out checkFile)&&true.Equals(checkFile);
            if(p.NeedsFileComparison&&(receipt||action.Op!="press"||action.Bridge!=null))throw new InvalidOperationException("文件对照只支持普通单独按钮。");
            var selected=second.Items.Single(i=>i.key==action.Dest.Key);
            string stageId=SceneText(packet,"stageId")??"";
            if(stageId.Length>32||stageId.Any(Char.IsControl))throw new InvalidOperationException("请核对阶段编号。");
            object exploreFlag;bool explore=packet.TryGetValue("exploring",out exploreFlag)&&true.Equals(exploreFlag);
            object retreat;bool back=packet.TryGetValue("backtrack",out retreat)&&true.Equals(retreat);
            if(back&&(explore||!(action.Op=="tab"||action.Op=="branch"&&action.Value=="collapse")))throw new InvalidOperationException("返回只允许收起或切回原页签。");
            if(explore&&!(action.Op=="tab"||action.Op=="branch"&&action.Value=="expand"))throw new InvalidOperationException("探路只允许展开或切换页签。");
            string goalSlot=SceneText(packet,"goalSlot");
            string routeGoal=SceneText(packet,"routeGoal")??"",routeWhy=SceneText(packet,"routeWhy")??"";
            if((explore||back)&&(routeGoal.Length==0||routeGoal.Length>120||routeGoal.Any(Char.IsControl)||
                routeWhy.Length==0||routeWhy.Length>180||routeWhy.Any(Char.IsControl)))
                throw new InvalidOperationException("导航缺少原目标或依据，请重新观察。");
            object stableCount;
            int settle=packet.TryGetValue("settle",out stableCount)&&stableCount is int?(int)stableCount:1;
            if(settle<1||settle>3||settle>1&&effect.Length==0)throw new InvalidOperationException("连续回读条件不完整。");
            string purpose=explore||back?"为查找「"+routeGoal+"」，本次只"+
                (back?"返回上一层":(action.Op=="tab"?"切换到":"展开")+"「"+selected.label+"」")+"，之后重新观察。":"";
            bool cross=!String.IsNullOrEmpty(goalSlot)&&goalSlot!=selected.key.Substring(0,1);
            if(cross&&(!back&&!explore||!scope.Windows.Any(w=>w.Slot==goalSlot)))throw new InvalidOperationException("原目标窗口不在本次导航共享范围内。");
            object rebound;bool reused=packet.TryGetValue("rebound",out rebound)&&true.Equals(rebound);
            string editKind=SceneText(packet,"goalEdit");object old;
            string origin=packet.TryGetValue("originalGoal",out old)&&old is int&&(int)old>=1&&(int)old<=48?old.ToString():"";
            string editLabel=editKind=="added"?"新增目标":editKind=="replaced"?"替换原目标 "+origin:editKind=="first"?"仅调整优先级":"";
            string stepEdit=SceneText(packet,"stepEdit"),editFor=SceneText(packet,"editFor")??"";
            if(editFor.Length>32||editFor.Any(Char.IsControl))throw new InvalidOperationException("请核对原步骤号。");
            if(stepEdit=="compensate")editLabel="恢复 "+editFor+" 之前的控件状态，仅此一项，不撤销业务结果";
            else if(stepEdit=="satisfy")editLabel="补齐步骤 "+editFor+" 的前置条件，本次只改这一处";
            else if(stepEdit=="insert")editLabel="新插入的步骤，在 "+editFor+" 之前执行";
            else if(stepEdit=="reissue")editLabel="上次未派发的 "+editFor+" 换用新编号，本次仅核对这一项";
            else if(stepEdit=="replace")editLabel="替换原步骤 "+editFor;
            else if(stepEdit=="depend")editLabel="前置步骤已调整";
            else if(stepEdit=="first")editLabel="优先处理此步骤";
            else if(stepEdit=="add")editLabel="新加入的步骤";
            bool edited=editLabel.Length>0;
            object fix;bool correction=packet.TryGetValue("correction",out fix)&&true.Equals(fix);
            object number;string goalName=packet.TryGetValue("goalNumber",out number)&&number is int&&(int)number>=1&&(int)number<=48?
                "目标 "+number+" · ":"";
            p.SceneConditions=(receipt?"必须核实匹配的独立业务回执。没有适配器不会调用按钮。"+Environment.NewLine:"")+(stageId.Length>0?"阶段 "+stageId+" · 本步后还须核对阶段目标。"+Environment.NewLine:"")+(purpose.Length>0?purpose+Environment.NewLine+"依据："+routeWhy+Environment.NewLine:"")+goalName+(edited?editLabel+"。请核对当前目标和预期。"+Environment.NewLine:"")+(correction&&stepEdit!="compensate"?"原来已满足的状态又发生了变化。请确认是否仍希望调整当前目标。"+Environment.NewLine:"")+
                (goalName!=""&&!correction?"按照目标状态拟定，当前只调整这一处。"+Environment.NewLine:"")+
                (cross?"本步只在窗口 "+selected.key.Substring(0,1)+" 导航。最终目标仍在窗口 "+goalSlot+"，须回到该窗口重新观察。"+Environment.NewLine:"")+
                (reused?"已接续或换过授权，请核对当前窗口和对象。先前进度不保证本次状态。"+Environment.NewLine:"")+
                (back?"原路返回：仅切回已观察的页签或收起刚展开的入口。不会撤销已完成的内容。"+Environment.NewLine:"")+
                (selected.group.Length==0?"":"所在分组："+selected.group+Environment.NewLine)+
                (conditions.Length==0?"":"执行前需满足："+conditions+Environment.NewLine)+
                (effect.Length==0?"":"执行后须"+(settle>1?"连续 "+settle+" 轮":"")+"同时满足："+effect+Environment.NewLine)+
                (veto.Length==0?"":"以下任一状态出现时暂停："+veto+Environment.NewLine);
            if(p.NeedsFileComparison)p.SceneConditions+="请选择原文件；取消文件选择会结束共享。文字核对可选，不能证明业务已提交。"+Environment.NewLine;
            p.CheckScene=valid=>{
                Func<bool> eligible=()=>ValidScene(scope)&&valid();
                if(!eligible()||scope.Capture(eligible).Stamp!=observed||!eligible())
                    throw new InvalidOperationException("共享现场或前置条件已变化。未沿用原审批，请重新观察。");
            };
            mode.SelectedIndex=2;BindRows(snapshot);list.Items.Clear();
            listOrigin=0;firstUnsent=-1;listNumbers=p.DisplayNumbers;plan=p;
            var step=p.Current;list.Items.Add(new ListViewItem(new[]{step.Dest.Caption,step.Action,step.Predicted,"待核对"}));
            stage.Text=step.Preview;State("review",edited?goalName+editLabel+"。请核对当前步骤再执行。":correction?goalName+"状态已变化，建议纠正一次。请核对当前控件和预期后再执行。":cross?"仅在 "+selected.key.Substring(0,1)+(back?" 返回上一层；":" 展开或切页；")+"随后重新观察 "+goalSlot+" 的目标。核对后仅执行这一步。":back?"准备返回上一层。确认后只导航一步，再观察原目标。":explore?purpose:goalName+"模型提议一步。请核对应用和目标，再点「核对并执行」。Esc 停止。",0,1);
            emit(new{kind="flow-scene-reply",lease,id=request,status="ok"});
        }catch(Exception e){
            if(live())notice.Text=Reason(e);
            var failure=e as SharedScene.ReadFailure;
            string issue=failure!=null?failure.Code:!live()?"scene-expired":e is Surface.TextOverflow?"text-limit":"read-interrupted";
            if(!ended)emit(new{kind="flow-scene-reply",lease,id=request,status="blocked",reason=issue});
        }finally{readingScene=null;building=false;if(!ended)Buttons();}
    }
}
