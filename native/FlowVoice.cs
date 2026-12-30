using System;
using System.Drawing;
using System.Collections.Generic;
using System.Linq;
using System.Speech.AudioFormat;
using System.Speech.Recognition;
using System.Threading;
using System.Windows.Forms;

sealed partial class FlowDesk {
    // The capture thread only closes a fence. Only the form thread may retire
    // that fence, revoke the plan and stage a fresh read-only draft.
    sealed class VoiceLease {
        internal SpeechRecognitionEngine Engine;internal DuplexInput Pair;
        internal int Sequence,Signal,Handled,Active;internal bool StopPrefix;internal volatile bool Speaking;
        internal int Binding,Intention,Text,Words;internal long Ahead,Floor;internal bool ReferenceGuard;
        internal bool Blocked {get{return Speaking||Pair==null||!Pair.Fresh||Pair.Settling||Pair.Holding||Volatile.Read(ref Signal)!=Volatile.Read(ref Handled);}}
    }
    volatile VoiceLease micLease;
    readonly RecognitionWindow voiceWindow=new RecognitionWindow();
    readonly CheckBox suppressEcho=new CheckBox();
    readonly Button takeWords=new Button(),clearWords=new Button();
    readonly TextBox heardWords=new TextBox();
    readonly Label voiceState=new Label();
    internal Func<bool> PlaybackActive;internal Action HaltPlayback;
    bool lastSpeechFence;string recentAudioReason="off";int missedReference,missedMixed,missedClip;
    bool stagingWords,ignoreRecognition;int wordBinding,wordIntention;volatile int spokenDraftVersion;
    volatile int textRevision;int wordRevision;bool boundWords,interruptedTask,turnHadPlan;
    volatile DuplexInput releasing;bool exitRequested;int missedPhrases;
    string adoptedWords="";readonly Button voiceHistory=new Button();
    bool missingClause;string beforeGap="";
    const string gapHint="上一句未采纳。请重说字段名或「剩下第几步」，不要省略目标。";
    void CutContext(){
        if(!missingClause)beforeGap=heardWords.Text;
        missingClause=true;voiceState.Text="缺句 · 指明目标";
    }
    void MarkMissed(){missedPhrases=Math.Min(999,missedPhrases+1);CutContext();VoiceButtons();}
    static bool ImplicitRevision(string clause){
        var phrase=RemovePrefix(clause);var match=Correction.Match(phrase);
        return RepeatChange.IsMatch(phrase)||match.Success&&!match.Groups[1].Success&&!match.Groups[3].Success;
    }
    bool LostReference(string words){
        if(!missingClause||words==beforeGap)return false;
        string fresh=words;
        if(beforeGap.Length!=0&&(words.StartsWith(beforeGap+"；",StringComparison.Ordinal)||words.StartsWith(beforeGap+";",StringComparison.Ordinal)))
            fresh=words.Substring(beforeGap.Length+1);
        return fresh.Split(';','；').Any(ImplicitRevision);
    }
    void ClearContext(){beforeGap="";missingClause=false;}
    void AdoptWords(){adoptedWords=heardWords.Text;SetWords("");}
    void EndHypothesis(){if(banner.Text.StartsWith("听取中",StringComparison.Ordinal))banner.Text="语音 · 原动作保持暂停";}
    void BindWords(bool wasActive){
        if(boundWords)return;
        wordBinding=bindings;wordIntention=intention;wordRevision=textRevision;
        interruptedTask=wasActive||busy||remainder!=null||HasTask;boundWords=true;
    }
    bool HasTask {get{return plan!=null||nextTicket!=null||!String.IsNullOrWhiteSpace(editor.Text);}}
    bool WordTargetChanged {get{return !boundWords||wordBinding!=bindings||wordIntention!=intention||wordRevision!=textRevision;}}
    long lastVoiceAt,heardUntil,playbackGuard;
    bool SpeechPending {get{var v=micLease;return releasing!=null||v!=null&&v.Blocked;}}
    bool HasWords {get{return !String.IsNullOrWhiteSpace(heardWords.Text);}}
    void VoiceControls(){
        Place(suppressEcho,513,13,194,30,"降回声（读系统声）");
        suppressEcho.AccessibleDescription="下次开启中文语音时，同时读取默认扬声器作本地回声参考，不保存音频。";
        Place(voiceState,20,608,114,32,"口述 / 改口");voiceState.ForeColor=green;
        Place(heardWords,137,609,402,33);heardWords.MaxLength=FlowLimits.Goal;heardWords.AccessibleName="连续听写，分号分句。也可键入改口。";
        ActionAt(547,606,128,"改口与回看",ReviewWords,voiceHistory);
        ActionAt(683,606,143,"采用并预演",UseWords,takeWords);
        ActionAt(835,606,121,"清除听写",ClearWords,clearWords);
        heardWords.TextChanged+=(s,e)=>{
            spokenDraftVersion++;
            if(stagingWords)return;
            if(HasWords)BindWords(HasTask);else{boundWords=false;ClearContext();}
            InvalidatePlan("口述草稿有改动，请核对后采用。",true);VoiceButtons();
            voiceState.Text=missingClause?"缺句 · 指明目标":HasWords?"待核对 · "+heardWords.Text.Split('；',';').Length+" 句":listen.Checked?"正在听写":"口述 / 改口";
        };
        VoiceButtons();
    }
    string priorVoiceStatus;
    static string FrameGuard(int flags){
        if((flags&DuplexFilter.Missing)!=0)return "missing";
        if((flags&VoiceFront.Clipped)!=0)return "clipped";
        if((flags&VoiceFront.MultipleVoices)!=0)return "voices";
        if((flags&(DuplexFilter.Mixed|VoiceFront.Contested))!=0)return "overlap";
        if((flags&DuplexFilter.Reference)!=0)return "playback";
        return (flags&DuplexFilter.Uncertain)!=0?"settling":"clear";
    }
    string AudioReason(){
        var v=micLease;
        if(releasing!=null)return "closing";
        if(v==null)return "off";
        var pair=v.Pair;if(pair==null||!pair.Fresh)return "starting";
        string guard=FrameGuard(pair.Recent);
        if(pair.Settling&&guard=="overlap")return "settling";
        if(guard!="clear")return guard;
        return pair.Holding||v.Blocked?"voice":"clear";
    }
    static string VoiceNote(string state){
        switch(state){
            case "starting":return "等待采样";case "closing":return "释放中";
            case "voices":return "疑似多人 · 仅停";
            case "overlap":return "重叠 · 仅停";case "missing":return "缺参考 · 仅停";
            case "playback":return "播放 · 仅停";case "clipped":return "削波 · 仅停";
            case "settling":return "校准 · 仅停";case "voice":return "已暂停 · 听取";
            case "clear":return "正在听写";default:return "口述 / 改口";
        }
    }
    void UpdateFence(){
        string reason=AudioReason();bool pending=SpeechPending;
        if(reason==recentAudioReason&&pending==lastSpeechFence)return;
        lastSpeechFence=pending;recentAudioReason=reason;
        if(missingClause)voiceState.Text="缺句 · 指明目标";else if(!HasWords)voiceState.Text=VoiceNote(reason);
        if(reason=="missing"||reason=="overlap"||reason=="voices"||reason=="clipped"||reason=="playback")
            voiceState.AccessibleDescription="本句只暂停，未采纳。参考不全时请关闭麦克风，核对设置后重说。";
        else voiceState.AccessibleDescription="语音只能暂停、整理草稿或请求只读操作。";
        Buttons();
    }
    void NoteDiscard(int flags){
        if((flags&DuplexFilter.Missing)!=0)missedReference++;
        if((flags&(VoiceFront.MultipleVoices|DuplexFilter.Mixed|VoiceFront.Contested))!=0)missedMixed++;
        if((flags&VoiceFront.Clipped)!=0)missedClip++;
    }
    void PublishVoice(){
        if(ended||!IsHandleCreated)return;
        string capture=releasing!=null?"closing":micLease==null?"off":micLease.Pair!=null&&micLease.Pair.Paired?"paired":"mic";
        string status=releasing!=null?"paused":SpeechPending?"paused":HasWords?"draft":capture=="off"?"off":"listening";
        string guard=AudioReason();
        var key=capture+":"+status+":"+guard;
        if(key==priorVoiceStatus)return;priorVoiceStatus=key;
        emit(new{kind="flow-voice",capture,status,guard});
    }
    void VoiceButtons(){
        takeWords.Enabled=HasWords&&!WordTargetChanged&&!busy&&!building&&!SpeechPending&&!held;
        takeWords.Text=HasWords&&WordTargetChanged?"任务已换":"采用并预演";
        voiceHistory.Enabled=!SpeechPending&&!busy&&!building;
        voiceHistory.Text=missingClause?"缺句 · 回看":"改口与回看";
        clearWords.Enabled=(heardWords.Text.Length>0||missingClause)&&!SpeechPending;
        listen.Enabled=releasing==null&&!exitRequested&&(!GroupOpen||sharedScene.Canvas.VoiceUpdates||listen.Checked);
        suppressEcho.Enabled=listen.Enabled&&!listen.Checked;
        PublishVoice();
    }
    void SetWords(string text){
        if(text.Length==0){boundWords=false;ClearContext();}else BindWords(turnHadPlan);
        stagingWords=true;try{heardWords.Text=text;heardWords.SelectionStart=text.Length;heardWords.ScrollToCaret();}finally{stagingWords=false;}
        voiceState.Text=missingClause?"缺句 · 指明目标":text.Length==0?(listen.Checked?"正在听写":"口述 / 改口"):"待核对 · "+text.Split('；',';').Length+" 句";
        Buttons();
    }
    void ClearWords(){SetWords("");notice.Text="已清除听写。原任务不会自动继续。";}
    void AppendWords(string phrase){
        if(phrase=="清除听写"){ClearWords();return;}
        if(phrase=="撤回上一句"||phrase=="撤回上句"){
            var lines=heardWords.Text.Split(new[]{'；',';'},StringSplitOptions.RemoveEmptyEntries);
            SetWords(String.Join("；",lines.Take(Math.Max(0,lines.Length-1))));notice.Text="已撤回上一句，未执行。";return;
        }
        if(HasWords&&WordTargetChanged){notice.Text="原任务或窗口已变，先清除旧听写再重说。";return;}
        string joined=HasWords?heardWords.Text+"；"+phrase:phrase;
        if(missingClause&&phrase.Split(';','；').Any(ImplicitRevision)){notice.Text=gapHint;return;}
        if(String.IsNullOrWhiteSpace(phrase)||joined.Length>FlowLimits.Goal||joined.Any(Char.IsControl)||joined.Split('；',';').Length>FlowLimits.Steps){
            notice.Text="听写最多 48 句、共 1600 字。上一份仍保留，请整理后再说。";return;
        }
        SetWords(joined);
        notice.Text=missingClause?"有未采纳语句。请在「缺句 · 回看」核对已保留的文字再采用。":"可继续说或撤回。例：把城市改成南京；不对，改成武汉。也可说「取消勾选A的提醒」「把音量调到四十」。";
    }
    void HaltListeningTurn(){
        var v=micLease;if(v==null)return;
        if((v.Speaking||v.Active!=0||v.Blocked)&&HasWords)CutContext();
        v.Speaking=false;voiceWindow.Cancel();Interlocked.Increment(ref v.Sequence);
        if(v.Pair!=null)v.Floor=v.Pair.CapturedTicks;
        Volatile.Write(ref v.Handled,Volatile.Read(ref v.Signal));heardUntil=0;
        v.Active=0;EndHypothesis();
        voiceState.Text=HasWords?"待核对":listen.Checked?"已停 · 仍在听":"口述 / 改口";
    }
    string questionId,questionAttempt,questionLease,modelReply;long questionUntil;VoiceLease questionMic;
    string recentQuestion,recentLease,recentAttempt;long followUntil;VoiceLease followMic;int followDepth;
    bool autoReply,questionTimedOut;long autoDeadline;long speechCutAt;
    long answerQuietAt;int speechEpoch,answerEpoch,replyEpoch;string programReading;
    int speechBarriers;
    bool FollowAvailable(SharedScene s){
        return recentQuestion!=null&&ValidScene(s)&&s.Id==recentLease&&s.Canvas!=null&&s.Canvas.VoiceUpdates&&
            recentAttempt==programSpeech&&micLease!=null&&micLease==followMic&&clock.ElapsedMilliseconds<followUntil&&followDepth<3;
    }
    void EndDialogue(){
        ForgetQuestion();recentQuestion=recentLease=recentAttempt=null;followMic=null;followDepth=0;
        autoRead.Checked=false;localQuestion=null;replyMic=null;speechCutAt=0;answerQuietAt=0;speechBarriers=0;programReading=null;
    }
    void ReceivedAnswer(SharedScene scene,string text){
        modelReply=text;questionUntil=clock.ElapsedMilliseconds+30000;recentQuestion=questionId;
        recentLease=scene.Id;recentAttempt=programSpeech;followUntil=clock.ElapsedMilliseconds+45000;followMic=micLease;
        autoReply=autoRead.Checked;answerEpoch=speechEpoch;answerQuietAt=0;autoDeadline=clock.ElapsedMilliseconds+4500;
    }
    void DispatchAnswer(){
        if(!autoReply)return;
        long now=clock.ElapsedMilliseconds;
        if(!autoRead.Checked||answerEpoch!=speechEpoch||!CurrentQuestion(sharedScene)||now>=autoDeadline){autoReply=false;return;}
        if(busy||building||detail!=null||SpeechPending||AudioReason()!="clear"||PlaybackActive==null||PlaybackActive()||
            now<playbackGuard||micLease.Pair==null||!micLease.Pair.Paired||micLease.Pair.Holding||micLease.Pair.Settling){answerQuietAt=0;return;}
        if(answerQuietAt==0){answerQuietAt=now;return;}
        if(now-answerQuietAt<(speechBarriers>0?360:180))return;
        autoReply=false;PlayAnswer();
    }
    bool CurrentQuestion(SharedScene s){
        return questionId!=null&&ValidScene(s)&&s.Canvas!=null&&s.Canvas.VoiceUpdates&&s.Id==questionLease&&
            programSpeech==questionAttempt&&questionMic!=null&&questionMic==micLease&&clock.ElapsedMilliseconds<questionUntil;
    }
    void ExpireQuestion(){
        if(questionId==null)return;
        bool timedOut=modelReply==null&&clock.ElapsedMilliseconds>=questionUntil;ForgetQuestion();questionTimedOut=timedOut;
    }
    void ForgetQuestion(){questionId=null;questionMic=null;modelReply=null;autoReply=false;questionTimedOut=false;}
    void PlayAnswer(){
        if(!CurrentQuestion(sharedScene)||modelReply==null||SpeechPending||busy||building||detail!=null||manualDesk)return;
        if(micLease.Pair==null||!micLease.Pair.Paired||AudioReason()!="clear"||PlaybackActive==null||PlaybackActive()){
            notice.Text="请查看文字答复。朗读需要可靠的扬声器参考和安静的环境。";return;
        }
        var text=modelReply;autoReply=false;SayProgram(sharedScene,"模型答复。"+text);OverviewStatus();
    }
    void InterruptAdvice(){
        localQuestion=null;replyMic=null;ForgetQuestion();
        var shareNow=sharedScene;
        if(!ValidScene(shareNow)||!shareNow.Talk)return;
        shareNow.Turn=null;
        emit(new{kind="flow-scene-silence",lease=shareNow.Id});
    }
    void SayProgram(SharedScene scene,string message){
        if(!ValidScene(scene)||scene.Canvas==null||!scene.Canvas.VoiceUpdates||micLease==null||micLease.Pair==null||
           SpeechPending||micLease.Pair.Holding||micLease.Pair.Settling||clock.ElapsedMilliseconds<playbackGuard||
           !micLease.Pair.Paired||AudioReason()!="clear"||SpeakProgress==null||PlaybackActive==null||PlaybackActive())return;
        try{SpeakProgress(message);}catch{notice.Text+=" 本机播报失败。";}
    }
    string replyAttempt,replyLease,localQuestion;long replyDeadline;
    VoiceLease replyMic;long quietFrom;
    static bool LocalProgress(string words){
        switch(words){
            case "问进度":case "任务进度":case "问原因":case "为什么停了":case "问下一步":
            case "问刚才":case "问观察":case "问异常":case "问余量":case "还剩多久":case "问反馈":case "问交接":return true;
            default:return false;
        }
    }
    string ProgramAnswer(string words){
        string hint=ReviewedHint()??(programSent>programSeen?"上次输入未决，先核对原操作，不要重发。":
            programSent>0?"请先核对原窗口的实际结果。":"回会话说明后续目标。");
        if(words=="问刚才"||words=="问观察")return (String.IsNullOrEmpty(programReading)?"本段没有可报告的观察结论。":programReading)+hint;
        if(words=="问异常")return (ProgramCause(programReason)??(programReason=="complete"?"本段正常结束。":"请核对停止位置。"))+hint;
        if(words=="问下一步")return hint;
        if(words=="问反馈")return "尝试 "+programSent+" 次，看到反馈 "+programSeen+" 次。"+hint;
        if(words=="问交接")return "第 "+programPart+" 段，共 "+programParts+" 段，窗口 "+programSlot+"。"+
            (programComparison??"请核对停止位置。");
        if(words=="问余量"||words=="还剩多久")return "停下时本段约余 "+((stageTimeLeft+999)/1000)+" 秒，剩余额度 "+stageInputsLeft+" 次。未恢复操作。";
        if(words=="问原因"||words=="为什么停了")return ProgramCause(programReason)??
            (programReason=="complete"?"程序已结束。"+hint:programReason=="interrupted"?"收到插话或停止要求。"+hint:"请在会话中查看停止位置。");
        return "窗口 "+programSlot+"。观察 "+programFrames+" 帧，尝试 "+programSent+" 次，看到反馈 "+programSeen+" 次。";
    }
    void QueueProgramReply(SharedScene scope,string words){
        localQuestion=words;replyEpoch=speechEpoch;replyMic=micLease;quietFrom=0;replyAttempt=programSpeech;replyLease=scope.Id;replyDeadline=clock.ElapsedMilliseconds+3500;
    }
    void FlushProgramReply(){
        if(localQuestion==null)return;var s=sharedScene;long now=clock.ElapsedMilliseconds;
        if(!ValidScene(s)||s.Canvas==null||!s.Canvas.VoiceUpdates||replyMic==null||replyMic!=micLease||
            replyEpoch!=speechEpoch||replyLease!=s.Id||replyAttempt!=programSpeech){localQuestion=null;replyMic=null;return;}
        if(now>=replyDeadline){
            var textOnly=busy?"仍在停止，请核对原窗口。":ProgramAnswer(localQuestion);
            localQuestion=null;replyMic=null;notice.Text="未播报。"+textOnly+"任务未恢复。";return;
        }
        if(busy||building||detail!=null||SpeechPending||AudioReason()!="clear"||PlaybackActive!=null&&PlaybackActive()||now<playbackGuard){quietFrom=0;return;}
        if(quietFrom==0){quietFrom=now;return;}if(now-quietFrom<(speechBarriers>0?360:180))return;
        // Read final counts after the in-flight input has settled, never at onset.
        string text=ProgramAnswer(localQuestion);localQuestion=null;replyMic=null;notice.Text=text;SayProgram(s,text);
    }
    bool ProgramWords(string words){
        var scene=sharedScene;
        if(!ValidScene(scene)||scene.Canvas==null||!scene.Canvas.VoiceUpdates||programSpeech==null)return false;
        if(LocalProgress(words)){
            QueueProgramReply(scene,words);
            notice.Text=busy?"已暂停后续输入。等待原操作的反馈再报告。":ProgramAnswer(words);return true;
        }
        bool follow=words.StartsWith("追问",StringComparison.Ordinal);
        if(follow&&!FollowAvailable(scene)){notice.Text="上轮已失效或已追问三次，请用「问模型」说完整问题。";return true;}
        bool ask=follow||words.StartsWith("问模型",StringComparison.Ordinal);
        if(!ask&&!words.StartsWith("改目标",StringComparison.Ordinal)&&!words.StartsWith("告诉模型",StringComparison.Ordinal))return false;
        string text=words.Substring(follow?2:ask||words.StartsWith("改目标",StringComparison.Ordinal)?3:4).Trim(' ','：','，',',');
        if(text.Length<2||text.Length>240||text.Any(Char.IsControl)||HasWords||detail!=null||SpeechPending||AudioReason()!="clear"){
            notice.Text="已暂停，未转达。请在安静时说「问模型」或「改目标」加完整内容，最多 240 字。";return true;
        }
        var request=programSpeech;int rev=revision;
        if(!Confirm(ask?"向当前模型提问":"转达新的程序目标",ask?"确认后将问题发送给当前模型，可能计费。"+(autoRead.Checked?"答复会自动朗读。":micLease!=null&&micLease.Pair!=null&&micLease.Pair.Paired?"仅显示文字，可点播。":"没有配对的降回声参考，仅显示文字。")+"不会恢复任务。":"核对听写后，将这句话发送至当前模型。不会恢复或授权执行。",text,"仅转达这句话")||
           !Current(rev)||!ValidScene(scene)||request!=programSpeech||AudioReason()!="clear")return true;
        ForgetQuestion();
        if(ask){
            if(follow&&!FollowAvailable(scene))return true;
            string prior=follow?recentQuestion:null;followDepth=follow?followDepth+1:0;recentQuestion=null;
            questionId=Guid.NewGuid().ToString("D");questionAttempt=request;questionLease=scene.Id;questionMic=micLease;questionUntil=clock.ElapsedMilliseconds+60000;
            emit(new{kind="flow-scene-revision",lease=scene.Id,id=request,text,question=questionId,prior,depth=followDepth});
            notice.Text="已转达提问。任务保持暂停；若会话空闲，可发送「继续」。";OverviewStatus();return true;
        }
        EndDialogue();emit(new{kind="flow-scene-revision",lease=scene.Id,id=request,text});
        notice.Text="已请求转达。旧程序不会继续；新的提议仍需核对。";return true;
    }
    bool VoiceQuestion(string words){
        var scene=sharedScene;
        bool follow=words.StartsWith("追问",StringComparison.Ordinal),episode=words.StartsWith("问声画",StringComparison.Ordinal);
        string local=words=="问进度"||words=="任务进度"?"progress":words=="问下一步"?"next":words=="问变化"?"changes":null;
        if(local==null&&!episode&&!follow&&!words.StartsWith("问现场",StringComparison.Ordinal))return false;
        if(!ValidScene(scene)||!scene.Talk){notice.Text="请先在现场推理中开启语音问答。本句不会加入操作草稿。";return true;}
        if(episode&&!scene.Episodes){notice.Text="请在现场推理中允许声画摘要，并在会话中先对照一次声画。";return true;}
        if(follow&&(scene.AnsweredTurn==null||clock.ElapsedMilliseconds>=scene.AnsweredUntil)){notice.Text="上次回答已失效。请说「问现场」和完整问题。";return true;}
        string question=local!=null?"":words.Substring(follow?2:3).Trim(' ','：','，',',');
        if(local==null&&question.Length<2||busy||building||detail!=null||HasWords||held&&(local==null||local=="changes")||plan!=null||AudioReason()!="clear"){
            string retry=local!=null?words:episode?"问声画":follow?"追问":"问现场";
            string reason=busy||building?"上一步仍在处理。":detail!=null||held||plan!=null?"请先处理待核对项。":
                HasWords?"请先处理听写草稿。":AudioReason()!="clear"?"请等声音恢复清晰。":"请说完整问题。";
            notice.Text=reason+"准备好后再说「"+retry+"」"+(local!=null?"。不调用模型。":"加问题。");return true;
        }
        scene.EpisodeTurn=episode;scene.Turn=Guid.NewGuid().ToString("N");scene.TurnUntil=clock.ElapsedMilliseconds+26000;
        scene.LocalTurn=local!=null;scene.ChangeTurn=local=="changes";
        emit(new{kind="flow-scene-question",lease=scene.Id,turn=scene.Turn,question,local,episode,followUp=follow?scene.AnsweredTurn:null});
        scene.AnsweredTurn=null;scene.AnsweredUntil=0;
        notice.Text=scene.ChangeTurn?"正在本机对照控件，不调用模型。":scene.LocalTurn?"正在读取本机任务进度，不调用模型。":"正在只读分析。插话或 Esc 可中止。不会执行或修改草稿。";return true;
    }
    void VoiceAnswer(Dictionary<string,object> packet){
        var scene=sharedScene;
        if(!ValidScene(scene)||!scene.Talk||scene.Id!=SceneText(packet,"lease")||scene.Turn==null||
           scene.Turn!=SceneText(packet,"turn")||clock.ElapsedMilliseconds>=scene.TurnUntil)return;
        string answered=scene.Turn;scene.Turn=null;string answer=SceneText(packet,"answer");
        string source=SceneText(packet,"source");
        if(String.IsNullOrWhiteSpace(answer)||answer.Length>270||answer.Any(Char.IsControl)){notice.Text="系统提示 · 未收到有效回答。";return;}
        if((source=="local")!=scene.LocalTurn&&source!="system")return;
        if(source!="agreement"&&source!="single"&&source!="facts"&&source!="local"){notice.Text="系统提示 · "+answer;return;}
        if(busy||building||plan!=null||detail!=null||HasWords||SpeechPending||micLease==null||micLease.Pair==null||
           !micLease.Pair.Paired||AudioReason()!="clear"||PlaybackActive!=null&&PlaybackActive()){
            notice.Text="系统提示 · 正在操作或声音重叠，本次回答未播报。请在安静时重问。";return;
        }
        string label=scene.ChangeTurn?"本机控件对照":scene.LocalTurn?"本机进度":scene.EpisodeTurn?"刚才的声画摘要":source=="facts"?"仅播报核实的控件状态":source=="agreement"?"双模型回答一致":"会话模型回答";
        if(!scene.LocalTurn){scene.AnsweredTurn=scene.EpisodeTurn?null:answered;scene.AnsweredUntil=clock.ElapsedMilliseconds+45000;}
        notice.Text=label+" · "+answer+(scene.ChangeTurn?"（仅比较共享控件）":scene.LocalTurn?"（只读历史记录，已结束上次追问）":scene.EpisodeTurn?"（本片段仅答一次，继续请重新对照）":"（未执行，45 秒内可追问）");
        if(SpeakProgress!=null){try{SpeakProgress(label+"。"+answer);}catch{notice.Text+=" 本机播报失败。";}}
    }
    void CloseMic(){
        EndDialogue();waitingForQuiet=false;waitingEpoch=0;var old=micLease;micLease=null;voiceWindow.Cancel();heardUntil=0;
        if(old!=null){
            if(old.Pair!=null){old.Pair.Shutdown();if(!old.Pair.Released)releasing=old.Pair;}
            try{old.Engine.RecognizeAsyncCancel();}catch{}
            try{old.Engine.Dispose();}catch{}
        }
    }
    void VoicePost(VoiceLease v,Action f){
        if(!ended&&micLease==v&&IsHandleCreated)try{BeginInvoke((Action)(()=>{if(!ended&&micLease==v)f();}));}catch(InvalidOperationException){}
    }
    bool waitingForQuiet;
    int waitingEpoch;
    void VoiceTick(){
        if(questionId!=null&&!CurrentQuestion(sharedScene))ExpireQuestion();
        DispatchAnswer();FlushProgramReply();
        if(sharedScene!=null&&sharedScene.Turn!=null&&clock.ElapsedMilliseconds>=sharedScene.TurnUntil){
            InterruptAdvice();notice.Text="本次现场问答已超时。";
        }
        UpdateFence();
        var activePair=micLease==null?null:micLease.Pair;
        if(activePair!=null&&(activePair.Settling||waitingEpoch!=activePair.Overlaps))waitingForQuiet=true;
        if(waitingForQuiet&&activePair!=null&&!activePair.Settling&&!SpeechPending&&AudioReason()=="clear"){
            waitingForQuiet=false;waitingEpoch=activePair.Overlaps;voiceState.Text="可重说";
            notice.Text="已恢复安静。请重说完整的字段名或余项步号，旧操作不会自动继续。";
        }
        if(releasing!=null&&releasing.Released){
            releasing=null;voiceState.Text=HasWords?"听写已暂停":"已关麦";
            if(notice.Text=="正在释放麦克风和扬声器参考…")notice.Text="音频输入和参考流已释放。";
            Buttons();
        }
        var v=micLease;if(v==null||!v.Speaking||clock.ElapsedMilliseconds<heardUntil)return;
        if(v.Pair!=null)NoteDiscard(v.Pair.FlagsSince(v.Ahead));
        voiceWindow.Cancel();v.Speaking=false;heardUntil=0;
        v.Active=0;MarkMissed();EndHypothesis();
        string why=AudioReason();voiceState.Text=why=="clear"?"未听清":VoiceNote(why);notice.Text=why=="missing"?"缺少扬声器参考，仅用于暂停。关麦后可取消降回声再开麦。":"没有可用的完整语句。动作保持暂停，请重新说。";Buttons();
    }
    // The fence is set on the capture/recognizer thread, before any UI work.
    // A later recognition can supply draft text but cannot undo an earlier pause.
    void OnSpeech(VoiceLease v,bool detected,long ticks){
        if(v!=micLease)return;
        int signal=Interlocked.Increment(ref v.Signal);
        int serial=detected?Interlocked.Increment(ref v.Sequence):Volatile.Read(ref v.Sequence);
        long at=clock.ElapsedMilliseconds;int generation=bindings,task=intention,text=textRevision,words=spokenDraftVersion;
        VoicePost(v,()=>{
            if(signal<=Volatile.Read(ref v.Handled))return;
            InterruptAdvice();
            bool continuing=v.Speaking;
            if(!detected&&continuing&&v.Active!=0){
                // The detector may trail the recognizer. Do not tear down a matching
                // turn; the existing recognizer fence has already stopped dispatch.
                Volatile.Write(ref v.Handled,signal);return;
            }
            if(!continuing){
                turnHadPlan=busy||remainder!=null||HasTask;
                v.Binding=generation;v.Intention=task;v.Text=text;v.Words=words;v.Ahead=ticks;
                v.ReferenceGuard=false;v.StopPrefix=false;
            }
            if(detected&&continuing&&v.Active!=0){MarkMissed();v.ReferenceGuard=true;}
            bool blocked=speechEditor!=null||detail is LessonWindow||detail is SkillWindow;
            bool guiding=mode.SelectedIndex==1&&!busy&&!building&&detail==null&&token==null;
            bool playing=PlaybackActive!=null&&PlaybackActive();
            // Invalidate queued audio on the UI thread before handling a new utterance.
            if(!continuing)speechEpoch++;
            if(playing){speechBarriers=Math.Min(8,speechBarriers+1);speechCutAt=at;playbackGuard=at+550;if(HaltPlayback!=null)HaltPlayback();}
            v.Speaking=true;v.Active=detected?serial:0;
            v.ReferenceGuard|=blocked||playing||at<playbackGuard||clock.ElapsedMilliseconds-at>500||ticks<v.Floor;
            ignoreRecognition=v.ReferenceGuard||!SameUtteranceTarget(v);
            if(!blocked&&(!guiding||sharedScene!=null)){
                InvalidatePlan("已拦住后续步骤，正在等待本句结束。",true);
                if(!busy)State("stopped",detected?"检测到插话，后续操作已暂停。":"检测到声音起点，后续操作已暂停。等待识别。");
            }
            Volatile.Write(ref v.Handled,signal);lastVoiceAt=ticks;
            heardUntil=at+(detected?15000:1800);
            if(detected&&voiceWindow.Begin(serial,at,clock.ElapsedMilliseconds,false,0,ticks)!="listening")ignoreRecognition=true;
            voiceState.Text=ignoreRecognition?"仅暂停":detected?"正在听…":"声音起点";Buttons();
        });
    }
    bool SameUtteranceTarget(VoiceLease v){
        return v.Binding==bindings&&v.Intention==intention&&v.Text==textRevision&&v.Words==spokenDraftVersion;
    }
    void StopPrefix(VoiceLease v){
        int serial=Volatile.Read(ref v.Sequence);
        int signal=Interlocked.Increment(ref v.Signal);
        VoicePost(v,()=>{
            if(signal<=Volatile.Read(ref v.Handled))return;
            if(speechEditor!=null){HaltListeningTurn();if(HaltPlayback!=null)HaltPlayback();Buttons();return;}
            if(!v.Speaking||v.Active!=serial||detail!=null||plan!=null||busy&&v.Active==0){Stop();return;}
            // SpeechDetected already revoked the plan. Retain this utterance only
            // to receive an explicit correction following the stop prefix.
            v.StopPrefix=true;if(HaltPlayback!=null)HaltPlayback();
            Volatile.Write(ref v.Handled,signal);
            voiceState.Text="已停 · 仍在听";notice.Text="已暂停后续操作，可接着说要更正的字段。";Buttons();
        });
    }
    void SpokenStop(VoiceLease v){
        int signal=Interlocked.Increment(ref v.Signal);
        VoicePost(v,()=>{
            if(signal<=Volatile.Read(ref v.Handled))return;
            if(speechEditor!=null){
                HaltListeningTurn();if(HaltPlayback!=null)HaltPlayback();
                voiceState.Text="已停 · 编辑中";Buttons();return;
            }
            if(signal==Volatile.Read(ref v.Signal))Stop();
            else{InvalidatePlan("已停。请核对下一句。",true);v.Speaking=false;v.Active=0;Volatile.Write(ref v.Handled,signal);}
            voiceState.Text="已停 · 仍在听";Buttons();
        });
    }
    async void AfterSilence(VoiceLease v,int serial,RecognitionResult result,long at){
        var stream=v.Pair;
        // EndSilenceTimeout can fire during the final quiet blocks. Hold delivery,
        // but never extend the original recognised-result deadline.
        while(micLease==v&&!ended&&stream!=null&&stream.Holding&&v.Active==serial&&
            clock.ElapsedMilliseconds-at<230)await System.Threading.Tasks.Task.Delay(25);
        if(ended||micLease!=v||!v.Speaking||v.Active!=serial)return;
        FinalWords(v,serial,result,at);
    }
    void FinalWords(VoiceLease v,int serial,RecognitionResult result,long at){
        if(!v.Speaking||v.Active!=serial||serial!=Volatile.Read(ref v.Sequence)||voiceWindow.Earlier(serial,result))return;
        try{
            var audio=result.Audio;string text=result.Text.Trim().TrimEnd('。','！','!');
            if(audio==null||audio.AudioPosition.Ticks<v.Floor||!voiceWindow.SameUtterance(serial,audio.AudioPosition.Ticks,audio.Duration.Ticks)||
                audio.AudioPosition.Ticks>lastVoiceAt+8000000L||audio.Duration.TotalSeconds>15){
                voiceWindow.Cancel();v.Active=0;v.Speaking=false;EndHypothesis();MarkMissed();
                notice.Text="这段识别不属于当前语句，旧动作仍暂停。请重说。";return;
            }
            bool timely=voiceWindow.Accept(serial,at,clock.ElapsedMilliseconds,false,true);
            v.Speaking=false;voiceState.Text="正在听写";
            v.Active=0;EndHypothesis();
            if(Volatile.Read(ref v.Sequence)!=serial||v.Pair==null||!v.Pair.Fresh||!timely||!(result.Confidence>=.55&&result.Confidence<=1)||text.Length<1||text.Length>FlowLimits.Goal){MarkMissed();notice.Text="识别延迟或把握不足，未采用。请重说。";return;}
            int flags=v.Pair==null?DuplexFilter.Uncertain:v.Pair.During(audio.AudioPosition.Ticks,audio.Duration.Ticks);
            // Only a clean, independently timestamped phrase after a barge-in
            // can reach the local confirmation dialog. Never resume an action.
            if(ignoreRecognition&&!v.StopPrefix&&speechCutAt>0&&clock.ElapsedMilliseconds-speechCutAt<5000&&GroupOpen&&v.Pair.Paired&&
               !v.Pair.Holding&&!v.Pair.Settling&&flags==0&&SameUtteranceTarget(v)&&detail==null&&
               PlaybackActive!=null&&!PlaybackActive()&&AudioReason()=="clear"&&result.Confidence>=.8&&
               (LocalProgress(text)||text.StartsWith("追问",StringComparison.Ordinal)||text.StartsWith("问模型",StringComparison.Ordinal)||text.StartsWith("改目标",StringComparison.Ordinal))){
                speechCutAt=0;if(ProgramWords(text))return;
            }
            if(ignoreRecognition||v.Pair.Holding||!SameUtteranceTarget(v)||flags!=0||detail!=null||PlaybackActive!=null&&PlaybackActive()){
                NoteDiscard(flags);
                if(!SameUtteranceTarget(v)){MarkMissed();notice.Text="听取过程中窗口、草稿或任务已换，本句没有沿用到新任务。请重新说。";return;}
                MarkMissed();
                voiceState.Text=flags!=0?VoiceNote(FrameGuard(flags)):"需重说";
                if((flags&VoiceFront.MultipleVoices)!=0){notice.Text="疑似两段人声同时出现，已暂停。请等提示可重说后，单独说出完整目标。";return;}
                if((flags&DuplexFilter.Missing)!=0){notice.Text="扬声器参考不完整，本句只暂停。若设备不提供参考，请关麦后取消「降回声」再开麦。";return;}
                if((flags&VoiceFront.Clipped)!=0){notice.Text="声音出现削波，仅暂停。请降低音量后重说。";return;}
                notice.Text="检测到播放、重叠、窗口切换或证据不完整。只暂停，未采纳这句话。请在安静时重说。";return;
            }
            var combined=StopLead.Match(text);
            if(v.StopPrefix||combined.Success){
                if(!combined.Success||!RevisionPhrase(combined.Groups[1].Value)||!turnHadPlan){
                    MarkMissed();notice.Text="动作已停。更正请说「把城市改成南京」。";return;
                }
                InvalidatePlan("旧方案已停，改口待核对。",true);
                text=combined.Groups[1].Value;
            }
            if(ProgramWords(text)||VoiceQuestion(text))return;
            if(GroupOpen&&!manualDesk){notice.Text="旧程序已暂停。要转达改口，请说「改目标」加完整要求，或在会话中输入。";return;}
            if(HandleGuideWords(text))return;
            if(SpeechPending&&(text=="下一步"||text=="读取控件"||text=="预演")){MarkMissed();return;}
            if(text=="下一步"&&mode.SelectedIndex==1){ShowGuide();return;}
            if(text=="预演"){if(!HasWords)Preview();else notice.Text="先检查听写，再点「采用并预演」。";return;}
            if(text=="读取控件"){if(!HasWords)ReadControls();else notice.Text="请先处理听写，以免更换目标。";return;}
            AppendWords(text);
        }catch{voiceWindow.Cancel();v.Speaking=false;v.Active=0;MarkMissed();EndHypothesis();notice.Text="语音片段不可用，请重新说。";}
        finally{Buttons();}
    }
    void ChangeMic(){
        if(!GroupOpen){Stop();CloseMic();return;}
        FenceProgram(null,null);InvalidatePlan("语音设备切换，已暂停原任务，窗口授权仍有效。",true);
        HaltListeningTurn();if(HaltPlayback!=null)HaltPlayback();CloseMic();
    }
    void ToggleMic(){
        if(!listen.Checked){
            ChangeMic();
            voiceState.Text=releasing!=null?"释放中…":HasWords?"听写已暂停":"已关麦";
            notice.Text=releasing==null?"麦克风和回声参考已关闭。":"正在释放麦克风和扬声器参考…";Buttons();return;
        }
        ChangeMic();
        try{
            var engine=voiceFactory();var v=new VoiceLease{Engine=engine};micLease=v;
            engine.SpeechDetected+=(sender,e)=>OnSpeech(v,true,e.AudioPosition.Ticks);
            engine.SpeechHypothesized+=(sender,e)=>{
                var t=e.Result.Text;if(Studio.Interrupt(t)){StopPrefix(v);return;}
                int serial=Volatile.Read(ref v.Sequence);long at=clock.ElapsedMilliseconds;
                VoicePost(v,()=>{
                    if(v.Speaking&&!v.StopPrefix&&serial==Volatile.Read(ref v.Sequence)&&!ignoreRecognition&&v.Pair!=null&&!v.Pair.Paired&&SameUtteranceTarget(v)&&!voiceWindow.Earlier(serial,e.Result)&&voiceWindow.Accept(serial,at,clock.ElapsedMilliseconds,false,false)){
                        banner.Text="听取中 · "+t;VoiceHint(t);
                    }
                });
            };
            engine.SpeechRecognitionRejected+=(sender,e)=>{
                int serial=Volatile.Read(ref v.Sequence);
                VoicePost(v,()=>{if(v.Active==serial&&serial==Volatile.Read(ref v.Sequence)&&!voiceWindow.Earlier(serial,e.Result)&&voiceWindow.Reject(serial)){if(v.Pair!=null)NoteDiscard(v.Pair.FlagsSince(lastVoiceAt));v.Speaking=false;v.Active=0;MarkMissed();EndHypothesis();voiceState.Text="未听清";notice.Text="未采用这句话，动作保持暂停。";Buttons();}});
            };
            engine.SpeechRecognized+=(sender,e)=>{
                var result=e.Result;if(Studio.Interrupt(result.Text)){SpokenStop(v);return;}
                long at=clock.ElapsedMilliseconds;int serial=Volatile.Read(ref v.Sequence);
                VoicePost(v,()=>AfterSilence(v,serial,result,at));
            };
            engine.RecognizeCompleted+=(sender,e)=>VoicePost(v,()=>{listen.Checked=false;notice.Text="本地语音已结束，请检查设备。";});
            v.Pair=new DuplexInput(suppressEcho.Checked,()=>{
                Interlocked.Increment(ref v.Signal);VoicePost(v,()=>{listen.Checked=false;notice.Text="输入设备、采样时间或参考流异常。已停发并关闭语音，请检查设备后重新开麦。";});
            },ticks=>OnSpeech(v,false,ticks));
            v.Pair.Begin();
            engine.SetInputToAudioStream(v.Pair,new SpeechAudioFormatInfo(16000,AudioBitsPerSample.Sixteen,AudioChannel.Mono));
            engine.RecognizeAsync(RecognizeMode.Multiple);
            voiceState.Text="正在听写";
            notice.Text=(suppressEcho.Checked?"麦克风和默认扬声器参考仅在本机处理。":"麦克风本地听写。")+"说「停止」撤销后续任务。取消中文语音可关麦。";
            Buttons();
        }catch{listen.Checked=false;notice.Text="无法开启语音，请检查中文识别包和已选择的音频设备。";}
    }
}
