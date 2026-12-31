using System;
using System.Linq;
using System.Drawing;
using System.Collections.Generic;
using System.Diagnostics;
using System.Speech.Recognition;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

sealed partial class Studio {
    volatile FlowDesk desk;
    void OpenDesk(Dictionary<string,object> packet=null){
        object access,q;bool request=packet!=null&&packet.TryGetValue("access",out access)&&true.Equals(access);
        string query=request&&packet.TryGetValue("query",out q)?q as string:null;
        object key;string accessId=request&&packet.TryGetValue("request",out key)?key as string:null;
        if(desk!=null){desk.Activate();if(request)desk.RequestWindows(query,accessId);return;}
        if(applying||verifying||reading){if(request)Send(new{kind="flow-access",request=accessId,state="busy"});Status("请等当前操作结束，再打开连续任务。","busy");return;}
        var prior=win;Lab();
        using(var d=new FlowDesk(Send,online,()=>Recognizer(true),prior)){
            d.PlaybackActive=()=>speaker!=null||time.ElapsedMilliseconds<echoUntil;d.HaltPlayback=Quiet;d.SpeakProgress=Speak;
            desk=d;
            if(request)d.Shown+=(s,e)=>d.BeginInvoke(new Action(()=>d.RequestWindows(query,accessId)));
            try{d.ShowDialog(this);}finally{desk=null;}
        }
    }
}

sealed partial class FlowDesk : Form {
    readonly Action<object> emit;
    readonly Func<SpeechRecognitionEngine> voiceFactory;
    readonly Color ink=Color.FromArgb(24,41,61),green=Color.FromArgb(11,115,103);
    readonly Panel body=new Panel();
    readonly Panel viewport=new Panel{AutoScroll=true};
    readonly Dictionary<Control,Rectangle> slotsLayout=new Dictionary<Control,Rectangle>();
    readonly Button haltButton=new Button();
    readonly Label grantStatus=new Label{TextAlign=ContentAlignment.MiddleLeft,UseMnemonic=false,AutoEllipsis=true,Visible=false};
    readonly Button grantEnd=new Button{Text="结束共享",FlatStyle=FlatStyle.Flat,Visible=false};
    readonly Button grantMore=new Button{Text="续时 / 加量",FlatStyle=FlatStyle.Flat,Visible=false};
    static NumericUpDown GrantAmount(Form dlg,int y,string name,int initial,int max,bool enabled){
        var caption=new Label{Text=name,UseMnemonic=false,Enabled=enabled};caption.SetBounds(18,y+3,352,31);
        var amount=new NumericUpDown{Maximum=enabled?Math.Max(0,max):0,Enabled=enabled&&max>0,AccessibleName=name};
        amount.Value=Math.Min(initial,amount.Maximum);amount.SetBounds(375,y,152,33);
        dlg.Controls.AddRange(new Control[]{caption,amount});return amount;
    }
    bool MayExtend(SharedScene scope){
        return ValidScene(scope)&&!busy&&!building&&!ended&&!exitRequested&&detail==null&&plan==null&&
            readingScene==null&&canvasReview==null&&scope.Turn==null&&scope.RenewalId==null&&!HasWords;
    }
    void ExtendGrant(){
        var scope=sharedScene;if(!MayExtend(scope))return;
        int rev=revision;var canvas=scope.Canvas;bool images=canvas!=null||scope.LookSlots.Length>0;
        int left=scope.ReadLimit-scope.Reads,pictures=canvas==null?scope.Looks:canvas.ImageLimit-canvas.Images;
        int seconds=(int)Math.Max(0,(scope.Until-clock.ElapsedMilliseconds+999)/1000);
        using(var dlg=new SceneDialog{Text="追加当前共享额度",ClientSize=new Size(558,396),Font=Font,StartPosition=FormStartPosition.CenterParent,
            FormBorderStyle=FormBorderStyle.FixedDialog,MinimizeBox=false,MaximizeBox=false}){
            var note=new Label{UseMnemonic=false,Text=grantStatus.Text+Environment.NewLine+
                "以下为追加量，0 表示不增加。沿用当前窗口和范围，不增加操作权限。"};note.SetBounds(18,12,520,82);dlg.Controls.Add(note);
            var minutes=GrantAmount(dlg,99,"追加分钟（剩余合计不超过 60 分钟）",3,(3600-seconds)/60,true);
            var reads=GrantAmount(dlg,142,"追加读取次数（剩余合计不超过 4096 次）",48,4096-left,true);
            var photos=GrantAmount(dlg,185,images?"追加取图次数（图片会保留为会话附件）":"未开放图片，不能追加",0,64-pictures,images);
            var calls=GrantAmount(dlg,228,scope.Advice?"追加模型请求次数（可能计费）":"未开放现场推理，不能追加",0,60-scope.Models,scope.Advice);
            var warning=new Label{UseMnemonic=false,Text="模型请求、图片默认不增加。原共享到期即失效，Esc 结束共享。已发动作不会重置或重试。"};warning.SetBounds(18,273,518,55);dlg.Controls.Add(warning);
            var back=new Button{Text="返回",DialogResult=DialogResult.Cancel};back.SetBounds(233,339,116,38);
            var yes=new Button{Text="追加所选额度",DialogResult=DialogResult.OK,FlatStyle=FlatStyle.Flat,BackColor=green,ForeColor=Color.White};yes.SetBounds(362,339,168,38);
            dlg.Controls.AddRange(new Control[]{back,yes});dlg.ActiveControl=back;dlg.CancelButton=back;detail=dlg;
            EventHandler tick=(sender,e)=>{
                if(!ValidScene(scope)||!Current(rev)){yes.Enabled=false;note.Text="原共享已结束或现场已改变。本次未追加。请返回并重新共享。";return;}
                note.Text=grantStatus.Text+Environment.NewLine+"以下为追加量；0 不增加。只适用原有范围。";
            };
            timer.Tick+=tick;
            bool accepted;try{accepted=dlg.ShowDialog(this)==DialogResult.OK;}finally{timer.Tick-=tick;FinishDialog(dlg);}
            if(!accepted)return;
            if(!Current(rev)||!MayExtend(scope)){notice.Text="原共享已改变或到期，未追加。";return;}
            int extraMinutes=(int)minutes.Value,extraReads=(int)reads.Value,extraImages=(int)photos.Value,extraCalls=(int)calls.Value;
            if(extraMinutes+extraReads+extraImages+extraCalls==0){notice.Text="本次未追加任何额度。";return;}
            scope.PendingReads=scope.ReadLimit-scope.Reads+extraReads;scope.PendingMinutes=extraMinutes;
            scope.PendingImages=(canvas==null?scope.Looks:canvas.ImageLimit-canvas.Images)+extraImages;
            scope.PendingCalls=scope.Advice?scope.Models+extraCalls:0;
            scope.RenewalId=Guid.NewGuid().ToString("D");scope.RenewalUntil=clock.ElapsedMilliseconds+4000;
            UpdateGrantBar();notice.Text="等待当前会话确认额度。";
            emit(new{kind="flow-scene-extend",lease=scope.Id,id=scope.RenewalId,serial=scope.Renewals+1,minutes=extraMinutes,
                reads=extraReads,images=extraImages,calls=extraCalls,canvasLeft=canvas==null?0:canvas.ImageLimit-canvas.Images});
        }
    }
    bool grantVisible;
    void UpdateGrantBar(){
        var scope=sharedScene;bool active=scope!=null;
        if(grantVisible!=active){
            grantVisible=active;grantStatus.Visible=grantEnd.Visible=grantMore.Visible=active;LayoutDesk();
        }
        if(!active){grantStatus.Text="";return;}
        grantMore.Text=GroupOpen&&manualDesk?"回到任务":"续时 / 加量";grantMore.Enabled=GroupOpen&&manualDesk||MayExtend(scope);
        var canvas=scope.Canvas;string modeText,resources;
        if(canvas!=null){
            modeText=canvas.Desktop?"全部屏幕 · 只读":canvas.Pool!=null?"程序 · "+String.Join("、",canvas.Pool.Keys):canvas.Other!=null?"A → B · 系统拖放一次":canvas.SystemMode?"A · 系统输入一次":canvas.Timeline?"A · 画面及区域时序":"A · 画面";
            resources=(canvas.Timeline?"图片和时序共余 ":"模型取图余 ")+Math.Max(0,canvas.ImageLimit-canvas.Images);
        }else{
            modeText=(scope.Windows.Length>6?scope.Windows.Length+" 窗":String.Concat(scope.Windows.Select(w=>w.Slot)))+" · "+(scope.Advice?(scope.IncludeText?"现场推理＋文字":"现场推理 · 仅控件"):scope.Initial!=null?"控件＋新窗标题":scope.IncludeText?"控件＋文字":"控件");
            resources=(scope.LookSlots.Length>0?"补图 "+(scope.LookSlots.Length>6?scope.LookSlots.Length+" 窗":scope.LookSlots)+" 余 "+scope.Looks+"  ·  ":"")+
                (scope.FollowThrough?"连续送审 · ":"")+(scope.Advice?(scope.ModelMode=="dual"?"双模型":scope.ModelMode=="duplicate"?"同号，仅主模型":scope.ModelMode=="selective"?"按需复核":"模型")+"余 "+scope.Models+" 次":"")+
                (scope.Talk?(scope.Turn!=null?" · 正在问答":" · 可问现场"):scope.Narrate?" · 播报开启":"");
        }
        long seconds=Math.Max(0,(scope.Until-clock.ElapsedMilliseconds+999)/1000);
        grantStatus.Text="共享中  ·  "+modeText+"  ·  "+seconds+" 秒 · 读取余 "+Math.Max(0,scope.ReadLimit-scope.Reads)+" 次"+
            (String.IsNullOrEmpty(resources)?"":Environment.NewLine+resources);
        grantStatus.AccessibleName=grantStatus.Text;
        OverviewStatus();
    }
    // Keep Esc and the most recent receipt outside the scrolling form. The original
    // coordinates are immutable so repeated resizes never accumulate offsets.
    void ArrangeDesk(){
        Controls.Add(viewport);viewport.Controls.Add(body);
        foreach(Control c in body.Controls.Cast<Control>().ToArray()){
            if(c.Top<44||c==notice)Controls.Add(c);
            else slotsLayout.Add(c,c.Bounds);
        }
        grantStatus.ForeColor=ink;grantStatus.BackColor=Color.FromArgb(224,241,238);
        grantMore.AccessibleName="追加共享额度或返回模型任务";
        grantEnd.BackColor=Color.FromArgb(139,50,46);grantEnd.ForeColor=Color.White;grantEnd.FlatAppearance.BorderSize=0;
        grantEnd.Click+=(s,e)=>EndScene("已结束共享。请按原记录核对已发操作。");
        grantMore.BackColor=Color.FromArgb(223,233,240);grantMore.ForeColor=ink;grantMore.FlatAppearance.BorderSize=0;
        grantMore.Click+=(s,e)=>{if(GroupOpen&&manualDesk){manualDesk=false;LayoutDesk();return;}ExtendGrant();};Controls.Add(grantMore);
        Controls.Add(grantStatus);Controls.Add(grantEnd);
        SetupOverview();
        SizeChanged+=(s,e)=>LayoutDesk();LayoutDesk();
    }
    void LayoutDesk(){
        if(WindowState==FormWindowState.Minimized)return;
        int width=ClientSize.Width,height=ClientSize.Height;
        bool narrow=width<956+SystemInformation.VerticalScrollBarWidth;
        int top=narrow?83:46,foot=narrow?85:76;
        if(grantVisible){
            int buttonTop=narrow?top+58:top+6;
            grantStatus.SetBounds(18,top,width-(narrow?36:GroupOpen||executingProgram!=null?466:284),54);
            pauseProgram.SetBounds(width-435,buttonTop,170,38);
            grantMore.SetBounds(width-257,buttonTop,112,38);grantEnd.SetBounds(width-138,buttonTop,118,38);
            top+=narrow?100:60;
        }
        pauseProgram.Visible=grantVisible&&(GroupOpen||executingProgram!=null);
        haltButton.SetBounds(width-138,9,118,34);
        banner.SetBounds(181,11,narrow?width-330:328,32);
        suppressEcho.Location=narrow?new Point(20,46):new Point(513,13);
        listen.Location=narrow?new Point(222,46):new Point(710,13);
        notice.SetBounds(16,height-foot+3,width-32,foot-9);
        viewport.SetBounds(0,top,width,Math.Max(1,height-foot-top));
        var scroll=viewport.AutoScrollPosition;viewport.SuspendLayout();body.SuspendLayout();
        try{
            body.Size=narrow?new Size(624,1294):new Size(Math.Min(976,width-SystemInformation.VerticalScrollBarWidth),642);
            foreach(var pair in slotsLayout){
                var r=pair.Value;int x=r.Left,y=r.Top,w=r.Width;
                if(!narrow)y-=44;
                else if(y<80){y-=44;if(x>=620){x-=600;y+=38;}}
                else if(y<120){
                    y-=6;
                    if(x>=720)x-=344;
                    else if(x>=365){x-=350;y+=38;}
                }else if(y<566){
                    if(x<486)y+=y<448?32:449;
                    else{x-=466;y+=y<526?362:490;}
                }else if(y<606){
                    y+=490;if(x>=684){x-=664;y+=38;}else if(pair.Key==goal)w=490;
                }else if(y<648){
                    y+=528;if(x>=547){x-=527;y+=38;}
                }else{y+=562;if(x>=544){x-=380;y+=38;}}
                pair.Key.SetBounds(x,y,w,r.Height);
            }
        }finally{body.ResumeLayout();viewport.ResumeLayout();}
        viewport.AutoScrollPosition=new Point(0,-scroll.Y);
        OverviewLayout();
    }
    int listOrigin,firstUnsent=-1;
    int[] listNumbers;
    void HideReadings(){
        for(int i=0;i<list.Items.Count;i++){
            var row=list.Items[i];row.Text="原 "+(listNumbers!=null&&i<listNumbers.Length?listNumbers[i]:listOrigin+i+1)+(firstUnsent>=0&&i>=firstUnsent?" / 余项 "+(i-firstUnsent+1):"");row.ToolTipText="";
            if(row.SubItems.Count>2)row.SubItems[2].Text="";
        }
        stage.Text="";
    }
    void ClearSteps(){
        if(busy||building)return;
        webBinding=null;pendingRoute=null;
        Stop();DropRows();ForgetBackup();ForgetRest();loadedName=loadedStamp=null;restoredPartial=false;restoredOffset=0;recorded=null;Edit("");literal.Clear();list.Items.Clear();stage.Text="";
        RefreshTicket(true);
        if(!held&&!hasTail)State("ready","步骤和预演已清空。另选控件可开始新任务。");
    }
    string AfterStop(){
        if(busy)return "已撤销后续步骤。当前调用可能已发出，请等待核对。";
        if(hasDialog)return "已暂停。原弹窗已经核对，点「继续另存」选择新路径，或点「待核对上次」结束。";
        if(lastHold=="business")return "已停止。请按原操作号「查业务回执」。";
        if(lastHold=="web-unknown")return "上次导航未核实。请查看受控网页后核对上次，不会再次导航。";
        if(held)return "上次操作待核对。若没有「继续另存」，请检查原应用，不能重新打开或保存。";
        if(remainder!=null)return "已停止，点「改口与回看」按余项号更正，或点「续做剩余」取回未派发项。";
        if(hasTail)return "已停止，点「恢复断点」核对未派发步骤。";
        return "已停止。已写入的内容保留；继续前请重新预演。";
    }
    readonly ComboBox first=new ComboBox(),second=new ComboBox(),target=new ComboBox(),verb=new ComboBox(),source=new ComboBox(),recipes=new ComboBox(),mode=new ComboBox();
    readonly TextBox literal=new TextBox(),goal=new TextBox(),editor=new TextBox();
    readonly CheckBox listen=new CheckBox();
    readonly Label hint=new Label(),selection=new Label(),stage=new Label(),banner=new Label();
    readonly Label groupMode=new Label();
    int previousMode=-1;
    readonly Button play=new Button(),learn=new Button(),prepare=new Button(),share=new Button(),ask=new Button();
    readonly ListView list=new ListView();
    readonly ProgressBar progress=new ProgressBar();
    readonly Stopwatch clock=Stopwatch.StartNew();
    readonly System.Windows.Forms.Timer timer=new System.Windows.Forms.Timer{Interval=250};
    List<FlowField> fields=new List<FlowField>();
    FlowPlan plan;string token;long until;bool internalEdit,busy,building;
    string nextTicket;
    int guided;volatile int revision;volatile bool ended;
    readonly List<string> incoming=new List<string>();
    T Place<T>(T c,int x,int y,int w,int h,string label="") where T:Control {
        c.SetBounds(x,y,w,h);c.Text=label;body.Controls.Add(c);
        var box=c as ComboBox;if(box!=null){box.DropDownStyle=ComboBoxStyle.DropDownList;box.IntegralHeight=false;box.DropDownHeight=280;box.DropDownWidth=Math.Max(w,430);}
        var l=c as Label;if(l!=null){l.TextAlign=ContentAlignment.MiddleLeft;l.UseMnemonic=false;l.AutoEllipsis=true;}
        return c;
    }
    Label TextAt(int x,int y,int w,string text){return Place(new Label(),x,y,w,28,text);}
    Button ActionAt(int x,int y,int width,string label,Action act,Button b=null,bool main=false){
        b=Place(b??new Button(),x,y,width,33,label);b.FlatStyle=FlatStyle.Flat;b.FlatAppearance.BorderSize=0;
        b.ForeColor=main?Color.White:ink;b.BackColor=main?green:Color.FromArgb(223,233,240);b.Click+=(s,e)=>act();return b;
    }
    void Head(int x,int y,string text){var h=TextAt(x,y,410,text);h.Font=new Font(Font,FontStyle.Bold);h.ForeColor=green;}
    internal FlowDesk(Action<object> post,bool online,Func<SpeechRecognitionEngine> createVoice,Surface prior){
        linked=online;emit=post;voiceFactory=createVoice;Text="Pulse · 连续任务";ForeColor=ink;BackColor=Color.FromArgb(246,249,251);
        Font=new Font("Microsoft YaHei UI",10);AutoScaleMode=AutoScaleMode.None;StartPosition=FormStartPosition.CenterParent;
        KeyPreview=true;MinimumSize=new Size(675,480);var bounds=Screen.FromPoint(Cursor.Position).WorkingArea;
        ClientSize=new Size(Math.Min(984,bounds.Width-50),Math.Min(779,bounds.Height-62));
        body.Size=new Size(976,770);
        var title=Place(new Label(),20,10,154,36,"连续任务");title.Font=new Font(Font.FontFamily,16,FontStyle.Bold);
        Place(banner,181,13,328,30,"只读预演开始 · 数据留在本机");banner.ForeColor=green;
        Place(listen,710,13,120,30,"中文语音");listen.CheckedChanged+=(s,e)=>ToggleMic();
        ActionAt(838,10,118,"停止  Esc",()=>Stop(),haltButton,true).BackColor=Color.FromArgb(171,55,55);
        // The bank selector shares the same four visible positions across all groups.
        ActionAt(195,46,136,"接入弹窗 / 返回",LinkDialog);
        BuildChooser();RecoveryBar();
        ActionAt(620,46,124,"另存核对",SaveAsReview,saveExternal);
        ActionAt(722,83,105,"刷新列表",RefreshList);ActionAt(837,83,119,"共享给模型",ShareOptions,share,true);share.Enabled=online;
        var actionsTitle=TextAt(20,127,80,"2   动作");actionsTitle.Font=new Font(Font,FontStyle.Bold);actionsTitle.ForeColor=green;
        ActionAt(100,122,106,"浏览列表",ChooseList);ActionAt(212,122,109,"按列转填",ChooseColumns,columnAction);
        ActionAt(327,122,135,"续做剩余",ContinueRemaining,rest);RestButton();var reviewTitle=TextAt(486,127,145,"3   预演与回读");reviewTitle.Font=new Font(Font,FontStyle.Bold);reviewTitle.ForeColor=green;
        ActionAt(636,122,139,"网页来源 / 示范",BrowseWeb,browseWeb);
        ActionAt(786,122,170,"诊断余项偏差",DiagnoseRemaining,diagnose);
        Place(target,20,161,311,30);Place(verb,340,161,122,30);
        target.DropDownWidth=680;
        target.AccessibleName="目标控件";verb.AccessibleName="动作";
        Place(literal,20,198,311,29);literal.MaxLength=160;literal.AccessibleName="填写内容";
        Place(source,20,198,311,30);source.Visible=false;source.AccessibleName="转填来源";
        source.DropDownWidth=680;
        target.SelectedIndexChanged+=(s,e)=>{SelectionFence();UpdateVerbs();};verb.SelectedIndexChanged+=(s,e)=>InputMode();
        ActionAt(340,195,122,"添加到步骤",Append);
        Place(selection,20,229,314,28,"选择窗口后点「读取控件」。");
        ActionAt(340,227,122,"查找控件",FindField);
        Place(editor,20,260,442,139);editor.Multiline=true;editor.ScrollBars=ScrollBars.Vertical;editor.WordWrap=false;editor.MaxLength=FlowLimits.Script;
        editor.ScrollBars=ScrollBars.Both;editor.AcceptsReturn=true;editor.AccessibleName="步骤，每行一个";
        editor.TextChanged+=(s,e)=>{if(!internalEdit){draftNumbers=null;ConnectDraft(null);correctionVersion=null;intention++;InvalidatePlan(hasTail?"步骤已改动，已解除与原断点的关联。请点「恢复断点」重新核对，或明确放弃余项。":"步骤已改动，请重新预演。");}};
        Place(hint,20,400,305,49,"选中页签或滚动后点「添加下一页」\r\n示例：下一页：A的城市填为上海");
        ActionAt(330,406,132,"添加下一页",NewPageLine);
        Place(list,486,161,470,238);list.View=View.Details;list.FullRowSelect=true;list.GridLines=false;list.HideSelection=false;list.MultiSelect=false;list.HeaderStyle=ColumnHeaderStyle.Nonclickable;
        list.Columns.Add("目标",156);list.Columns.Add("动作",96);list.Columns.Add("预期值",105);list.Columns.Add("回读",106);list.AccessibleName="预演及每步结果";
        list.ShowItemToolTips=true;list.SelectedIndexChanged+=(s,e)=>{if(plan!=null&&list.SelectedIndices.Count>0){int i=list.SelectedIndices[0];if(i>=plan.Index&&i<plan.Steps.Count)stage.Text=plan.Steps[i].Preview;}};
        Place(mode,486,410,172,30);mode.Items.AddRange(new object[]{"预演 · 只读","引导 · 标出位置","执行 · 逐步确认","后台 · 批量填写"});if(online)mode.Items.AddRange(new object[]{"流式 · 按步放行","网页 · 成组转填"});mode.Items.Add("连续 · 状态操作");mode.SelectedIndex=0;mode.AccessibleName="执行方式";
        Place(groupMode,486,410,172,30,"整组确认 · 逐项回读");groupMode.Visible=false;
        mode.SelectedIndexChanged+=(s,e)=>{
            if(busy||nextTicket!=null||building&&plan!=null)Stop();if(pointer!=null)pointer.Close();guided=0;
            if(plan!=null&&plan.Index<plan.Steps.Count&&plan.Index<list.Items.Count){
                list.SelectedItems.Clear();list.Items[plan.Index].Selected=true;list.Items[plan.Index].EnsureVisible();
                stage.Text="下一执行步 "+(plan.Index+1)+"："+plan.Current.Preview;
            }
            Buttons();
        };
        ActionAt(665,407,89,"只读预演",Preview,prepare,true);ActionAt(761,407,195,"只读预演",Apply,play,true);
        Place(progress,486,451,470,6);progress.Maximum=FlowLimits.Steps;
        var skillsTitle=TextAt(20,455,113,"4   示范技能");skillsTitle.Font=new Font(Font,FontStyle.Bold);skillsTitle.ForeColor=green;
        ActionAt(139,448,154,"载入示范",LoadRecording,recordDraft);
        ActionAt(304,448,158,"版本与改绑",SkillHistory);
        Place(recipes,20,487,185,30);recipes.DropDownStyle=ComboBoxStyle.DropDown;recipes.MaxLength=36;recipes.AccessibleName="技能名称";
        ActionAt(212,484,75,"载入",LoadSkill);ActionAt(294,484,77,"保存",SaveSkill);ActionAt(379,484,83,"删除",DeleteSkill);
        ActionAt(20,526,103,"字段示范",Demonstrate,learn);ActionAt(130,526,105,"动作示范",DemonstrateActions,recordAction);ActionAt(242,526,104,"文件回执",ReviewFile);ActionAt(353,526,109,"清空步骤",ClearSteps);
        Place(stage,486,466,470,58,"预演显示来源、目标和即将填写的内容。选择行可查看详情。");
        ActionAt(486,526,113,"读取控件",ReadControls);
        ActionAt(605,526,120,"规划固定清单",AskPlan,ask);ask.Enabled=online;
        ActionAt(731,526,113,"协作配对",PairRoles,pairRoles);
        ActionAt(850,526,106,"操作说明",Help);
        TextAt(20,569,93,"任务描述");Place(goal,113,571,563,32);goal.MaxLength=FlowLimits.Goal;goal.AccessibleName="模型规划目标，修改后取消旧动作";
        ActionAt(684,568,121,"本地规划",LocalPlan);
        ActionAt(815,568,141,"恢复上份草稿",RestoreDraft);
        goal.TextChanged+=(s,e)=>{if(!internalEdit){intention++;Remember();correctionVersion=null;webBinding=null;pendingRoute=null;loadedName=loadedStamp=null;InvalidatePlan("目标已更新，旧方案已撤销。请重新规划。");Edit("");}};
        VoiceControls();groupWords=HasWords;heardWords.TextChanged+=(s,e)=>groupWords=HasWords;
        SetupLinks();Place(notice,20,689,932,65);notice.ForeColor=ink;
        notice.AccessibleName="操作提示及核对结果，可选中文本浏览";ArrangeDesk();
        KeyDown+=(s,e)=>{if(e.KeyCode==Keys.Escape){e.SuppressKeyPress=true;Stop();}};
        timer.Tick+=(s,e)=>{
            if(sharedScene!=null&&sharedScene.Recent!=null&&sharedScene.Recent.Expired)sharedScene.Recent=null;
            if(sharedScene!=null&&!ValidScene(sharedScene))EndScene("现场共享已到期。如需继续，请重新共享。");
            if(sharedScene!=null&&sharedScene.RenewalId!=null&&clock.ElapsedMilliseconds>=sharedScene.RenewalUntil)
                EndScene("未收到额度回执，已结束原共享。请重新核对窗口和剩余额度。");
            VoiceTick();UpdateGrantBar();
            ExpireRoles();
            if(exitRequested&&!busy&&releasing==null){Close();return;}
            if(token!=null && clock.ElapsedMilliseconds>=until)InvalidatePlan("共享或规划已到期，请重新发起。");
                if(pendingRoute!=null&&clock.ElapsedMilliseconds>=pendingRoute.Until)pendingRoute=null;
            if(plan!=null&&plan.Expired&&!busy)InvalidatePlan(ExpiryHint());
            else WebCountdown();
        };
        Shown+=(s,e)=>{
            RefreshList();ReloadNames();timer.Start();
            if(prior!=null){var w=first.Items.Cast<Surface>().FirstOrDefault(x=>x.SameWindow(prior));if(w!=null)first.SelectedItem=w;}
            RefreshTicket(true);
        };
        FormClosing+=(s,e)=>{
            EndScene("");
            ForgetRoles();CancelRoleScope();
            if(listen.Checked)listen.Checked=false;
            if(busy||releasing!=null){e.Cancel=true;exitRequested=true;Stop();return;}
            if(pointer!=null)pointer.Close();CancelExchange();ended=true;revision++;timer.Dispose();CloseMic();
            emit(new{kind="flow-cut"});State("closed","");
        };
    }
    readonly TextBox notice=new TextBox{ReadOnly=true,Multiline=true,ScrollBars=ScrollBars.Vertical,WordWrap=true,BorderStyle=BorderStyle.None,BackColor=Color.FromArgb(246,249,251)};
    string draft="",previousGoal="",loadedName,loadedStamp,draftName,draftStamp;
    bool draftPartial;int draftOffset;
    FlowStore.Edition remembered;
    volatile int bindings;int draftBindings;
    void ForgetBackup(){draft=previousGoal="";draftName=draftStamp=null;remembered=null;previousWeb=null;}
    void Remember(){
        if(String.IsNullOrWhiteSpace(editor.Text))return;
        if(remainder!=null&&remainder.Pinned){ForgetBackup();return;}
        draft=editor.Text;previousGoal=goal.Text;draftBindings=bindings;draftName=loadedName;draftStamp=loadedStamp;draftPartial=restoredPartial;draftOffset=restoredOffset;
        RememberWeb();
        try{remembered=FlowStore.Temporary(editor.Lines,fields);}catch{remembered=null;}
    }
    void RestoreDraft(){
        if(!CanStart()||draft==""){notice.Text="当前没有可恢复的草稿。";return;}
        string old=draft,previous=previousGoal,name=draftName,stamp=draftStamp;
        var savedWeb=previousWeb;
        bool wasPartial=draftPartial;int wasOffset=draftOffset;
        bool rebind=bindings!=draftBindings;
        if(rebind){
            if(remembered==null){notice.Text="原草稿缺少可复核的标识。请重新选择控件，不能沿用旧编号。";return;}
            InvalidatePlan("");int rev=revision;
            using(var remap=new SkillWindow("上份草稿",new[]{remembered},fields,Font)){
                detail=remap;
                try{
                    if(remap.ShowDialog(this)!=DialogResult.OK||remap.Draft==null||!Current(rev))return;
                    old=String.Join(Environment.NewLine,remap.Draft);
                }finally{detail=null;}
            }
        }
        ForgetBackup();Remember();InvalidatePlan("已恢复为草稿。请核对窗口及每一步再预演。");
        restoredPartial=wasPartial;restoredOffset=wasOffset;
        loadedName=name;loadedStamp=stamp;Edit(old);internalEdit=true;goal.Text=previous;internalEdit=false;mode.SelectedIndex=0;
        RestoreWeb(savedWeb,rebind);
    }
    void Help(){
        var contents=String.Join(Environment.NewLine+Environment.NewLine,new[]{
            "点击「共享给模型」→「窗口组或全部屏幕」。选择 1–6 个窗口，或单独确认全部屏幕（所有显示器，只读取图，不能执行操作）。只读也可能切到前台；输入须另行核对。手工任务先选 A，可按组再选 B–Z。新窗口标题、现场推理及系统输入各有独立入口。跨窗拖放先选 A 和 B，确认后会移动系统鼠标。输入会影响原应用，停止不代表撤销。选「共享画面 · 窗口 A」后回会话说明目标，模型会看图、选择区域并提出程序，无需读控件。先看绿色输入范围和动作上限。普通画面的橙色虚框是结果区。手工添加步骤时再点「读取控件」。",
            "找不到目标时，可请会话在同一帧标出图案候选，或比较两张画面中的变化。要观察闪光先后，另选「共享画面及区域时序 · 窗口 A」。每段占一次读取和一张图的额度，报告不授权点击。",
            "现场推理：在会话中说明目标，可要求确认后继续送审。还需本机勾选同名选项，每一步仍由你确认。整组条件达标只说明当时的界面状态。原文件对照需另行选文件，变化不代表已写入正确内容。",
            "开启语音问答后，说「问进度」「问下一步」读取本机记录，「问变化」比较共享控件。问现场可在同一现场 45 秒内追问，最多带上最近三轮。另授声画摘要并在会话中完成对照后，15 秒内可说「问声画」加问题。复核供应商、图片和声画摘要按需选择，模型请求可能计费。",
            "控件目标缺失时，可在会话中查看探路候选。若提示画面交接，保留原窗口 A，结束控件共享，再单独共享画面。只核对一次滚动；核对上次后，结束画面，按原窗口组合和原文字范围重新共享控件。可要求单步结果连续核对两轮或三轮。",
            "本机待办：输入 /pulse inbox 并刷新窗口。选择收件箱，填写「待办标题」等字段，再选「登记待办」并添加「业务核验」。请在本机查看结果。",
            "按列转填：选原生表格和接收窗口，输入编号列标题与编号。按列配对后预演，可逐步确认或连续核对同一行。恢复断点时从同一入口重读原编号。",
            "列表转填：先选列表和目标窗口。点「浏览列表」，勾选同时读取其他窗口。选目标输入框 → 取列表行，再选来源；「查找控件」可按名称和编号筛选。只填写行名，不选中原行。",
            "跨页归集：勾选「加密保留余项」。先添加「取网页行」，下一段用「换页取网页行」。每段完成后点「继续换网页」，单独核对一次导航，再点「只读预演」。",
            "逐步交接：清单开头可连续选「取网页行」，每行对应一个输入框。要先翻页或打开同站链接，请点「网页来源 / 示范」。想复用时先点「示范路线」，逐步确认后带回路线。预演配对时勾选保存网页提示，执行前点「保存」。预演中只读配对，过期后重读。末步可选「业务核验」或「打开另存为」。点「只读预演」，逐步确认或选「网页 · 成组转填」。成组只核对开头的网页项。例：A1<-web、B2<-A1、C7!receipt（三行）。另存示例：D5!save。只有读到原弹窗后才能点「继续另存」选新路径。业务结果未明时点「查业务回执」。普通点击只记派发。底部独立操作要求清单为空。",
            "协作配对：在任务描述中按标签写填写、转填、勾选等步骤。先在本机逐项选择，可只把未定字段及候选名称发给主模型。暂存后两分钟内可继续。",
            "本地规划示例：把A的姓名转填到B的姓名；B的城市填为上海。也可输入“使用技能 报表”。",
            "选 A，按需再选 B–Z，按组切换，读取后选择控件并添加步骤。可直接编辑左侧文本。",
            "复选框指定勾选状态，单选按钮、列表项和标签页用选中，滑块指定数值。逐步确认或选择「连续 · 状态操作」核对本组清单。切页后自动重读并停在预演。分段示例：选中标签页A的配送；下一页：A的城市填为上海。使用标签，不沿用上一页编号。滚动及按钮需单独确认。",
            "中途改口时按当前页剩余顺序计数。已核对和已派发未确认的项不再加入草稿。换窗后点「续做剩余」重新对应未派发的动作。固定清单有余项时，模型仅可建议重排。现场分段任务另走「共享给模型」→「共享现场」，回当前会话说明目标和窗口间的先后条件。可分段规划，混合填写、转填和状态操作。中途改最终目标，先在会话核对新增、移除和归档项。批次中断后，先核对原号；明确未派发的余项可换新编号单独核对。开始独立新任务可先点「清空步骤」。",
            "预演不修改应用。引导用截图标出下一处。逐步执行每次处理一项。后台填写只处理已确认的文本，不自动点按钮。流式需要先确认固定的填写清单，当前会话可以逐步推进，不能修改值。换窗、编辑或停止会作废现有预演。",
            "动作示范：选择按钮、滚动区或目标页签，等开始提示后到原窗口操作。滚动或切页后可继续示范下一段。最后回到起始页、重读并载入示范。按钮只能作为末步单独核对。",
            "字段示范：仅勾选所需字段。修改后离开该字段，等记录出现再继续。最后整理顺序，动态转填需单独选择。技能默认按唯一同名标签匹配；用「版本与改绑」载入旧草稿或更换字段，重新预演后同名保存。",
            "语音：「停止」「预演」「读取控件」「下一步」（引导）。其他话按分句进入听写框。可说“把城市改成南京”“取消勾选A的提醒”“把音量调到四十”。先在「改口与回看」核对未派发步号，再点「采用并预演」。跳过只限独立项。勾选降回声后再开麦会同时读取默认扬声器，仅在本机处理。共享和模型规划需主动选择。在确认窗点「返回」只取消本次确认，按 Esc 同时结束共享。普通控件共享不发图。另选「按需补看 A」时，受阻或刚核对结果时可发送 A 的完整客户区图及控件框。图片作为会话附件留存；30 秒内圈区比对会额外取一张，仅在本机比较。A 初始 3 张，多窗初始 6 张。顶部可「续时 / 加量」，不授权点击。断点与导航经验在「本机数据」管理。按图操作要另选「共享画面」。",
        });
        Confirm("连续任务 · 操作说明","按需向下滚动。点「返回」或「知道了」关闭说明，按 Esc 同时结束当前控件共享。",contents,"知道了");
    }
    void State(string status,string message,int done=0,int count=0,string evidence=null){
        UpdateGrantBar();
        bool caution=status=="uncertain"||status=="stopped"||status=="partial"||status=="review";
        banner.ForeColor=caution?Color.FromArgb(146,53,30):status=="complete"?green:ink;
        notice.ForeColor=caution?Color.FromArgb(124,48,22):ink;
        notice.Text=message;progress.Maximum=Math.Max(1,count);progress.Value=Math.Min(progress.Maximum,done);
        banner.Text=ProgramStopping?"暂停中 · 等待回执":PhaseName(status)+(count>0?"  ·  "+done+" / "+count+(evidence=="program-stage"?" 段已完成":evidence=="canvas-sequence"?" 项已见反馈":" 步已核对"):"");
        emit(new{kind="flow-state",phase=status,evidence,done,count,ticket=status=="stream"?nextTicket:null,waitingPage=scanningPage,later=plan!=null?plan.PendingCount:remainder!=null?remainder.Deferred.Length+(remainder.ByName?remainder.Lines.Length:0):0});Buttons();
    }
    static string PhaseName(string state){
        switch(state){
            case "ready":return "就绪";case "signal":return "等待画面或声音信号";case "stopped":return "已停止";case "reading":return "读取中";case "planning":return "正在生成建议";
            case "review":return "等待确认";case "running":return "正在逐步执行";case "uncertain":return "待人工核对";
            case "stream":return "流式 · 等待当前会话推进";
            case "partial":return "部分完成";case "complete":return "回读完成";case "guiding":return "只读引导";
            case "learning":return "等待结束示范";case "staged":return "步骤已生成，尚未执行";default:return "本地预演";
        }
    }
    bool Continuous {get{return mode.SelectedIndex==mode.Items.Count-1;}}
    bool ViaSession {get{return !Continuous&&mode.SelectedIndex==4;}}
    bool WebBatch {get{return linked&&!Continuous&&mode.SelectedIndex==5;}}
    static int GroupLength(FlowPlan p){
        if(p.Index>=p.Steps.Count)return 0;
        bool columns=p.Current.FromColumn;
        int n=0;foreach(var step in p.Steps.Skip(p.Index)){
            if(step.FromColumn!=columns||step.FromRow||step.Bridge!=null||step.Op=="press"||step.Op=="branch"||step.Op=="scroll")break;
            n++;if(step.Op=="tab")break;
        }
        return n;
    }
    Form webReviewForm;
    void WebCountdown(){
        var p=plan;if(p==null||busy)return;
        if(p.Input==null){
            if(webReviewForm!=null&&!webReviewForm.IsDisposed&&p.Index<p.Steps.Count&&p.Current.FromColumn)
                webReviewForm.Text="按列转填 · 核对同一行 · 预演剩 "+p.SecondsLeft+" 秒";
            return;
        }
        long left=Math.Max(0,p.Input.Until-clock.ElapsedMilliseconds);
        string time=(p.Collecting?"网页 "+p.WebPart+"/"+p.WebParts+" 余 ":"网页余 ")+(p.Inputs.Length-p.Index)+" 项 · 剩 "+((left+999)/1000)+" 秒";
        if(webReviewForm!=null&&!webReviewForm.IsDisposed)webReviewForm.Text="确认网页填写 · "+time;
        if(!SpeechPending&&!HasWords)banner.Text=time+" · 已核对 "+p.Index+"/"+p.Steps.Count;
    }
    string ExpiryHint(){
        if(plan.Input==null)return "预演已过期。请重新预演。";
        return "网页配对已过期。已核对 "+plan.Index+" 步，剩余 "+(plan.Steps.Count-plan.Index+plan.PendingCount)+" 步未执行。点「只读预演」重读原页。";
    }
    void Buttons(){
        bool grouping=plan!=null&&plan.GroupSteps!=null||applyingScene!=null&&applyingScene.GroupSteps!=null;
        groupMode.Visible=grouping;mode.Visible=!grouping;mode.Enabled=!grouping;
        if(!grouping&&!busy&&!building&&previousMode>=0){
            int old=previousMode;previousMode=-1;mode.SelectedIndex=old;
        }
        play.Visible=mode.SelectedIndex>0;
        bool ready=!busy&&!building&&plan!=null&&!plan.Expired&&plan.Index<plan.Steps.Count;
        var blocker=ready&&WebBatch?(plan.Input==null?plan.Current:null):ready&&Continuous&&GroupLength(plan)==0?plan.Current:
            ready&&!Continuous&&mode.SelectedIndex>=3?plan.Steps.Skip(plan.Index).FirstOrDefault(s=>s.NativeSource||s.Bridge!=null||s.Op!="fill"):null;
        play.Enabled=!SpeechPending&&!HasWords&&(mode.SelectedIndex==1||!held&&(!hasTail||SameDraft))&&nextTicket==null&&ready&&mode.SelectedIndex>0&&blocker==null;prepare.Enabled=!busy&&!building;
        reviewPrevious.Enabled=!busy&&!building;saveExternal.Enabled=!SpeechPending&&!HasWords&&!busy&&!building&&(!held||hasDialog)&&!hasTail&&remainder==null&&String.IsNullOrWhiteSpace(editor.Text);
        VoiceButtons();
        string number=ready?"第 "+(plan.Index+1)+" 步":"下一步";
        play.Text=mode.SelectedIndex==0?"只读预演":mode.SelectedIndex==1?"标出下一处":mode.SelectedIndex==2?"核对并执行"+number:
            WebBatch?(ready&&plan.Input!=null?"核对并填写 "+(plan.Inputs.Length-plan.Index)+" 项…":"仅限网页转填"):
            Continuous?(ready?(plan.Current.FromColumn?"核对本行 "+GroupLength(plan)+" 列":"核对本组 "+GroupLength(plan)+" 步"):"核对本组"):
            ViaSession?(nextTicket==null?"放行选定的填写步骤":"等待会话推进"):
            ready&&blocker==null?"确认填写 "+(plan.Steps.Count-plan.Index)+" 项":"确认整批填写";
        if(ready&&plan.GroupSteps!=null)play.Text="核对本组 "+plan.Steps.Count+" 项";
        if(blocker!=null)stage.Text=blocker.FromColumn?"请用逐步确认或「连续 · 状态操作」核对本行。":blocker.Bridge=="web"?"请选择逐步确认或「网页 · 成组转填」。":WebBatch?"当前不是网页取值。请切换到逐步确认或相应模式。":blocker.Dest.Key+" 需要单步确认。请切换「执行 · 逐步确认」。";
        learn.Enabled=!busy&&!building&&fields.Any(ControlState.Teachable);
        pairRoles.Enabled=!busy&&!building&&!ended&&detail==null;
        UpdateRecording();
        UpdateLinks();
        RestButton();
    }
    void Edit(string value){draftNumbers=null;ForgetRoles();webBinding=null;textRevision++;ConnectDraft(null);internalEdit=true;editor.Text=value;internalEdit=false;}
    void MarkRemaining(int start,bool unsure){
        firstUnsent=start+(unsure?1:0);
        for(int i=start;i<list.Items.Count;i++)list.Items[i].SubItems[3].Text=i==start&&unsure?"待核对":"未执行";
    }
    void InvalidatePlan(string message,bool preserve=false){
        if(executingProgram!=null)FenceProgram(null,null);
        if(!busy)SceneProgress(plan,"cancelled");
        CancelExchange();
        ResetAdvice();CancelRoleScope();
        ForgetRoles();
        if(scanningPage)selection.Text="新页读取已取消。点击「续做剩余」重新核对。";
        bool hadTicket=nextTicket!=null;nextTicket=null;revision++;voiceWindow.Cancel();if(detail!=null&&speechEditor==null)detail.Close();if(pointer!=null)pointer.Close();if(hadTicket||token!=null)emit(new{kind="flow-cut"});token=null;incoming.Clear();
        requestedOrder=null;
        int done=plan==null?0:plan.Index;int count=plan==null?0:plan.Steps.Count;
        if(preserve||busy){if(plan!=null)MarkRemaining(done,busy);HideReadings();}
        else if(!preserve&&!busy)list.Items.Clear();
        if(plan!=null)plan.ForgetInputs();plan=null;guided=0;stage.Text="";
        if(!ended)State(busy?"stopped":"ready",message,done,count);
    }
    internal void Stop(){
        var current=plan??applyingScene;
        int done=current==null?0:current.Index,count=current==null?0:current.Steps.Count;
        EndScene("");
        pendingRoute=null;
        InvalidatePlan("",true);HaltListeningTurn();if(HaltPlayback!=null)HaltPlayback();
        if(!busy)RefreshTicket();
        State("stopped",AfterStop(),done,count);
    }
    void SelectionChanged(){
        EndScene("");
        DropRows();Remember();pendingRoute=null;bindings++;selectedPage=null;InvalidatePlan("已换窗口。让模型看图可点「共享给模型」，手工编排请点「读取控件」。");fields=new List<FlowField>();
        target.Items.Clear();source.Items.Clear();verb.Items.Clear();literal.Clear();Edit("");selection.Text="可读控件，或直接共享画面";
    }
    void RefreshList(){
        if(!CanStart(false))return;
        var prior=SelectedSlots();SelectionChanged();PopulateWindows();
        var lost=String.Concat(prior.Where(c=>!SelectedSlots().Contains(c)));
        if(lost.Length>0){State("ready","无法核对窗口 "+lost+"，已取消对应选择。其余窗口保留，需重新读取。" );return;}
        State("ready","点「共享给模型」→「窗口组或全部屏幕」，确认后回会话说目标。用控件编排时点「读取控件」。");
    }
    bool CanStart(bool needFields=true){
        if(SpeechPending){notice.Text="输入正在启动、暂停或释放，请等状态稳定。";return false;}
        if(ended||exitRequested||busy||building){notice.Text="上一个调用还没返回。Esc 可停止后续步骤。";return false;}
        if(needFields&&fields.Count==0){notice.Text="请先选择窗口并读取控件。";return false;}return true;
    }
    bool Current(int rev){return !ended && rev==revision && !SpeechPending;}
    static string Reason(Exception e){
        if(e is OperationCanceledException)return "已过期或取消，后续不会继续。";
        if(e is System.IO.IOException||e is UnauthorizedAccessException)return "本地记录被占用或不可用，请关闭其他执行窗口并核对上次结果。";
        if((e is ArgumentException||e is InvalidOperationException)&&e.Message.Any(c=>c>127))return e.Message;
        return "窗口、控件或记录已不可用。请重新核对目标。";
    }
    async void ReadControls(){
        if(!CanStart(false))return;
        Dictionary<string,Surface> chosen;
        try{chosen=CurrentWindows();}catch(Exception e){notice.Text=Reason(e);return;}
        SelectionChanged();int rev=revision;building=true;State("reading","正在读取非密码控件…");
        try{
            var result=await Task.Run(()=>{
                var windows=chosen.Select(kv=>new Surface.FlowWindow(kv.Value,kv.Key,null,true)).ToArray();
                return windows.SelectMany(w=>w.Targets.Select(t=>new FlowField{Window=w,Item=t})).ToList();
            });
            if(!Current(rev))return;
            BindRows(result);
            State("ready","已读取窗口 "+SelectedSlots()+"。可添加动作，或点「共享给模型」让当前会话定位对象、核对变化并提议下一步。");
        }catch(Exception e){if(Current(rev))State("stopped",Reason(e));}
        finally{building=false;if(!ended)Buttons();}
    }
    void UpdateVerbs(){
        var f=target.SelectedItem as FlowField;verb.Items.Clear();if(f==null)return;
        verb.Items.AddRange(f.Item.Op=="fill"?new object[]{"填写","转填","取网页行","换页取网页行"}:f.Item.Op=="scroll"?new object[]{"下翻","上翻"}:
            f.Item.Op=="branch"?new object[]{"展开","收起"}:f.Item.InvokeRole!=null?new object[0]:
            f.Item.Op=="toggle"?new object[]{"勾选","取消勾选"}:f.Item.Op=="range"?new object[]{"设置数值"}:
            ControlState.Choice(f.Item.Op)?new object[]{"选中"}:SaveLauncher(f.Item.Label)?new object[]{"打开另存为"}:new object[]{"业务核验"});
        if(f.Item.Op=="fill"&&fields.Any(x=>x.ListRow))verb.Items.Add("取列表行");
        if(f.Item.Op=="press"&&!f.Item.InitiallyDisabled&&!f.InboxRegistration)verb.Items.Add("仅点击");
        verb.SelectedIndex=f.Item.Op=="press"?-1:0;source.SelectedIndex=-1;literal.Clear();InputMode();
        if(f.Item.Ambiguous){selection.Text=f.Key+" · "+f.Item.Detail;return;}
        if(f.Item.Op=="fill"){selection.Text=fields.Any(x=>x.ListRow)?"选「取列表行」可从其他窗口填入行名。":"跨页时后段首项选「换页取网页行」。";return;}
        if(f.Item.Op=="press"){
            if(f.Item.InvokeRole!=null){selection.Text="仅调用当前可见控件一次。请单独核对，调用后需重读现场。";return;}
            selection.Text=f.InboxRegistration?"登记待办请选「业务核验」。确认后只在本机登记。":f.Item.InitiallyDisabled?"初读未启用。核对末步时必须是原按钮且已启用。":SaveLauncher(f.Item.Label)?"请选「打开另存为」。仅点击不会接续。":"请选动作。「仅点击」不会建立业务回执。";return;
        }
        selection.Text=f.Item.Op=="range"?"输入原生数值，例如 25 或 0.5。预演核对上下限。":f.Caption;
    }
    void InputMode(){
        bool fromList=verb.Text=="取列表行";source.Visible=fromList||verb.Text=="转填";
        literal.Visible=!source.Visible;literal.Enabled=verb.Text=="填写"||verb.Text=="设置数值";
        source.Items.Clear();
        if(source.Visible){
            var dest=target.SelectedItem as FlowField;
            foreach(var f in fields.Where(f=>fromList?f.ListRow:f.Item.Op=="fill"&&f!=dest))source.Items.Add(f);
            selection.Text=fromList?"选可见行，或点「查找控件」。只取行名。":"选择另一个输入框作为来源。";
        }
    }
    void Append(){
        if(!CanStart())return;
        var f=target.SelectedItem as FlowField;var origin=source.SelectedItem as FlowField;
        if(f==null||((verb.Text=="转填"||verb.Text=="取列表行")&&(origin==null||origin==f))){notice.Text="请选择有效目标和不同的来源。";return;}
        if(verb.SelectedIndex<0){notice.Text="请先明确选择动作。仅点击不会关联业务流水或继续另存。";verb.Focus();return;}
        var suffix=verb.Text=="换页取网页行"?"<-web:next":verb.Text=="取网页行"?"<-web":verb.Text=="业务核验"?"!receipt":verb.Text=="打开另存为"?"!save":
            verb.Text=="填写"?"="+literal.Text:verb.Text=="取列表行"?"<-row:"+origin.Key:verb.Text=="转填"?"<-"+origin.Key:verb.Text=="仅点击"?"!":
            verb.Text=="展开"?" expand":verb.Text=="收起"?" collapse":
            verb.Text=="上翻"?" up":verb.Text=="下翻"?" down":verb.Text=="勾选"?" on":verb.Text=="取消勾选"?" off":
            verb.Text=="选中"?" select":verb.Text=="设置数值"?" set "+literal.Text.Trim():"";
        var line=f.Key+suffix;
        try{FlowStep.Parse(line,fields);}catch(Exception e){notice.Text=Reason(e);return;}
        if(editor.Lines.Length>=FlowLimits.Steps||editor.Text.Length+line.Length+2>FlowLimits.Script){notice.Text="每次最多 48 步。";return;}
        editor.Text=editor.Text.TrimEnd('\r','\n')+(editor.Text.Trim().Length>0?Environment.NewLine:"")+line;literal.Clear();
        if(suffix=="<-web:next"&&!hasTail)notice.Text="跨页取值最多 16 段。先勾选「加密保留余项」再预演，换页须单独确认。";
    }
    async void Preview(){
        if(!CanStart())return;
        var script=editor.Lines.Where(l=>!String.IsNullOrWhiteSpace(l)).ToArray();var snapshot=fields;
        InvalidatePlan("");int rev=revision;building=true;State("reading","正在核对目标、来源和原值…");
        try{
            string[] later;var visible=Segments(script,out later);
            var current=visible.Select(ParseLocal).ToArray();var anchor=selectedPage;
            var p=await ProjectChain(current,snapshot,rev,anchor,later);
            ValidatePageEnd(p);
            if(!Current(rev))return;
            SetRecovery(p);
            BindQueue(p);
            if(!Current(rev))return;
            var order=remainder!=null&&remainder.Intention==intention&&remainder.Binding==bindings&&
                current.SequenceEqual(remainder.Lines)&&later.SequenceEqual(remainder.Deferred)?remainder.DisplayNumbers:draftNumbers;
            p.DisplayNumbers=order!=null&&order.Length==script.Length?order.ToArray():Enumerable.Range(p.StartAt+1,script.Length).ToArray();
            listNumbers=p.DisplayNumbers;
            listOrigin=p.StartAt;firstUnsent=-1;plan=p;foreach(var s in p.Steps){
                var row=new ListViewItem(new[]{s.Dest.Caption,s.Action,s.Predicted,s.After!=null&&s.Before==s.After?"值已相同":"待核对"});
                row.ToolTipText=s.Preview+(s.Bridge=="web"?Environment.NewLine+p.Inputs[list.Items.Count].Position:"");list.Items.Add(row);
            }
            stage.Text=p.Current.Preview;
            string more=p.NextPage.Length>0?"后面另有 "+p.NextPage.Length+" 步，切页后重新定位和预演。":"编辑后须重新预演。";
            if(correctionVersion!=null&&correctionVersion.Owner==remainder)more="更正仅在本次生效。同名保存可核对是否写入完整技能。";
            if(p.Lesson!=null)more="本次带入网页提示。须在执行前点「保存」才会写入技能。";
            if(p.Steps.Any(s=>s.FromRow))more="取列表行只取行名，请切换到逐步确认。";
            if(p.Steps.Any(s=>s.FromColumn))more="用逐步确认或「连续 · 状态操作」核对本行。后续动作另行确认。";
            if(p.Collecting)more=p.PartName+(p.LaterWeb.Length>0?"。后续 "+p.LaterWeb.Length+" 步未授权，完成本段后点「继续换网页」。":"。末段仍须逐项核对来源和末步。");
            State("review","仅预演 · 本页 "+p.Steps.Count+" 步。"+(p.Input==null?"60 秒有效。":"可选逐步确认或「网页 · 成组转填」。期限见顶部。")+more,0,p.Steps.Count,p.Input==null?null:"web-review");
            WebCountdown();
            viewport.ScrollControlIntoView(prepare);
        }catch(Exception e){if(Current(rev))State("stopped",Reason(e));}
        finally{building=false;if(!ended)RefreshTicket(true);}
    }
    void WaitForNext(FlowPlan p){
        nextTicket=Guid.NewGuid().ToString("N");
        State("stream","仅放行已核对的填写。可让当前会话使用 pulse_flow 逐步推进。改动、停止或预演到期即撤销。",p.Index,p.Steps.Count);
    }
    void Apply(){ExecuteStep(false);}
    async void ExecuteStep(bool streamed){
        if(HasWords||SpeechPending){notice.Text="请先处理听写或清除听写，再预演。";return;}
        if(!CanStart()||plan==null||plan.Index>=plan.Steps.Count||plan.Expired||mode.SelectedIndex<=0)return;
        if(plan.GroupSteps!=null){
            if(streamed||mode.SelectedIndex!=2){notice.Text="请用原预演核对本组，不能转成其他模式。";return;}
            RunSceneGroup(plan,revision);return;
        }
        if(mode.SelectedIndex==1){ShowGuide();return;}
        var p=plan;int rev=revision;bool bulk=mode.SelectedIndex==3,streamMode=ViaSession,continuous=Continuous;
        int batchStart=p.Index;
        if(p.SceneRequest!=null&&(streamed||mode.SelectedIndex!=2)){notice.Text="现场提议只可选「执行 · 逐步确认」。";return;}
        if(streamed&&!streamMode)return;
        if(WebBatch&&(streamed||p.Input==null||p.Current.Bridge!="web"))return;
        if(p.Current.Op=="branch"&&mode.SelectedIndex!=2){notice.Text="展开和收起需要逐步确认。";return;}
        if(p.Current.FromColumn&&(streamed||mode.SelectedIndex!=2&&!continuous)){notice.Text="请用逐步确认或连续模式核对本行。";return;}
        if(p.Current.FromRow&&(mode.SelectedIndex!=2||streamed)){notice.Text="取列表行需逐步核对。请切换到「执行 · 逐步确认」。";return;}
        if(p.Current.Bridge!=null&&((mode.SelectedIndex!=2&&!WebBatch)||streamed)){notice.Text="交接步骤请切换到逐步确认，网页取值也可单独成组。";return;}
        if(p.Current.Bridge!="receipt"&&RequiresReceipt(p)&&!await ReadyForReceipt(p,rev))return;
        if(p.SceneRequest!=null&&p.Current.Bridge=="receipt"){await DispatchSceneReceipt(p,rev);return;}
        if(p.Current.Bridge!=null){await DispatchBridge(p,rev);return;}
        int limit=continuous?GroupLength(p):bulk||(streamMode&&!streamed)?FlowLimits.Steps:1;
        if(limit<1){notice.Text="下一步需要单独确认。";return;}
        var steps=p.Steps.Skip(p.Index).Take(limit).ToArray();
        if((bulk||streamMode)&&steps.Any(s=>s.NativeSource||s.Op!="fill"||s.Bridge!=null)){notice.Text="后台仅支持填写和转填。非文本操作请选逐步执行。";return;}
        if(p.BatchContext!=null&&!await CheckBatchScope(p,rev))return;
        if(!ReleaseReady(p)){RefreshTicket(true);return;}
        if(!streamed){
            if(p.NeedsFileComparison){
                var scope=sharedScene;
                p.FileComparison=await SelectEvidenceFile(rev,scope,()=>plan==p&&p.SceneLease==scope.Id&&!p.Expired);
                if(p.FileComparison==null||plan!=p||!Current(rev)||!ValidScene(scope)){
                    if(plan==p)InvalidatePlan("未完成本机文件核对，未执行。请重新观察。");return;
                }
            }
            if(!Review(p,steps,bulk||streamMode)||!Current(rev)||p.Expired||plan!=p){
                if(p.SceneRequest!=null&&plan==p)InvalidatePlan("本步未执行。请重新观察后再提议。");
                return;
            }
            if(p.BatchContext!=null&&!await CheckBatchScope(p,rev))return;
            if(p.SceneRequest!=null&&!await CheckSceneOwner(p,rev))return;
            if(streamMode){WaitForNext(p);return;}
        }
        int originalIntent=intention,generation=bindings;var original=fields;string skill=loadedName,stamp=loadedStamp;
        // A pre-dispatch backup may include this action. Only KeepRest may make a new one.
        ForgetBackup();
        busy=true;Edit("");Buttons();
        if(p.SceneRequest!=null){
            applyingScene=p;RememberSceneResult(p.SceneRequest,p.Current.Dest.Caption+" · "+p.Current.Action+Environment.NewLine+p.SceneConditions);
            SceneProgress(p,"started");
        }
        bool returned=false;
        try{
            using(FlowStore.Lock()){
                if(p.SceneJournal!=null)FlowStore.AdvanceGraph(p.SceneJournal,p.SceneRequest);
                foreach(var step in steps){
                    if(!Current(rev)||p.Expired)throw new OperationCanceledException();
                    int position=p.Index;list.Items[position].SubItems[3].Text="复核中";list.Items[position].EnsureVisible();
                    State("running",(continuous?"连续核对 · 第 ":streamed?"流式填写 · 第 ":bulk?"后台填写 · 第 ":"正在核对第 ")+(position+1)+" 步："+step.Dest.Caption,p.Index,p.Steps.Count);
                    var result=await Task.Run(()=>p.Execute(()=>Current(rev),bulk||streamed,continuous));
                    returned=true;
                    if(position<list.Items.Count)list.Items[position].SubItems[3].Text=result;
                    if(!Current(rev))break;
                    if(p.PageChanged)break;
                    if(step.Op=="press"){
                        string note="";var scope=sharedScene;
                        if(p.FileComparison!=null&&scope!=null&&scope.Id==p.SceneLease){
                            note=await ReadFileOutcome(p.FileComparison,p.SceneRequest,scope,()=>Current(rev)&&ValidScene(scope)&&plan==p);
                            if(!Current(rev))return;localEffect+=note;
                        }
                        plan=null;stage.Text=result;State("uncertain",result+note+" 请在原应用确认，再点「核对上次」。",p.Index,p.Steps.Count,"button-sent");return;
                    }
                    if(p.Index<p.Steps.Count)stage.Text="下一步："+p.Current.Preview;
                    await Task.Yield();
                }
            }
            if(!Current(rev))return;
            if(p.PageChanged){
                if(p.SceneRequest!=null){plan=null;State("complete","已读回换页或滚动结果。下一步须重新观察。",p.Index,p.Steps.Count);return;}
                plan=null;MarkRemaining(p.Index,false);stage.Text="已核对页签或列表位置。";
                State("reading","正在核对新页控件，下一页不会自动执行。",p.Index,p.Steps.Count);return;
            }
            if(p.Index==p.Steps.Count){
                if(p.SceneRequest!=null&&p.SceneExpects){
                    plan=null;stage.Text="原生控件已读回，任务结果待复查。";
                    State("partial","已读回本步。下一次观察还会核对预期状态和新出现的提示。",p.Index,p.Steps.Count);return;
                }
                plan=null;stage.Text="全部目标回读相符。";State("complete","已核对所有步骤。字段相符不能证明文件已保存或业务已提交。",p.Index,p.Steps.Count,steps.All(s=>s.Op=="fill")?"field-match":null);
            }else if(streamed)WaitForNext(p);
            else State("partial",p.Guards.Length>0?"交接来源已锁定。可直接核对下一步，换任务先清空步骤。":"左侧只剩未派发步骤。继续确认下一步，或修改后重新预演。",p.Index,p.Steps.Count,steps.All(s=>s.Op=="fill")?"field-match":null);
        }catch(Exception e){
            if(Current(rev)){
                MarkRemaining(p.Index,p.Dispatched);
                plan=null;State(p.Dispatched?"uncertain":"stopped",Reason(e)+" 未重试。先核对已派发操作。余项可用「诊断余项偏差」。",p.Index,p.Steps.Count);
            }
        }finally{
            busy=false;
            if(!ended){
                if(p.SceneRequest!=null){
                    applyingScene=null;var originalStep=p.Steps[0];
                    SceneProgress(p,!returned?(p.Dispatched?"unknown":"unsent"):p.Dispatched?"sent":
                        originalStep.After!=null&&originalStep.After==originalStep.Before?"same":"matched");
                }
                if(generation==bindings)AdvanceQueue(p,batchStart);
                if(p.SceneRequest==null)KeepRest(p,generation,original,skill,stamp,Current(rev)&&!p.Dispatched&&!p.PageChanged,originalIntent);
                if(p.Persist&&remainder!=null){
                    remainder.Checkpoint=p.ResumeRef;
                    if(Current(rev)&&generation==bindings&&originalIntent==intention&&!p.PageChanged&&!p.Dispatched)
                        ConnectDraft(p.ResumeRef);
                }
                RefreshTicket();
                if(p.PageChanged&&generation==bindings&&p.SceneRequest==null){
                webBinding=null;pendingRoute=null;
                    bindings++;selectedPage=null;fields=new List<FlowField>();target.Items.Clear();source.Items.Clear();verb.Items.Clear();literal.Clear();
                    selection.Text="正在读取换页或滚动后的新内容。";
                    if(Current(rev)&&!p.Dispatched&&p.Index>0){
                        var page=new SelectedPage(p.Steps[p.Index-1],original);
                        AfterBoundary(page,rev,bindings);
                    }else selection.Text=p.Dispatched?"页面变动待确认，请先点「核对上次」。":"已停止，点「续做剩余」重新核对。";
                }
                if(!Current(rev)){MarkRemaining(p.Index,p.Dispatched);HideReadings();State(p.Dispatched?"uncertain":"stopped",AfterStop(),p.Index,p.Steps.Count);}
                Buttons();
            }
        }
    }
    // A focused modal owns Escape. Distinguish it from the ordinary Back
    // button, then revoke the grant after the modal has unwound.
    sealed class SceneDialog : Form {
        internal bool Escaped;
        protected override bool ProcessCmdKey(ref Message message,Keys keys){
            if((keys&Keys.KeyCode)!=Keys.Escape)return base.ProcessCmdKey(ref message,keys);
            Escaped=true;DialogResult=System.Windows.Forms.DialogResult.Cancel;return true;
        }
    }
    void FinishDialog(SceneDialog dialog){
        detail=null;
        if(dialog.Escaped&&sharedScene!=null)EndScene("已按 Esc 取消确认并结束共享，未放行新操作。");
    }
    Form detail;
    bool Confirm(string title,string summary,string contents,string accept,bool web=false,string advanced=null){
        if(detail!=null||ended)return false;
        int rev=revision;
        using(var dialog=new SceneDialog{Text=title,StartPosition=FormStartPosition.CenterParent,Font=Font,ClientSize=new Size(610,380),MinimizeBox=false,MaximizeBox=false,FormBorderStyle=FormBorderStyle.FixedDialog}){
            var full=new TextBox{ReadOnly=true,Multiline=true,WordWrap=true,ScrollBars=ScrollBars.Vertical,Text=contents,BackColor=Color.White};
            var titleLabel=new Label{Text=summary,UseMnemonic=false};titleLabel.SetBounds(16,12,576,47);full.SetBounds(16,60,576,251);
            var no=new Button{Text="返回",DialogResult=DialogResult.Cancel};no.SetBounds(298,327,105,37);
            var yes=new Button{Text=accept,BackColor=green,ForeColor=Color.White,FlatStyle=FlatStyle.Flat,DialogResult=DialogResult.OK};yes.SetBounds(411,327,182,37);
            dialog.Controls.AddRange(new Control[]{titleLabel,full,no,yes});dialog.CancelButton=no;dialog.ActiveControl=no;detail=dialog;
            if(!String.IsNullOrEmpty(advanced)){
                var expand=new CheckBox{Text="显示任务原始详情",AccessibleName="展开任务的原始详情"};expand.SetBounds(16,327,255,37);
                expand.CheckedChanged+=(s,e)=>{full.Text=expand.Checked?contents+Environment.NewLine+Environment.NewLine+advanced:contents;};
                dialog.Controls.Add(expand);
            }
            if(web){webReviewForm=dialog;WebCountdown();}
            try{return dialog.ShowDialog(this)==DialogResult.OK&&Current(rev);}finally{webReviewForm=null;FinishDialog(dialog);}
        }
    }
    string WindowNames(){return String.Join(Environment.NewLine,CurrentWindows().Select(kv=>kv.Key+"："+kv.Value.RelationLabel()));}
    bool Review(FlowPlan p,FlowStep[] steps,bool bulk){
        var content=WindowNames()+Environment.NewLine+Environment.NewLine+String.Join(Environment.NewLine,steps.Select((s,i)=>(p.Index+i+1)+". "+s.Preview));
        if(!String.IsNullOrEmpty(p.SceneConditions))content+=Environment.NewLine+Environment.NewLine+p.SceneConditions;
        if(p.GroupSteps!=null)return Confirm("核对整组控件操作","一次确认以下 "+steps.Length+" 项。逐项回读，变化即停。已写入内容不会自动撤销。",
            content,"确认并执行 "+steps.Length+" 项");
        if(steps.Any(s=>s.Bridge=="web")){
            if(steps.Any(s=>s.Bridge!="web"))return false;
            content+=Environment.NewLine+Environment.NewLine+"逐项复核的网页来源："+Environment.NewLine+
                String.Join(Environment.NewLine,steps.Select((s,i)=>s.Dest.Key+" ← "+p.Inputs[p.Index+i].Row+" · "+p.Inputs[p.Index+i].Position));
            if(p.NavigationRef!=null)content+=Environment.NewLine+"接续网页导航任务 "+p.ParentRun+"。";
            if(p.Collecting)content+=Environment.NewLine+p.PartName+"，本次仅确认上列填写。";
            if(p.LaterWeb.Length>0)content+=Environment.NewLine+"后续步骤未获本次确认，换页后再配对："+Environment.NewLine+
                String.Join(Environment.NewLine,p.LaterWeb.Select(s=>s.Dest.Caption+" · "+s.Action));
        }
        if(steps.Any(s=>s.Bridge=="save"))return Confirm("打开原应用的另存为","只调用一次打开按钮。确认原弹窗后，再点「继续另存」选择路径并单独核对保存。",content,"仅打开另存为");
        if(p.NextPage.Length>0)content+=Environment.NewLine+Environment.NewLine+"后续页仅列计划，未获本次确认："+Environment.NewLine+String.Join(Environment.NewLine,p.NextPage);
        if(p.Persist)content+=Environment.NewLine+"本机仅保留一份加密断点；已完成或已派发的步骤不会进入恢复草稿。";
        if(p.ResumeRef!=null&&p.Persist)content+=Environment.NewLine+"继续原断点的 "+(p.Steps.Count-p.Index+p.PendingCount)+" 步；每次派发前移除相应步骤。";
        if(WebBatch)return Confirm("核对网页转填组","仅逐项填写下列输入框。每项前复读网页，变化即停；不包括后续按钮、导航或另存。",content,"逐项核对并填 "+steps.Length+" 项",true);
        if(steps.Length==1&&steps[0].Bridge=="web")return Confirm("确认网页填写","只核对并填写这一项。网页、目标或原值变化时停止。",content,"确认填写这一项",true);
        if(steps.Length>0&&steps[0].FromColumn){
            if(steps.Any(s=>!s.FromColumn||s.From.Window!=steps[0].From.Window))return false;
            var scope=steps[0].From.Window.Columns;
            content=(p.BatchRow?p.BatchName+" · ":"")+"本行编号："+scope.Header+" = "+scope.Code+Environment.NewLine+content;
            return Confirm("按列转填 · 核对同一行","仅填写下列输入框，逐项复读。变化即停，不回滚已写的列。提交或另存需另行确认。",content,"确认填写 "+steps.Length+" 列",true);
        }
        if(steps.Length==1&&steps[0].FromRow)return Confirm("从列表转填行名","只将可见行名填入下列输入框，不选中列表行。请核对行号、位置和原值。",content,"只填写这一个框");
        if(Continuous)return Confirm("核对本组动作","将逐项核对并执行，失败即停止。换页后只重新预演，其他步骤不会连续派发。",content,"执行本组 "+steps.Length+" 步");
        if(ViaSession)return Confirm("放行本次固定清单","当前 DSH 会话可以每次推进一项，不能改写清单。60 秒从预演起算，可随时停止。",content,"放行 "+steps.Length+" 项填写");
        if(p.SceneRequest!=null&&p.Current.Bridge=="receipt")return Confirm("核对目标与结果条件","下一步选择回执来源并核对原业务操作号，本页不调用按钮。",content,"继续核对来源");
        if(p.SceneRequest!=null&&p.Current.Op=="press")return Confirm("核对本次调用","只调用当前控件一次，操作后再观察预期变化。请在原应用确认业务结果。",content,"调用一次");
        if(steps.Length==1&&steps[0].Op=="press")return Confirm("仅点击 · 不核验","此按钮可能产生实际操作。仅记录派发，不建立业务回执，也不接续另存弹窗。",content,"仅点击一次");
        return Confirm("核对目标与内容",bulk?"只填写以下文本框。遇到目标变化就停止，之前已填写的内容会保留。":"仅执行下列一步。按钮可能产生实际操作，请先核对应用和目标。",content,bulk?"确认填写 "+steps.Length+" 项":"确认执行这一步");
    }
    async void ShowGuide(){
        if(!CanStart()||plan==null||plan.Expired||mode.SelectedIndex!=1)return;
        var p=plan;int rev=revision;guided=Math.Max(p.Index,guided);if(guided>=p.Steps.Count)guided=p.Index;
        var step=p.Steps[guided];building=true;Buttons();
        try{
            using(var frame=await Task.Run(()=>step.Dest.Window.App.Guidance(step.Dest.Resolve()))){
                if(!Current(rev)||p.Expired)return;
                if(pointer!=null){pointer.Close();pointer=null;}
                var preview=new Form{Text="引导 "+(guided+1)+" / "+p.Steps.Count+(p.DisplayNumbers!=null&&p.DisplayNumbers[guided]!=guided+1?" · 原第 "+p.DisplayNumbers[guided]+" 步":"")+" · "+step.Action,StartPosition=FormStartPosition.CenterParent,ClientSize=new Size(610,360),MinimumSize=new Size(630,390),ShowInTaskbar=false};
                var picture=new PictureBox{Dock=DockStyle.Fill,SizeMode=PictureBoxSizeMode.Zoom,Image=new Bitmap(frame),BackColor=ink};
                preview.Controls.Add(picture);pointer=preview;preview.FormClosed+=(s,e)=>{picture.Image.Dispose();if(pointer==preview)pointer=null;};
                if(CanReviewGuide(p)){
                    bool handoff=CanHandOff(p);
                    int currentStep=guided;
                    var footer=new Panel{Dock=DockStyle.Bottom,Height=48};
                    var hint=new Label{Text=handoff?"手填后先核对；接手只生成预演。":"可核对余项，已确认的前缀保持锁定。",UseMnemonic=false};hint.SetBounds(8,13,306,29);
                    var check=new Button{Text="核对本页",Anchor=AnchorStyles.Top|AnchorStyles.Right};
                    check.Enabled=CanRoute(step);
                    check.Click+=(s,e)=>{if(pointer==preview&&plan==p&&guided==currentStep+1)ReviewGuide(false);};
                    var hand=new Button{Text="从这步接手",Visible=handoff,Anchor=AnchorStyles.Top|AnchorStyles.Right};
                    footer.Width=preview.ClientSize.Width;check.SetBounds(handoff?315:456,5,handoff?115:135,37);hand.SetBounds(439,5,152,37);hand.Click+=(s,e)=>HandoffGuide(p,currentStep);
                    footer.Controls.AddRange(new Control[]{hint,check,hand});preview.Controls.Add(footer);footer.BringToFront();
                }
                preview.KeyPreview=true;preview.KeyDown+=(s,e)=>{if(e.KeyCode==Keys.Escape)Stop();};
                preview.Show(this);stage.Text=step.Preview;list.Items[guided].EnsureVisible();list.Items[guided].Selected=true;guided++;
                State("guiding","只读引导：第 "+guided+" 步。高亮位于本机快照中，未操作原窗口。",p.Index,p.Steps.Count);
            }
        }catch(Exception e){if(Current(rev))InvalidatePlan(Reason(e));}
        finally{building=false;if(!ended)Buttons();}
    }
    Form pointer;
    void Demonstrate(){
        if(!CanStart())return;
        if(!fields.Any(ControlState.Teachable)){notice.Text="当前窗口没有可示范的可读状态控件。";return;}
        InvalidatePlan("");int rev=revision;
        using(var dialog=new LessonWindow(fields,WindowNames(),Font)){
            detail=dialog;State("learning","勾选要观察的字段。Esc 放弃，原草稿会保留。");
            try{
                var response=dialog.ShowDialog(this);
                if(!Current(rev))return;
                if(response!=DialogResult.OK||dialog.Draft==null){State("ready","已放弃示范，原草稿仍保留。");return;}
                Remember();Edit(String.Join(Environment.NewLine,dialog.Draft));mode.SelectedIndex=0;
                State("staged","已整理 "+dialog.Draft.Length+" 步。检查各步来源和先后，再预演或存为技能。",0,dialog.Draft.Length);
            }finally{detail=null;}
        }
    }
    void ReloadNames(){try{recipes.Items.Clear();recipes.Items.AddRange(FlowStore.Names());}catch{notice.Text="无法读取本机技能目录。";}}
    void SaveSkill(){
        if(!CanStart()||plan==null||plan.Expired||plan.Index!=0){notice.Text="请先预演一份未执行的方案。";return;}
        if(plan.SceneRequest!=null){notice.Text="现场提议只是任务中的一步。请先核对完整任务，再保存独立技能。";return;}
        if(plan.Collecting){notice.Text="跨页取值依赖原网页和本机断点，不能把当前一段单独存为整份技能。";return;}
        if(plan.Steps.Any(s=>s.Op=="branch"||s.Dest.Item.InvokeRole!=null)){notice.Text="菜单、链接和可展开控件须按当次现场单独核对，不能保存成固定技能。";return;}
        if(plan.Steps.Any(s=>s.NativeSource)){notice.Text="列表与表格转填需重读来源，只能用于本次任务，不能存为技能。";return;}
        string name=recipes.Text.Trim();try{
            var p=plan;bool same=String.Equals(name,loadedName,StringComparison.OrdinalIgnoreCase);
            string stamp=FlowStore.Stamp(name);
            if(stamp!=null&&(restoredPartial||remainder!=null&&!same))throw new InvalidOperationException("当前只含部分步骤，无法证明与已有技能完全对应。请另取一个未用的名称。");
            if(same&&loadedStamp!=stamp)throw new InvalidOperationException("载入后原技能已改变。请另存新名称，或重新载入最新版本。");
            if(p.Steps.Any(s=>fields.Count(x=>x.RoleKey==s.Dest.RoleKey)!=1||(s.From!=null&&fields.Count(x=>x.RoleKey==s.From.RoleKey)!=1)))throw new ArgumentException("控件标签重名，不能可靠复用。请用唯一标签。");
            if(same&&SaveCorrectedSuffix(name,p,stamp))return;
            if(same&&correctionVersion!=null&&correctionVersion.Routed&&correctionVersion.Owner==remainder)
                throw new InvalidOperationException("本次改道无法和原技能的完整分段匹配。请重新载入或另存新名称。");
            if(same&&SaveMappedPage(name,p,stamp))return;
            var view=String.Join(Environment.NewLine,p.Steps.Select((s,i)=>(i+1)+". "+s.Dest.Caption+" · "+(s.Bridge!=null?s.Action+"（每次重新核对）":s.From!=null?"转填自 "+s.From.Caption:s.Op=="fill"?"固定值："+s.Value:s.Op=="range"?s.Action+"："+s.Predicted:s.Action)));
            if(p.NextPage.Length>0)view+=Environment.NewLine+"后续页目标（未读取值）："+Environment.NewLine+String.Join(Environment.NewLine,p.NextPage);
            var history=stamp==null?new FlowStore.Edition[0]:FlowStore.Versions(name);
            var loaded=same&&webBinding!=null&&webBinding.Stamp==stamp&&webBinding.Name==loadedName?webBinding:null;
            var latest=history.Length==0?null:history[0].Lesson;
            var prior=loaded==null?latest:loaded.Lesson;
            string removed=Eviction(history);
            view=removed+(loaded==null?"":"当前提示来自第 "+loaded.Version+" 版。"+Environment.NewLine)+LessonReview(p,prior)+view;
            int rev=revision;
            bool dropping=(prior!=null||latest!=null)&&p.Lesson==null;
            bool pathDropped=!dropping&&p.Lesson!=null&&p.Lesson.Moves.Length==0&&
                (prior!=null&&prior.Moves.Length>0||latest!=null&&latest.Moves.Length>0);
            string saveNote=dropping?"本版不含旧网页提示。如需保留，返回配对页勾选保存选项后再预演。":
                pathDropped?"本版只保留配对，不含旧导航。需要保留时，请返回预演，选中「保留导航」。":
                "固定文字也会加密保存在本机。最多保留最近五版。";
            if(!Confirm("保存技能 · "+name,saveNote,view,dropping?"不带提示保存":pathDropped?"只保存配对":stamp!=null?"保存为新版本":"保存技能"))return;
            if(!Current(rev)||plan!=p||p.Expired||p.Index!=0||HasWords)throw new InvalidOperationException("预演已变化，请重新核对后保存。");
            int saved;using(FlowStore.Lock()){
                saved=FlowStore.Save(name,p,stamp);loadedName=name;loadedStamp=FlowStore.Stamp(name);
            }
            AttachLesson(p.Lesson,p.Steps.Select(s=>s.Script),saved);
            ReloadNames();recipes.Text=name;notice.Text="已保存第 "+saved+" 版。可用「版本与改绑」恢复历史草稿。";
        }catch(Exception e){notice.Text=Reason(e);}
    }
    void LoadSkill(){
        if(!CanStart())return;InvalidatePlan("");
        try{
            string name=recipes.Text.Trim(),stamp;string[] steps;
            FlowStore.Edition version;
            using(FlowStore.Lock()){stamp=FlowStore.Stamp(name);version=FlowStore.Versions(name)[0];steps=version.Render(version.Match(fields),fields);}
            Remember();restoredPartial=false;restoredOffset=0;loadedName=name;loadedStamp=stamp;Edit(String.Join(Environment.NewLine,steps));mode.SelectedIndex=0;
            AttachLesson(version.Lesson,steps,version.Revision);
            State("staged","已匹配当前窗口的唯一标签和控件类型。"+(version.Lesson==null?"请核对目标和内容，重新预演。":LessonHelp(version.Lesson)),0,steps.Length);
        }
        catch(Exception e){notice.Text=Reason(e);}
    }
    void DeleteSkill(){
        if(!CanStart(false))return;var name=recipes.Text.Trim();
        try{var stamp=FlowStore.Stamp(name);if(stamp==null)throw new ArgumentException("请先选择一个已保存的技能。");
            if(Confirm("删除本机技能","将删除该技能及全部保留版本，不能恢复。",name,"删除全部版本")){using(FlowStore.Lock())FlowStore.Remove(name,stamp);if(String.Equals(name,loadedName,StringComparison.OrdinalIgnoreCase)){webBinding=null;pendingRoute=null;loadedName=null;loadedStamp=null;}ReloadNames();recipes.Text="";notice.Text="本机技能及保留版本已删除。";}
        }catch(Exception e){notice.Text=Reason(e);}
    }
    void ReviewLast(){ReviewBound(null);}
    async void ReviewBound(string expected){
        if(!CanStart(false))return;InvalidatePlan("");int rev=revision;var snapshot=fields;building=true;Buttons();
        try{
            FlowStore.Ticket t;using(FlowStore.Lock())t=FlowStore.Previous();
            if(t==null){notice.Text="没有上次操作记录。";return;}
            if(expected!=null&&t.SceneAttempt!=expected){notice.Text="本次记录已变化。请到手工面板的任务记录按原号核对。";return;}
            string text;
            try{text=await Task.Run(()=>FlowStore.Inspect(t,snapshot,()=>Current(rev)));}
            catch{text="操作 "+t.Run+" / "+t.Position+" · "+t.When+" · 无法读取原控件，请人工核对原应用。";}
            if(!Current(rev))return;
            notice.Text=text;
            if(t.Trail!=null&&t.Trail.Length>0)text+=Environment.NewLine+Environment.NewLine+FlowStore.TrailText(t);
            if(await OfferEndReceiptCheck(t,rev)||!Current(rev))return;
            if(ReviewTaskResult(t,text,rev))return;
            if(!t.Unresolved){ShowReceiptDetail(text,rev);return;}
            if(FlowStore.WebMove(t)){await InspectWebMove(t,text,rev);return;}
            if(FlowStore.NeedsProof(t)){ShowReceiptDetail(text+Environment.NewLine+"未结业务不能由人工确认代替。请点「查业务回执」查询原号。",rev);return;}
            if(Confirm("上次操作待核对",FlowStore.IsWaitingDialog(t)?"结束后不能继续本次另存。若还要交给原窗口保存，请返回并点「继续另存」。":"请先核对原应用。结束核对只允许发起新计划，不会标为成功或再次执行。",text,FlowStore.IsWaitingDialog(t)?"结束本次另存":"我已人工核对")){
                if(!Current(rev)||t.Batch!=null&&await BatchScope(rev)!=t.Batch.Context)throw new InvalidOperationException("请在原工作区和会话核对本次批次。");
                string prior=FlowStore.Ref(t);using(FlowStore.Lock())FlowStore.Finish(t,"reviewed");
                if(resumeRef==prior)resumeRef=FlowStore.Ref(t);
                FinishSeekReference(columnQueue,t);
                if(remainder!=null&&remainder.Checkpoint==prior)remainder.Checkpoint=FlowStore.Ref(t);
                State("ready",t.Operation=="grid-scroll"?"本次翻动已结束核对。请手动定位原编号，重读后再继续。":t.Batch!=null?"本条写入未判成功。核对原应用后，可在「恢复断点」放弃本批余项。":"上次核对已结束。尚未派发的步骤可重新预演。没有自动重发。");
            }
        }catch(Exception e){if(Current(rev))notice.Text=Reason(e);}
        finally{building=false;if(!ended)RefreshTicket();}
    }
    void Expose(){Offer(false);}
    void AskPlan(){Offer(true);}
    void Offer(bool model){
        if(sharedScene!=null){notice.Text="现场规划请回当前会话描述目标，可续段、插段或替换余段，无需结束共享。「规划固定清单」另用一次性标签。";return;}
        if(HasWords){notice.Text="有尚未采纳的听写，请先处理再共享或请求规划。";return;}
        if(!CanStart())return;
        if(remainder!=null){
            if(model)RequestOrder();else notice.Text="还有未派发步骤。先续做或清空步骤再共享一份新清单。";
            return;
        }
        if(model&&String.IsNullOrWhiteSpace(goal.Text)){notice.Text="请先输入任务描述。";return;}
        var shareable=fields.Where(f=>!f.Column&&!f.Item.InitiallyDisabled).ToArray();
        if(shareable.Length==0){notice.Text="请先读取可用控件。";return;}
        var labels=shareable.Select(f=>new{key=f.Key,op=f.Item.Op,label=f.Item.Label}).ToArray();
        if(!Confirm(model?"规划任务":"共享控件名",model?"以下任务和标签将发给当前模型，不附图或额外读取输入值。":"以下标签将对本会话开放 60 秒供模型提议步骤。不会发送截图或输入框当前值。",(model?goal.Text+Environment.NewLine:"")+String.Join(Environment.NewLine,shareable.Select(f=>f.ToString())),model?"发送并规划":"共享一次"))return;
        Remember();InvalidatePlan("");mode.SelectedIndex=0;token=Guid.NewGuid().ToString("N");until=clock.ElapsedMilliseconds+(model?20000:60000);
        parsedLocal=model?LocalCandidate():null;
        State(model?"planning":"ready",model?"等待模型逐行返回建议。尚未执行。":"控件标签已对本会话开放 60 秒。模型可通过 pulse_flow 提议一组步骤。");
        emit(new{kind=model?"flow-plan":"flow-expose",token,goal=model?goal.Text:null,controls=labels});
    }
    internal void Receive(string kind,Dictionary<string,object> packet){
        if(ended)return;
        if(kind=="flow-stop"){Stop();return;}
        if(kind=="flow-scene-answer"){VoiceAnswer(packet);return;}
        if(kind=="flow-scene-store"){StoreGraph(packet);return;}
        if(kind.StartsWith("flow-scene-",StringComparison.Ordinal)){SceneRequest(kind,packet);return;}
        if(kind=="flow-link-result"){ReplyLink(packet);return;}
        if(kind=="flow-role-scope"){RoleScopeReply(packet);return;}
        if(kind=="flow-role-result"||kind=="flow-role-failed"){
            if(roleDialog!=null&&!roleDialog.IsDisposed)roleDialog.Reply(kind,packet);return;
        }
        if(kind=="flow-advance"){
            if(SpeechPending||HasWords){InvalidatePlan("插话期间禁止推进旧清单。",true);return;}
            if(nextTicket==null||!packet.ContainsKey("ticket")||packet["ticket"] as string!=nextTicket)return;
            nextTicket=null;
            if(busy||building||plan==null||plan.Expired||!ViaSession||!packet.ContainsKey("number")||!Object.Equals(packet["number"],plan.Index+1)){Stop();return;}
            ExecuteStep(true);return;
        }
        if(SpeechPending||HasWords)return;
        if(token==null||!packet.ContainsKey("token")||packet["token"] as string!=token)return;
        try{
            if(clock.ElapsedMilliseconds>=until||kind=="flow-failed")throw new InvalidOperationException();
            if(requestedOrder!=null){
                if(kind!="flow-order-result")throw new InvalidOperationException();
                ReceiveOrder((string)packet["order"]);return;
            }
            if(comparing)return;
            if(kind=="flow-warm"){CheckHint((string)packet["key"],Convert.ToInt32(packet["index"]));return;}
            if(kind=="flow-line"){
                if(Convert.ToInt32(packet["index"])!=incoming.Count||incoming.Count>=FlowLimits.Steps)throw new ArgumentException();
                string line=(string)packet["line"];var s=FlowStep.Parse(line,fields);if(s.NativeSource||s.Bridge!=null)throw new ArgumentException();incoming.Add(line);
                list.Items.Add(new ListViewItem(new[]{s.Dest.Caption,s.Action,s.Value,"生成中"}));
                notice.Text="已收到 "+incoming.Count+" 步，等待完整方案。";return;
            }
            if(kind!="flow-seal"||incoming.Count<1||Convert.ToInt32(packet["count"])!=incoming.Count)throw new InvalidOperationException();
            ReviewAdvice();
        }catch{InvalidatePlan("模型未提交完整有效的步骤，已清空建议。可以改写目标或手动添加。");}
    }
}

sealed partial class Surface {
    [System.Runtime.InteropServices.DllImport("user32.dll",EntryPoint="ScreenToClient")] static extern bool ToClient(IntPtr handle,ref Point p);
    internal bool SameWindow(Surface other){return other!=null&&hwnd==other.hwnd&&pid==other.pid&&title==other.title;}
    internal Bitmap Guidance(Target row){
        var r=row.Node.Current.BoundingRectangle;var pt=new Point((int)r.Left,(int)r.Top);Rect client;
        if(r.IsEmpty||!GetClientRect(hwnd,out client)||client.w<1||client.h<1||!ToClient(hwnd,ref pt))throw new InvalidOperationException();
        using(var snap=Grab()){
            float kx=(float)snap.Width/client.w,ky=(float)snap.Height/client.h;
            var bounds=Rectangle.Round(new RectangleF(pt.X*kx,pt.Y*ky,(float)r.Width*kx,(float)r.Height*ky));
            if(bounds.Width<1||bounds.Height<1||!new Rectangle(Point.Empty,snap.Size).IntersectsWith(bounds))throw new InvalidOperationException();
            using(var g=Graphics.FromImage(snap))using(var back=new Pen(Color.Black,6))using(var halo=new Pen(Color.Gold,3)){
                g.DrawRectangle(back,bounds);g.DrawRectangle(halo,bounds);
            }
            return new Bitmap(snap);
        }
    }
}
