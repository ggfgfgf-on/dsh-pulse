using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Automation;
using System.Windows.Forms;

// Each recording is confined to one user-picked UIA element. Subscribe and
// remove the handler on the same MTA worker, even on timeout or cancellation.
sealed class LessonAction {
    internal readonly FlowField Field;
    internal readonly string Line,Summary,Observed;
    internal static bool Allowed(FlowField f){return f.Item.InvokeRole==null&&!f.Item.InitiallyDisabled&&f.Item.Op=="press"||f.Item.Op=="scroll"||f.Item.Op=="tab";}
    LessonAction(FlowField f,string suffix,string description,string observed){
        Field=f;Observed=observed;Line=f.Key+suffix;Summary=description;
    }
    internal static LessonAction Read(FlowField f,Action ready,CancellationToken cancel){
        cancel.ThrowIfCancellationRequested();
        if(f.Window.Fresh().Count(t=>t.Op==f.Item.Op&&t.Label==f.Item.Label)!=1)throw new InvalidOperationException("目标已缺失或重名，未开始观察。");
        var target=f.Resolve();var watch=Stopwatch.StartNew();
        if(!Allowed(f))throw new InvalidOperationException();
        if(target.Op=="press"){
            var node=target.Node;int hits=0,armed=0;int[] key=node.GetRuntimeId();
            if(key==null||key.Length==0||!node.Current.IsEnabled||node.Current.IsPassword)throw new InvalidOperationException();
            AutomationEventHandler callback=(sender,e)=>{
                if(Volatile.Read(ref armed)==0||cancel.IsCancellationRequested||e.EventId!=InvokePattern.InvokedEvent)return;
                try{
                    var fired=sender as AutomationElement;
                    if(fired!=null&&fired.GetRuntimeId().SequenceEqual(key))Interlocked.Increment(ref hits);
                }catch(ElementNotAvailableException){}catch(InvalidOperationException){}
            };
            Automation.AddAutomationEventHandler(InvokePattern.InvokedEvent,node,TreeScope.Element,callback);
            try{
                cancel.ThrowIfCancellationRequested();ready();Volatile.Write(ref armed,1);
                while(watch.ElapsedMilliseconds<60000&&!cancel.WaitHandle.WaitOne(65)){
                    if(Volatile.Read(ref hits)==0)continue;
                    if(cancel.WaitHandle.WaitOne(180))break;
                    f.Window.App.Tie();
                    if(Volatile.Read(ref hits)!=1)throw new InvalidOperationException("收到多次按钮调用，无法判断哪一次属于示范。");
                    return new LessonAction(f,"!","收到一次所选按钮的调用事件。只记为末步，未核验业务结果。",null);
                }
            }finally{Automation.RemoveAutomationEventHandler(InvokePattern.InvokedEvent,node,callback);}
        }else{
            string initial=FlowField.Read(target),prior=null;
            if(target.Op=="tab"&&ControlState.Observed("tab",initial)=="select")throw new InvalidOperationException("这个页签已经选中。请先切回起始页，再开始观察。");
            cancel.ThrowIfCancellationRequested();ready();
            while(watch.ElapsedMilliseconds<60000&&!cancel.WaitHandle.WaitOne(135)){
                string value=FlowField.Read(f.Resolve());
                if(value==initial||prior!=value){prior=value;continue;}
                if(target.Op=="tab"){
                    if(ControlState.Observed("tab",value)!="select")continue;
                    var begin=initial.Split(';');var end=value.Split(';');
                    if(begin[0]!=end[0]||begin[1]!=end[1])throw new InvalidOperationException("页签组发生变动，已停止。");
                    return new LessonAction(f," select","两次读到目标页签处于选中状态。",value);
                }
                double before=Double.Parse(initial,CultureInfo.InvariantCulture),after=Double.Parse(value,CultureInfo.InvariantCulture);
                if(Math.Abs(after-before)<.001)continue;
                return new LessonAction(f,after>before?" down":" up",String.Format("观察到 {0:0.##}% → {1:0.##}%。只记录{2}一页，实际距离由应用决定。",before,after,after>before?"下翻":"上翻"),value);
            }
        }
        cancel.ThrowIfCancellationRequested();throw new TimeoutException();
    }
}

sealed class LessonActionWindow : Form {
    readonly ComboBox choices=new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList};
    readonly Label note=new Label{UseMnemonic=false};
    readonly Button begin=new Button(),keep=new Button(),more=new Button();
    readonly CancellationTokenSource stop=new CancellationTokenSource();
    readonly bool canContinue;bool running,leaving;
    readonly Action<FlowField> preflight;readonly bool previous;
    internal LessonAction Result {get;private set;}
    internal bool Next {get;private set;}
    internal bool WantsFields {get;private set;}
    readonly Button fieldsButton=new Button(),done=new Button();
    internal LessonActionWindow(List<FlowField> fields,bool another,Font font,int page,int count,bool haveFields,Action<FlowField> validate){
        preflight=validate;previous=count>0;
        canContinue=another;Font=font;Text="示范本段最后一个动作";StartPosition=FormStartPosition.CenterParent;
        ClientSize=new Size(700,347);FormBorderStyle=FormBorderStyle.FixedDialog;MinimizeBox=MaximizeBox=false;
        var label=new Label{Text="第 "+page+" 段 · 已整理 "+count+" 步。先示范字段，或直接选一个动作。点「开始观察」后再去原窗口操作。若手动点击，按钮会产生实际作用。"};
        label.SetBounds(18,14,660,62);choices.SetBounds(18,80,658,35);choices.AccessibleName="要示范的目标";
        foreach(var f in fields.Where(LessonAction.Allowed))choices.Items.Add(f);
        choices.SelectedIndexChanged+=(s,e)=>begin.Enabled=choices.SelectedIndex>=0&&!running;
        note.SetBounds(18,126,661,84);note.Text="页签和滚动可接下一段；按钮只作为最后一步。等待上限 60 秒。";
        begin.SetBounds(18,232,140,38);begin.Text="开始观察";begin.Enabled=false;begin.Click+=(s,e)=>Watch();
        keep.SetBounds(170,232,144,38);keep.Text="加入并结束";keep.Enabled=false;keep.Click+=(s,e)=>Accept(false);
        more.SetBounds(324,232,202,38);more.Text="加入并示范下一页";more.Enabled=false;more.Click+=(s,e)=>Accept(true);
        var back=new Button{Text="放弃  Esc",DialogResult=DialogResult.Cancel};back.SetBounds(548,232,128,38);CancelButton=back;
        fieldsButton.SetBounds(18,287,188,36);fieldsButton.Text="先示范本页字段";fieldsButton.Enabled=!haveFields&&fields.Any(x=>ControlState.Teachable(x)&&x.Item.Op!="tab");
        fieldsButton.Click+=(s,e)=>{WantsFields=true;DialogResult=DialogResult.OK;};
        done.SetBounds(221,287,230,36);done.Text="保留已整理步骤，结束";done.Enabled=previous;
        done.Click+=(s,e)=>{DialogResult=DialogResult.OK;};
        Controls.AddRange(new Control[]{label,choices,note,begin,keep,more,back,fieldsButton,done});
        FormClosing+=(s,e)=>{leaving=true;stop.Cancel();};
        FormClosed+=(s,e)=>{if(!running)stop.Dispose();};
    }
    void Accept(bool next){
        if(running||Result==null||next&&!more.Enabled)return;Next=next;DialogResult=DialogResult.OK;
    }
    async void Watch(){
        var field=choices.SelectedItem as FlowField;if(running||leaving||field==null||Result!=null)return;
        try{preflight(field);}catch(Exception ex){note.Text="请勿操作原应用。"+ex.Message;return;}
        begin.Enabled=choices.Enabled=fieldsButton.Enabled=done.Enabled=false;running=true;note.Text="正在核对目标，请先不要操作…";
        var signal=stop.Token;
        try{
            var item=await Task.Run(()=>LessonAction.Read(field,()=>{
                if(!signal.IsCancellationRequested)Invoke((Action)(()=>{if(!leaving)note.Text="正在观察："+field.Caption+"。请到原窗口操作一次。";}));
            },signal));
            if(leaving||signal.IsCancellationRequested)return;
            Result=item;note.Text=item.Summary+" 核对后再加入草稿。";keep.Enabled=true;
            more.Enabled=canContinue&&item.Observed!=null;
        }catch(Exception ex){
            if(!leaving)note.Text=ex is TimeoutException?"没有取得动作证据。":
                ex is InvalidOperationException&&ex.Message.Any(c=>c>127)?ex.Message:"目标或事件不可用。未记录此动作。";
            if(!leaving){done.Enabled=previous;note.Text+=" 请核对原应用，不要重复点击。可保留此前已整理的步骤。";}
        }finally{running=false;if(leaving)stop.Dispose();}
    }
}

sealed partial class FlowDesk {
    readonly Button recordAction=new Button(),recordDraft=new Button();
    FlowStore.Edition recorded;int recordingBinding;
    static void CheckDemonstration(List<FlowField> snapshot,List<FlowField> initial,List<string> previous,List<FlowStep> fields,int page,FlowField action){
        var dry=new List<string>(previous);var segment=new List<FlowStep>(fields);
        string suffix=action.Item.Op=="press"?"!":action.Item.Op=="tab"?" select":" down";
        segment.Add(FlowStep.Parse(action.Key+suffix,snapshot));
        foreach(var step in segment){
            if(snapshot.Count(f=>f.RoleKey==step.Dest.RoleKey)!=1||step.From!=null&&snapshot.Count(f=>f.RoleKey==step.From.RoleKey)!=1)
                throw new InvalidOperationException("示范目标或来源重名。尚未开始观察，请选择唯一目标。");
            string named=LabelStep(step);
            if(step.Op=="scroll")LabelStep(FlowStep.Parse(action.Key+" up",snapshot));
            dry.Add(page==1?step.Script:(step==segment[0]?PageTag:"")+named);
        }
        if(dry.Count>FlowLimits.Steps||String.Join(Environment.NewLine,dry).Length>FlowLimits.Script)throw new InvalidOperationException("示范过长，请先保留已整理部分。");
        FlowStore.Temporary(dry,initial);
    }
    static string LabelStep(FlowStep step){
        string key=step.Dest.Window.Slot+"的"+step.Dest.Item.Label;string line;
        if(step.Bridge!=null)line=(step.Bridge=="web"?"网页行转填到":step.Bridge=="save"?"打开另存为":"业务核验")+key;
        else switch(step.Op){
            case "press":line="点击"+key;break;
            case "scroll":line=key+(step.Value=="down"?"下翻":"上翻");break;
            case "toggle":line=(step.Value=="on"?"勾选":"取消勾选")+key;break;
            case "range":line="把"+key+"调到"+step.Value.Substring(4);break;
            case "fill":line=step.From==null?key+"填为"+step.Value:"把"+step.From.Window.Slot+"的"+step.From.Item.Label+"转填到"+key;break;
            default:line="选中"+step.Dest.Role+key;break;
        }
        var check=FutureStep(line);
        if(check.Destination!=step.StoredRole||check.Source!=(step.From==null?null:step.From.RoleKey)||
            (check.Literal??"")!=(step.Value??""))throw new InvalidOperationException("控件名称或内容无法用标签唯一描述，请改用手工分段。");
        return line;
    }
    void UpdateRecording(){
        recordAction.Enabled=!building&&!busy&&!HasWords&&!SpeechPending&&fields.Count>0;
        recordDraft.Enabled=!building&&!busy&&recorded!=null&&!HasWords&&!SpeechPending;
        recordDraft.Text=recorded==null?"载入示范":"载入示范 "+(recorded.Steps.Length+recorded.Deferred.Length);
    }
    void LoadRecording(){
        if(recorded==null||!CanStart(false)||HasWords)return;
        if(recordingBinding==bindings||fields.Count==0){notice.Text="请返回示范起始页，重新读取控件或浏览原列表，再载入示范。";return;}
        if(remainder!=null||hasTail||held){notice.Text="先处理原任务的未派发清单和待核对记录。";return;}
        InvalidatePlan("");int rev=revision;
        using(var map=new SkillWindow("动作示范",new[]{recorded},fields,Font)){
            detail=map;try{if(map.ShowDialog(this)!=DialogResult.OK||!Current(rev)||map.Draft==null)return;}finally{detail=null;}
            string draftText=String.Join(Environment.NewLine,map.Draft);
            if(draftText.Length>editor.MaxLength){notice.Text="示范超出草稿长度，请分开示范。";return;}
            if(!Confirm("载入为新任务","原应用中已做过示范。载入不执行；请确认起始页和按钮是否可再次使用。",draftText,"仅载入草稿"))return;
            Remember();loadedName=loadedStamp=null;mode.SelectedIndex=0;Edit(draftText);recorded=null;
            State("staged","请核对起始页和每步目标，再点预演。按钮只可单步确认。");
        }
    }
    async void DemonstrateActions(){
        if(!CanStart()||HasWords)return;RefreshTicket(true);
        if(remainder!=null||held||hasTail){notice.Text="请先处理未派发步骤和待核对记录，再开始独立示范。";return;}
        if(recorded!=null&&!Confirm("开始另一份示范","新示范整理完成时会替换原来未载入的示范。","当前暂存 "+(recorded.Steps.Length+recorded.Deferred.Length)+" 步。","开始新示范"))return;
        InvalidatePlan("");int rev=revision,generation=bindings;var initial=fields;var snapshot=fields;
        var script=new List<string>();var review=new List<string>();bool captured=false,stored=false;SelectedPage anchor;
        building=true;State("learning","按页观察选定动作，最多 16 段、共 48 步。Esc 放弃本次示范。");
        try{
            for(int page=1;page<=FlowLimits.Pages;page++){
                var segment=new List<FlowStep>();LessonAction action=null;bool more=false;
                while(script.Count+segment.Count<FlowLimits.Steps){
                    using(var choice=new LessonActionWindow(snapshot,page<FlowLimits.Pages&&script.Count+segment.Count<FlowLimits.Steps-1,Font,page,script.Count+segment.Count,segment.Count>0,f=>CheckDemonstration(snapshot,initial,script,segment,page,f))){
                        detail=choice;captured=true;
                        try{if(choice.ShowDialog(this)!=DialogResult.OK||!Current(rev))return;}finally{detail=null;}
                        if(!choice.WantsFields){action=choice.Result;more=choice.Next;break;}
                    }
                    var local=snapshot.Where(x=>x.Item.Op!="tab"&&ControlState.Teachable(x)).ToList();
                    using(var form=new LessonWindow(local,WindowNames(),Font)){
                        detail=form;try{if(form.ShowDialog(this)!=DialogResult.OK||!Current(rev)||form.Draft==null)return;}finally{detail=null;}
                        segment.AddRange(form.Draft.Select(x=>FlowStep.Parse(x,snapshot)));
                    }
                }
                if(action!=null)segment.Add(FlowStep.Parse(action.Line,snapshot));
                if(segment.Count==0&&script.Count>0)break;
                if(segment.Count==0||script.Count+segment.Count>FlowLimits.Steps)throw new InvalidOperationException("每一段至少一步，总共不超过 48 步。");
                foreach(var s in segment){
                    if(snapshot.Count(f=>f.RoleKey==s.Dest.RoleKey)!=1||s.From!=null&&snapshot.Count(f=>f.RoleKey==s.From.RoleKey)!=1)
                        throw new InvalidOperationException("动作示范要求每段内目标与转填来源唯一。请缩小范围或手工编排。");
                    string prefix=page>1&&s==segment[0]?PageTag:"";string line=LabelStep(s);
                    review.Add(prefix+line);script.Add(page==1?s.Script:prefix+line);
                }
                if(!more)break;
                if(action==null||action.Observed==null||page==FlowLimits.Pages||script.Count>=FlowLimits.Steps)throw new InvalidOperationException("无法继续跨页观察。");
                anchor=new SelectedPage(new FlowStep{Dest=action.Field,After=action.Observed},snapshot);
                var previous=await Task.Run(()=>anchor.Snapshot(()=>Current(rev)));
                await Task.Delay(160);if(!Current(rev))return;
                snapshot=await Task.Run(()=>anchor.Snapshot(()=>Current(rev)));
                if(!Current(rev))return;
                if(!SelectedPage.Same(previous,snapshot))throw new InvalidOperationException("新页控件未稳定，请重新示范。");
            }
            if(script.Count==0||String.Join(Environment.NewLine,script).Length>editor.MaxLength)throw new InvalidOperationException("示范为空或过长。");
            var output=FlowStore.Temporary(script,initial);output.Saved="本面板暂存 · 动作示范";
            if(!Confirm("整理动作示范","仅暂存这份草稿。示范期间在原应用所做的操作不会撤销或自动重复。",String.Join(Environment.NewLine,review),"暂存示范"))return;
            recorded=output;recordingBinding=generation;stored=true;
        }catch(Exception ex){
            if(Current(rev)){
                string message=Reason(ex);
                if(script.Count>0&&script.Count<=FlowLimits.Steps&&String.Join(Environment.NewLine,script).Length<=editor.MaxLength&&
                    Confirm("示范中断 · 保留已整理的步骤？","请核对原应用，勿重复点击。只暂存下列动作，不执行。",message+Environment.NewLine+String.Join(Environment.NewLine,review),"保留已整理部分")){
                    try{var prefix=FlowStore.Temporary(script,initial);prefix.Saved="中断前的示范";recorded=prefix;recordingBinding=generation;stored=true;}
                    catch(Exception){message="已整理部分也无法安全绑定。请在原应用中核对，本次不再观察。";}
                }
                notice.Text=message;
            }
        }
        finally{
            building=false;detail=null;
            if(!ended){
                string message=notice.Text;bool live=Current(rev);if(message.StartsWith("按页观察",StringComparison.Ordinal))message="";
                if(captured&&generation==bindings)SelectionChanged();
                State("stopped",stored&&live?"示范已暂存。返回起始页，重读控件，再点「载入示范」。":
                    (live&&message.Length>0?message+" ":"")+"示范已停止，没有自动执行。请重读原窗口。");
            }
        }
    }
}
