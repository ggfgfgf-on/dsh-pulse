using System;
using System.Drawing;
using System.Linq;
using System.Windows.Forms;

sealed partial class FlowDesk {
    readonly Panel overview=new Panel{BackColor=Color.White,AutoScroll=true,Visible=false};
    readonly Label programTitle=new Label{UseMnemonic=false,AutoEllipsis=true};
    readonly Label programGuide=new Label{UseMnemonic=false};
    readonly Label programCount=new Label{UseMnemonic=false};
    readonly Label programVoice=new Label{UseMnemonic=false,AutoEllipsis=true,AccessibleName="语音状态和模型答复"};
    readonly CheckBox autoRead=new CheckBox{Text="本次任务自动朗读模型答复（可插话停止）",UseMnemonic=false,AutoSize=false,Visible=false};
    readonly Button playAnswer=new Button{Text="朗读答复",Visible=false,AccessibleName="在本机朗读本次模型答复"};
    readonly ListBox programViews=new ListBox{IntegralHeight=false,HorizontalScrollbar=true,AccessibleName="本次已共享的窗口"};
    readonly Button pauseProgram=new Button{Text="暂停 · 保留共享"},auditProgram=new Button{Text="核对上次"},moreProgram=new Button{Text="手工面板"};
    readonly ProgressBar programBar=new ProgressBar();
    int stageTimeLeft,stageInputsLeft;string programComparison;
    string overviewLease;bool manualDesk;int programPart,programParts;string programReason="",programSummary="";
    bool ProgramStopping {get{return executingProgram!=null&&stoppedProgram==executingProgram;}}
    bool GroupOpen {get{return sharedScene!=null&&sharedScene.Canvas!=null&&sharedScene.Canvas.Pool!=null;}}
    string lastProgramInput;
    void SetupOverview(){
        Controls.Add(overview);programTitle.Font=new Font(Font.FontFamily,14,FontStyle.Bold);programTitle.ForeColor=green;
        programViews.SelectionMode=SelectionMode.None;programViews.BorderStyle=BorderStyle.FixedSingle;
        programBar.AccessibleName="本次已结束的程序段数";Controls.Add(pauseProgram);
        playAnswer.Click+=(s,e)=>PlayAnswer();
        autoRead.CheckedChanged+=(s,e)=>{if(!autoRead.Checked){autoReply=false;if(HaltPlayback!=null)HaltPlayback();}};
        foreach(var b in new[]{pauseProgram,auditProgram,moreProgram,playAnswer}){
            b.FlatStyle=FlatStyle.Flat;b.FlatAppearance.BorderSize=0;b.BackColor=Color.FromArgb(223,233,240);b.ForeColor=ink;
        }
        pauseProgram.Click+=(s,e)=>{
            if(executingProgram==null)return;FenceProgram(null,null);InvalidatePlan("暂停后将保留窗口共享，请等本次回执。",true);
            if(HaltPlayback!=null)HaltPlayback();
        };
        auditProgram.Click+=(s,e)=>{
            if(!GroupOpen||programSpeech==null||busy||building)return;
            if(programSent==0){notice.Text=programSummary+" 观察 "+programFrames+" 帧，本次无输入。回会话查看已保存的记录。";return;}
            if(ReviewedHint()!=null){notice.Text=ReviewedHint();return;}
            ReviewBound(programSpeech);
        };
        moreProgram.Click+=(s,e)=>{manualDesk=true;LayoutDesk();};
        overview.Controls.AddRange(new Control[]{programTitle,programGuide,programCount,programVoice,programViews,programBar,auditProgram,moreProgram,playAnswer,autoRead});
    }
    void OverviewLayout(){
        if(!GroupOpen){manualDesk=false;overviewLease=null;programViews.Items.Clear();}
        bool show=GroupOpen&&!manualDesk;viewport.Visible=!show;overview.Visible=show;
        if(!show)return;
        overview.SetBounds(14,viewport.Top+3,Math.Max(600,viewport.Width-28),Math.Max(1,viewport.Height-8));
        int width=Math.Max(535,overview.ClientSize.Width-60),rows=Math.Max(70,Math.Min(162,overview.Height-352));
        overview.AutoScrollPosition=Point.Empty;
        programTitle.SetBounds(20,12,width,38);programGuide.SetBounds(20,55,width,52);
        programCount.SetBounds(20,111,width,29);programBar.SetBounds(20,146,width,8);
        programViews.SetBounds(20,169,width,rows);programVoice.SetBounds(20,180+rows,width,86);
        autoRead.SetBounds(20,269+rows,width,32);
        auditProgram.SetBounds(20,308+rows,190,40);moreProgram.SetBounds(222,308+rows,148,40);playAnswer.SetBounds(382,308+rows,148,40);
        overview.AutoScrollMinSize=new Size(0,rows+365);OverviewStatus();
    }
    static string ProgramCause(string why){
        return why=="no-progress"?"程序连续运算没有取得新画面，已暂停。请让模型检查循环。":
            why=="drive-release"?"未确认按键或鼠标释放，请检查原窗口。":
            why=="route-timeout"?"尚未达到目标，请先核对已发操作，勿重复执行。":
            why=="handoff-expired"?"来源画面已过期。请重取上一段和当前段画面，不要重做上一步。":
            why=="handoff-mismatch"?"两段标志不一致。请核对来源和当前目标，不要重复操作。":
            why=="reacquire-timeout"?"目标未能及时重新锁定，本次移动未发出。":
            why=="memory"?"记录容量不足。请检查数组；只需近期样本时可明确保留条数。":
            why=="lease-short"?"授权时间不足以完成整组，请缩短计划或续时。":
            why=="input-limit"?"本段输入额度已用完，请核对最后一次结果。":
            why=="deadline"?"本段时间已到，请检查进度后再安排余项。":
            why=="focus-unstable"?"目标尚未稳定，本次点击未发出。请让模型重新观察。":
            why=="out-of-zone"?"目标超出授权范围，已拦住操作。请让模型重新定位。":
            why=="feedback-timeout"?"未看到约定反馈。请核对原窗口，勿重发。":
            why=="wait-timeout"?"等待信号超时，请核对窗口状态。":
            why=="finish-timeout"?"结束条件未同时稳定，请核对实际结果。":
            why=="guard"||why=="guard-changed"?"持续条件改变，已暂停。请核对原窗口。":
            why=="veto"?"检测到否决信号，请核对提示。":
            why=="target-changed"||why=="anchor-changed"||why=="resize"||why=="stale"?"画面已变化或过期，请让模型重新取图。":
            why=="choice-conflict"?"多个互斥信号同时出现，已停止。":
            why=="outcome-changed"?"复查时目标状态又变了，请核对应用结果。":
            why!=null&&why.StartsWith("landmark-")?"参照或目标未通过核对，未继续操作。请重看目标和相邻标识。":
            why=="reader-timeout"?"独立绘制超时，已停止取图。请先核对原应用是否仍在响应。":
            why!=null&&why.StartsWith("reader-")?"窗口身份或独立采集连接已变化，请核对原窗口并重新取图。":
            why!=null&&why.StartsWith("capture-")?"快速帧不可用，请重新取图并改用标准窗口帧。":
            why=="track-changed"?"目标在操作前移动了，请重新定位。":
            why=="entry-timeout"?"目标窗口未就绪，本段没有发出输入。":
            why=="crossing"||why=="track-uncertain"?"目标暂时难以分辨，请重新观察。":null;
    }
    string ReviewedHint(){
        return programReview=="confirmed"?"已人工确认达成。后续任务需重新观察。":
            programReview=="retired"?"上次未确认达成，已结束这一步，不再重发。":null;
    }
    void OverviewStatus(){
        pauseProgram.Enabled=executingProgram!=null&&!ProgramStopping;pauseProgram.Text=ProgramStopping?"正在停止":"暂停 · 保留共享";
        if(!GroupOpen||manualDesk)return;var s=sharedScene;var c=s.Canvas;
        if(overviewLease!=s.Id){
            overviewLease=s.Id;lastProgramInput=null;programReason=programSummary="";programPart=programParts=programSeen=programSent=programFrames=0;
            programViews.Items.Clear();foreach(var w in c.Pool.Values)programViews.Items.Add(w.Slot+"     "+w.Caption);
        }
        bool running=executingProgram!=null,unresolved=programReview==null&&programSent>programSeen;
        var cause=ProgramCause(programReason);var reviewed=ReviewedHint();
        string lastWindow=lastProgramInput==null?"原应用":"窗口 "+lastProgramInput;
        bool paused=!running&&programReason!=""&&programReason!="complete";
        programTitle.ForeColor=ProgramStopping||unresolved||running&&programCap>0?Color.FromArgb(146,53,30):
            paused||held?Color.FromArgb(142,87,0):green;
        programTitle.Text=c.Desktop?"全部屏幕 · 只读":ProgramStopping?"正在停止 · 请核对原窗口":running&&unresolved?
            "等待第 "+programSent+" 次反馈 · 满足后自动继续":running?(programCap==0?"只读观察中 · 窗口 ":"执行中 · 允许输入 · 窗口 ")+programSlot:unresolved?"已暂停 · 末次输入未决":held?"请核对上次操作":building&&canvasReview!=null?"等待你核对程序":
            programReason=="complete"?"程序已结束":programReason!=""?"程序已暂停":"已连接 · "+c.Pool.Count+" 个窗口";
        programGuide.Text=c.Desktop?"当前模型可按需查看全部显示器。要点击或输入，请先结束共享再选择窗口。Esc 结束共享。":ProgramStopping?"已拦住后续操作。末次输入可能没有反馈，请勿重复操作。":running?
                "本段约剩 "+((stageTimeLeft+999)/1000)+" 秒"+(programCap>0?"，本段剩余额度 "+stageInputsLeft+" 次":"，只读")+"。暂停保留共享，Esc 结束共享。已发动作不能撤销。":held?
            (programSent==0?"请在手工面板点「待核对上次」。":"先查"+lastWindow+"，再点「核对本次操作」。")+
            (unresolved?"末次输入未决，不要重发。":"画面反馈不是业务回执。")+(cause??""):
            reviewed!=null?(cause??"")+reviewed:cause!=null?cause:
            programReason=="complete"?(programSent==0?"本次只观察，没有输入。可查看观察摘要。":"请在"+lastWindow+"核对结果。画面变化不证明已保存或提交。"):
            programReason!=""?"回会话检查结果或调整目标。如需接续，模型会重新取图，只提议余项。":
            "在会话里说目标即可，模型会看图并提出程序。"+(c.Wake?"已允许有限唤醒。":"若会话已停，发「继续」。");
        programCount.Text=c.Desktop?"已取 "+c.Images+" 张整屏图 · 仅当前会话":(programParts>0?"窗口 "+programSlot+" · 第 "+programPart+" / "+programParts+" 段 · ":"")+"累计观察 "+programFrames+" 帧"+(programSent==0&&programCap==0?"":"   ·   尝试 "+programSent+" 次   ·   见反馈 "+programSeen+" 次");
        programBar.Visible=programParts>1;
        programBar.Maximum=Math.Max(1,programParts);programBar.Value=Math.Max(0,programPart-(programReason=="complete"?0:1));
        auditProgram.Text=reviewed!=null?"查看核对结果":programSent==0?"查看观察摘要":"核对本次操作";
        programVoice.Text=!c.VoiceUpdates?"本次未开放程序语音。可在会话中改口；要用语音，请重新共享并勾选语音选项。":
            !listen.Checked?"要语音问进度或改口，请勾选顶部「中文语音」。播报另需降回声参考。":
            programSpeech==null?"中文语音已开。程序开始后可问进度或原因。":AudioReason()!="clear"?"语音暂不可用："+VoiceNote(AudioReason())+"。可在会话中改口。":
            "可问反馈、问余量、问交接、问刚才或问异常。插话先暂停；用「问模型」「改目标」开头，核对文字后才转达。";
        bool validQuestion=CurrentQuestion(s);if(!validQuestion)ExpireQuestion();
        bool paired=micLease!=null&&micLease.Pair!=null&&micLease.Pair.Paired;
        autoRead.Visible=c.VoiceUpdates&&paired&&programSpeech!=null;
        autoRead.Enabled=autoRead.Checked||!running&&!building&&!SpeechPending&&!validQuestion;
        if(questionTimedOut)programVoice.Text="未收到面板答复，请回会话查看或重新提问。原任务不会自动继续。";
        if(!validQuestion&&FollowAvailable(s))programVoice.Text="可说「追问」加问题，或「问模型」开始新话题。任务不会自动继续。";
        if(validQuestion)programVoice.Text=modelReply==null?"已向当前会话提问，等待文字答复。若会话空闲，请发送「继续」。":
            (paired?"模型答复：":"仅文字（未配对降回声参考）：")+modelReply+(FollowAvailable(s)?"  ·  可说「追问」。":"");
        playAnswer.Visible=validQuestion&&modelReply!=null;
        playAnswer.Enabled=playAnswer.Visible&&paired&&!busy&&!building&&!SpeechPending&&AudioReason()=="clear"&&PlaybackActive!=null&&!PlaybackActive();
        moreProgram.Enabled=!busy&&!building;auditProgram.Enabled=programSpeech!=null&&!busy&&!building&&!SpeechPending;
    }
}
