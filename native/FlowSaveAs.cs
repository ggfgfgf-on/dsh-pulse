using System;
using System.IO;
using System.Linq;
using System.Diagnostics;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Windows.Automation;

sealed partial class Surface {
    internal bool IsSaveAs(Surface owner){
        return IsOwnedBy(owner)&&!owner.EnabledNow&&EnabledNow&&ClassOf(hwnd)=="#32770"&&
            (title=="另存为"||String.Equals(title,"Save As",StringComparison.OrdinalIgnoreCase));
    }
}

// Office and browser downloads can outlive a dialog. Evidence here is limited to
// the chosen local path and two fresh openings; this cannot attest a business commit.
static partial class FlowStore {
    internal static string LocalOutput(string path,bool mustBeNew){
        var ext=Path.GetExtension(path).ToLowerInvariant();
        if(!new[]{".txt",".csv",".pdf",".docx",".xlsx",".pptx",".json"}.Contains(ext))
            throw new InvalidOperationException("只支持另存为文本、CSV、JSON、PDF 或非宏 Office 文档。");
        string full=SheetReview.Local(path,ext);
        if(full!=path||full.Length>160||full.Any(Char.IsControl)||!Directory.Exists(Path.GetDirectoryName(full)))
            throw new InvalidOperationException("请选本地固定磁盘目录，完整路径不超过 160 字。");
        if(mustBeNew&&(File.Exists(full)||Directory.Exists(full)))throw new InvalidOperationException("目标名称已被占用，只能选择新文件名。");
        return full;
    }
    static string OpenProof(string path){
        using(var f=SheetReview.Open(LocalOutput(path,false)))return SheetReview.ID(f)+":"+SheetReview.Hash(f);
    }
    internal static string ReadFileTwice(string path,Func<bool> valid){
        string before=null;var age=Stopwatch.StartNew();
        while(age.ElapsedMilliseconds<2800&&valid()){
            try{
                string proof=OpenProof(path);
                if(before==proof&&valid()&&age.ElapsedMilliseconds<2800)return proof;
                before=proof;
            }catch(IOException){before=null;}catch(UnauthorizedAccessException){before=null;}
            catch(InvalidOperationException){return null;}catch(InvalidDataException){return null;}
            System.Threading.Thread.Sleep(150);
        }
        return null;
    }
}

sealed partial class FlowDesk {
    readonly Button saveExternal=new Button();
    static bool NameField(FlowField field){
        if(field==null||field.Item.Op!="fill")return false;
        var el=field.Resolve().Node.Current;
        return el.AutomationId=="1001"&&(el.Name.StartsWith("文件名",StringComparison.Ordinal)||el.Name.StartsWith("File name",StringComparison.OrdinalIgnoreCase));
    }
    static bool SaveButton(Surface.Target row){
        if(row.Op!="press"||row.Node.Current.AutomationId!="1")return false;
        var label=row.Label.Replace("&","").Trim();
        return label=="保存"||label=="保存(S)"||String.Equals(label,"Save",StringComparison.OrdinalIgnoreCase);
    }
    static string SaveExternal(FlowField filename,Surface owner,string path,string previous,FlowField button,Func<bool> current,FlowStore.Ticket opening){
        using(FlowStore.Lock()){
            var prior=FlowStore.Previous();
            if(FlowStore.WaitingBusiness(prior))throw new InvalidOperationException("请先查业务回执，尚未保存。");
            if(opening!=null){
                if(!FlowStore.IsWaitingDialog(prior)||FlowStore.Ref(prior)!=FlowStore.Ref(opening)||prior.DialogKey!=SaveSignature(prior,owner,filename,button,previous))
                    throw new InvalidOperationException("原另存对话框或票据已变化。未填写文件名。");
                var fresh=SnapshotSave(prior,owner);
                if(fresh==null||fresh.Signature!=prior.DialogKey||!current())
                    throw new InvalidOperationException("原另存对话框或票据已变化。未填写文件名。");
            }else if(prior!=null&&(prior.Unresolved||FlowStore.HasRemainder(prior)))throw new InvalidOperationException("请先核对上次操作或处理现有断点。");
            if(!current()||!filename.Window.App.IsSaveAs(owner)||!NameField(filename))throw new OperationCanceledException();
            FlowStore.LocalOutput(path,true);
            var live=filename.Resolve();var edit=FlowField.Edit(live);
            if(edit.Current.Value!=previous||!current())throw new InvalidOperationException("文件名已改变，操作取消。");
            if(!SaveButton(button.Resolve()))throw new InvalidOperationException("原保存按钮已改变。");
            var p=new FlowPlan(new[]{button.Key+"!"},new System.Collections.Generic.List<FlowField>{button},current);
            if(opening!=null){p.OpenRef=FlowStore.Ref(prior);p.ParentRun=prior.Origin;p.StartAt=prior.Ordinal-1;}
            var t=FlowStore.Prepare(p,p.Current,path,opening);bool touched=false;
            try{
                if(!current()||edit.Current.Value!=previous||!filename.Window.App.IsSaveAs(owner))throw new OperationCanceledException();
                t.SavePhase="path";FlowStore.Finish(t,"pending");
                if(!current()||!filename.Window.App.IsSaveAs(owner)||edit.Current.Value!=previous)throw new OperationCanceledException();
                touched=true;edit.SetValue(path);
                if(!current()||FlowField.Read(filename.Resolve())!=path||!filename.Window.App.IsSaveAs(owner))throw new OperationCanceledException();
                var save=button.Resolve();
                if(!SaveButton(save)||!NameField(filename)||FlowField.Read(filename.Resolve())!=path)throw new OperationCanceledException();
                FlowStore.LocalOutput(path,true);
                if(!current())throw new OperationCanceledException();
                t.SavePhase="save";FlowStore.Finish(t,"pending");
                FlowStore.LocalOutput(path,true);
                if(!current()||!filename.Window.App.IsSaveAs(owner)||FlowField.Read(filename.Resolve())!=path||!current())throw new OperationCanceledException();
                var confirmed=button.Resolve();
                if(!SaveButton(confirmed)||!NameField(filename)||FlowField.Read(filename.Resolve())!=path||!filename.Window.App.IsSaveAs(owner))throw new OperationCanceledException();
                var invoke=(InvokePattern)confirmed.Node.GetCurrentPattern(InvokePattern.Pattern);
                FlowStore.LocalOutput(path,true);if(!current())throw new OperationCanceledException();
                invoke.Invoke();
                t.SavePhase="sent";FlowStore.Finish(t,"dispatched");
                string pin=FlowStore.ReadFileTwice(path,current);
                if(pin==null)return null;
                t.SavePhase="read";t.OutputProof=t.Mark(pin);FlowStore.Finish(t,"file-observed");return t.Run;
            }catch{if(!touched)FlowStore.Finish(t,"unsent");throw;}
        }
    }
    async Task PickAndSave(FlowField field,Surface parent,FlowField save,string previous,int rev,FlowStore.Ticket opening){
            string path;
            using(var pick=new SaveFileDialog{Title="为原应用选择一个新文件名，扩展名需与原格式相符",RestoreDirectory=true,AddExtension=false,OverwritePrompt=false,CheckPathExists=true,Filter="本机文档|*.txt;*.csv;*.json;*.pdf;*.docx;*.xlsx;*.pptx"}){
                if(pick.ShowDialog(this)!=DialogResult.OK||!Current(rev)){if(Current(rev))State("ready",opening==null?"已取消，未派发。":"未选择路径，可在原弹窗继续另存。");return;}
                path=FlowStore.LocalOutput(pick.FileName,true);
            }
            var info=(opening==null?"":"原任务 "+opening.Origin+" · 第 "+opening.Ordinal+" 步"+Environment.NewLine)+field.Window.App.RelationLabel()+Environment.NewLine+field.Caption+"："+previous+" → "+path+Environment.NewLine+save.Caption;
            if(!Confirm("确认文件与保存按钮","将填写完整路径并调用原窗口的保存按钮。只核对新文件（≤8 MiB），不证明外部业务提交。",info,"交给原应用保存")){if(Current(rev))State("ready",opening==null?"已取消，未派发。":"未提交路径，可在原弹窗继续另存。");return;}
            long untilSave=clock.ElapsedMilliseconds+15000;busy=true;State("running","等待原应用和两次文件读回…",0,1);
            string result=await Task.Run(()=>SaveExternal(field,parent,path,previous,save,()=>Current(rev)&&clock.ElapsedMilliseconds<untilSave,opening));
            if(!Current(rev))return;
            if(result==null)State("uncertain","已派发，文件未取得稳定读数。请核对原应用，不会自动重复保存。",0,1,"file-unknown");
            else State("complete","检测到新文件，两次独立打开的身份和内容一致。操作号 "+result+"，未核验业务提交。",1,1,"file-observed");
    }
    async void SaveAsReview(){
        if(hasDialog){ResumeSaveDialog();return;}
        if(!CanStart())return;
        RefreshTicket(true);if(held||hasTail)return;
        var field=target.SelectedItem as FlowField;Surface parent;
        if(field==null||(parent=ParentFor(field.Window.Slot))==null||field.Item.Op!="fill"){
            notice.Text="先由「接入弹窗 / 返回」进入系统另存为弹窗，选择「文件名」编辑框。";return;
        }
        if(remainder!=null||!String.IsNullOrWhiteSpace(editor.Text)){notice.Text="有未完成的清单。请处理或清空后再单独另存。";return;}
        InvalidatePlan("");int rev=revision;building=true;Buttons();
        try{
            var candidate=await Task.Run(()=>{
                if(!field.Window.App.IsSaveAs(parent)||!NameField(field))throw new InvalidOperationException("只支持同进程、可识别的系统另存为窗口及文件名编辑框。");
                var save=field.Window.Fresh().Where(SaveButton).ToArray();
                if(save.Length!=1)throw new InvalidOperationException("没有唯一的系统保存按钮，未操作。");
                return new{button=new FlowField{Window=field.Window,Item=save[0]},original=FlowField.Read(field.Resolve())};
            });
            if(!Current(rev))return;
            await PickAndSave(field,parent,candidate.button,candidate.original,rev,null);
        }catch(Exception e){if(Current(rev))State(busy?"uncertain":"stopped",Reason(e)+(busy?" 请先核对上次，文件名框也可能已改变。":""));}
        finally{
            bool writing=busy;building=busy=false;
            if(!ended){
                RefreshTicket();
                if(writing&&!Current(rev))State(held?"uncertain":"stopped",held?"调用已返回，另存结果待核对。不会再次保存。":"调用已返回。请点「核对上次」查看实际记录。未继续执行。");
            }
        }
    }
}

static partial class FlowStore {
    internal static bool IsWaitingDialog(Ticket t){
        return t!=null&&t.Operation=="press"&&t.State=="dispatched"&&t.DialogOwner!=null&&t.DialogKey!=null&&t.Rest==null;
    }
    internal static bool HandingOff(FlowPlan p,Ticket t){
        return IsWaitingDialog(t)&&p.OpenRef!=null&&p.OpenRef==Ref(t);
    }
}

sealed partial class FlowDesk {
    bool hasDialog;
    sealed class SaveLanding {
        internal FlowField Name,Save;internal string Old,Signature;
    }
    static string SaveSignature(FlowStore.Ticket t,Surface parent,FlowField name,FlowField save,string before){
        return t.Mark(String.Join("|",t.Mark(parent.Tie()),t.Mark(name.Window.Identity(name.Item)),t.Mark(save.Window.Identity(save.Item)),t.Mark(before)));
    }
    static Surface ParentOfSave(FlowStore.Ticket t){
        Surface selected=null;
        foreach(var w in Surface.List()){
            string mark;try{mark=t.Mark(w.Tie());}catch(InvalidOperationException){continue;}catch(ArgumentException){continue;}catch(System.ComponentModel.Win32Exception){continue;}
            if(t.DialogOwner!=mark)continue;
            if(selected!=null)throw new InvalidOperationException("无法唯一确定另存父窗。");
            selected=w;
        }
        if(selected==null)throw new InvalidOperationException("找不到原父窗口。请核对原应用，不能重复打开另存为。");
        selected.Pin();return selected;
    }
    static SaveLanding SnapshotSave(FlowStore.Ticket t,Surface parent){
        if(t.Mark(parent.Tie())!=t.DialogOwner)throw new InvalidOperationException("另存父窗口已变化。");
        var windows=Surface.List().Where(w=>w.IsOwnedBy(parent)).ToArray();
        if(windows.Length==0)return null;
        if(windows.Length!=1)throw new InvalidOperationException("检测到多个另存对话框，未选择。");
        if(!windows[0].IsSaveAs(parent))return null;
        var win=new Surface.FlowWindow(windows[0],t.Window);
        var buttons=win.Targets.Where(SaveButton).ToArray();
        var names=win.Targets.Where(x=>x.Op=="fill"&&x.Node.Current.AutomationId=="1001").ToArray();
        if(names.Length!=1||buttons.Length!=1)return null;
        var name=new FlowField{Window=win,Item=names[0]};var save=new FlowField{Window=win,Item=buttons[0]};
        if(!NameField(name)||!SaveButton(save.Resolve())||!win.App.IsSaveAs(parent))return null;
        string prior=FlowField.Read(name.Resolve());
        return new SaveLanding{Name=name,Save=save,Old=prior,Signature=SaveSignature(t,parent,name,save,prior)};
    }
    // Some UIA providers block Invoke until their modal has closed. Commit pending
    // before invoking, then let the observer own all subsequent ticket updates.
    static async Task<string> OpenAndObserve(FlowPlan p,Func<bool> permit){
        var begun=new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously);
        var call=Task.Run(()=>{
            using(var claim=FlowStore.Lock()){
                return p.Execute(permit,false,false,()=>{
                    claim.Dispose();
                    begun.TrySetResult("正在核对另存弹窗");
                });
            }
        });
        var first=await Task.WhenAny(call,begun.Task);
        if(first==call)return await call;
        ObserveLateFailure(call);
        return await begun.Task;
    }
    async Task<SaveLanding> WaitSave(FlowStore.Ticket t,Surface parent,int rev){
        var age=Stopwatch.StartNew();SaveLanding previous=null;
        while(age.ElapsedMilliseconds<3200&&Current(rev)){
            var read=Task.Run(()=>SnapshotSave(t,parent));
            var deadline=Task.Delay((int)Math.Max(1,3200-age.ElapsedMilliseconds));
            if(await Task.WhenAny(read,deadline)!=read){ObserveLateFailure(read);break;}
            var current=await read;
            if(!Current(rev)||age.ElapsedMilliseconds>=3200)break;
            if(current!=null&&t.DialogKey!=null&&t.DialogKey!=current.Signature)throw new InvalidOperationException("不是原来的另存对话框，或文件名已改变。");
            if(current!=null&&previous!=null&&previous.Signature==current.Signature)return current;
            previous=current;await Task.Delay(140);
        }
        throw new InvalidOperationException("未读到唯一且稳定的另存对话框。请先核对上次操作，未重复打开。");
    }
    async Task FollowSaveDialog(FlowStore.Ticket t,Surface parent,int rev,int at,int count){
        State("reading","已调用打开另存为，正在双读原弹窗及文件名框。",at,count,"dialog-check");
        var landing=await WaitSave(t,parent,rev);if(!Current(rev))return;
        using(FlowStore.Lock()){
            if(!Current(rev))return;
            if(!t.Unresolved||t.DialogKey!=null)throw new InvalidOperationException("打开操作已变化，请核对原应用。");
            t.DialogKey=landing.Signature;FlowStore.Finish(t,"dispatched");
        }
        State("partial","已核对原另存对话框，尚未填写文件名。请点「继续另存」选择新路径，或点「核对上次」结束。",at,count,"dialog-ready");
        if(at<list.Items.Count)list.Items[at].SubItems[3].Text="等候选路径";
        viewport.ScrollControlIntoView(saveExternal);
    }
    async void ResumeSaveDialog(){
        if(!CanStart(false))return;
        if(HasWords||remainder!=null||!String.IsNullOrWhiteSpace(editor.Text)){notice.Text="请先处理当前清单，再继续另存。";return;}
        InvalidatePlan("");int rev=revision;building=true;Buttons();
        try{
            FlowStore.Ticket t;using(FlowStore.Lock())t=FlowStore.Previous();
            if(!FlowStore.IsWaitingDialog(t))throw new InvalidOperationException("上次另存已改变，请核对最近操作。");
            State("reading","正在核对原任务中的另存弹窗，尚未填写路径。");
            var parent=await Task.Run(()=>ParentOfSave(t));if(!Current(rev))return;
            var landing=await WaitSave(t,parent,rev);if(!Current(rev))return;
            await PickAndSave(landing.Name,parent,landing.Save,landing.Old,rev,t);
        }catch(Exception e){if(Current(rev))State("uncertain",Reason(e)+" 未自动重试。请核对原应用。");}
        finally{
            bool writing=busy;building=busy=false;
            if(!ended){RefreshTicket();if(writing&&!Current(rev))State(held?"uncertain":"stopped","已请求停止。请按原号核对另存结果。");}
        }
    }
}
