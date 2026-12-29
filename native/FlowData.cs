using System;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Forms;

static partial class FlowStore {
    internal sealed class Inventory {
        internal string Stamp,Summary,BatchRef,BatchNote;internal bool ClearLast;internal int FileCount,BusinessCount;
    }
    static string FileVersion(string path){
        try{File.GetAttributes(path);}catch(FileNotFoundException){return "-";}catch(DirectoryNotFoundException){return "-";}
        var meta=new FileInfo(path);if(meta.Length>131072||(meta.Attributes&FileAttributes.ReparsePoint)!=0)throw new IOException();
        using(var hash=SHA256.Create())return Convert.ToBase64String(hash.ComputeHash(File.ReadAllBytes(path)));
    }
    internal static Inventory InventoryNow(){
        var t=Previous();var files=ListData<Ticket>(FileArchive);var linked=ArchivedReceipts();
        if(files.Length>20||files.Any(tkt=>tkt==null||tkt.Operation!="save-as"||tkt.Rest!=null||tkt.Unresolved))throw new InvalidDataException();
        var used=ListData<string>(UsedPath);CheckOperationIndex(used,t,linked);int count=used.Length;
        var stamp=String.Join("|",new[]{Last,FileArchive,ReceiptPath,UsedPath}.Select(FileVersion));
        string state=t==null?"无":(NeedsProof(t)?"业务未决":t.Unresolved?"待人工核对":t.State)+" · "+t.When;
        int remaining=TailCount(t);
        return new Inventory{Stamp=stamp,FileCount=files.Length,BusinessCount=linked.Count(x=>!NeedsProof(x)),ClearLast=t!=null&&!NeedsProof(t)&&!t.Unresolved&&remaining==0&&t.Batch==null,
            BatchRef=t!=null&&t.Batch!=null?Ref(t):null,
            BatchNote=t!=null&&t.Batch!=null?t.Batch.Caption+" · "+t.When+Environment.NewLine+"原任务 "+t.Origin+Environment.NewLine+
                "放弃当前和后续共 "+t.Batch.Left+" 条的未派发列和配对。不会删除操作记录、回执或防重信息。"+
                (t.Unresolved?"仍须人工核对上次操作。":"不会撤销原应用中的写入。 "):null,
            Summary="当前账户的本机技能："+Names().Length+" 份。备份只含所选技能及保留版本。"+Environment.NewLine+
                "最近操作："+state+"。普通清单未派发余项："+remaining+" 步。"+(t!=null&&t.Batch!=null?t.Batch.Caption+"，队列仍保留。":"")+Environment.NewLine+
                "历史归档：文件 "+files.Length+" 份，业务 "+linked.Length+" 份（待查 "+linked.Count(NeedsProof)+"）。未计入最近操作。"+Environment.NewLine+
                "已登记业务操作号摘要："+count+" / 2500。清历史不会清除防重记录。"};
    }
    internal static void ClearLocal(string stamp,string part){
        var current=InventoryNow();if(stamp!=current.Stamp)throw new InvalidOperationException("数据已变化，请重新查看。");
        if(part=="last"&&current.ClearLast){File.Delete(Last);return;}
        if(part=="files"&&current.FileCount>0){Put(FileArchive,new Ticket[0],true);return;}
        if(part=="receipts"&&current.BusinessCount>0){Put(ReceiptPath,ArchivedReceipts().Where(NeedsProof).ToArray(),true);return;}
        throw new InvalidOperationException("不可清除当前未决记录或带断点的最近操作。");
    }
    static readonly byte[] BackupContext=Encoding.UTF8.GetBytes("Pulse/flow-skill-backup/1");
    static string BackupPath(string path,bool writing){
        string full=SheetReview.Local(path,".pulse-skill");
        if(path!=full||!Directory.Exists(Path.GetDirectoryName(full))||writing&&(File.Exists(full)||Directory.Exists(full)))
            throw new InvalidOperationException("请使用本机固定磁盘上的独立技能备份文件，导出时请选择新名称。");
        return full;
    }
    internal static void Backup(string name,string stamp,string path){
        CheckStamp(name,stamp);if(stamp==null)throw new IOException();
        var versions=Versions(name);
        foreach(var version in versions)FlowDesk.ValidateBackup(version);
        var raw=Encoding.UTF8.GetBytes(new JavaScriptSerializer().Serialize(versions));
        byte[] data;try{data=ProtectedData.Protect(raw,BackupContext,DataProtectionScope.CurrentUser);}finally{Array.Clear(raw,0,raw.Length);}
        if(data.Length>131072)throw new InvalidOperationException("备份超过本机大小限制。");
        using(var stream=new FileStream(BackupPath(path,true),FileMode.CreateNew,FileAccess.Write,FileShare.None)){
            stream.Write(data,0,data.Length);stream.Flush(true);
        }
        if(!data.SequenceEqual(File.ReadAllBytes(BackupPath(path,false))))throw new IOException();
    }
    internal static Edition[] OpenBackup(string path){
        byte[] data;using(var stream=SheetReview.Open(BackupPath(path,false))){
            if(stream.Length>131072)throw new InvalidDataException();
            using(var br=new BinaryReader(stream))data=br.ReadBytes(checked((int)stream.Length));
        }
        var raw=ProtectedData.Unprotect(data,BackupContext,DataProtectionScope.CurrentUser);
        Edition[] versions;try{versions=new JavaScriptSerializer{MaxJsonLength=131072,RecursionLimit=12}.Deserialize<Edition[]>(Encoding.UTF8.GetString(raw));}finally{Array.Clear(raw,0,raw.Length);}
        ValidateVersions(versions);return versions;
    }
    static void ValidateVersions(Edition[] versions){
        if(versions==null||versions.Length<1||versions.Length>5)throw new InvalidDataException();
        for(int i=0;i<versions.Length;i++){
            var v=versions[i];
            if(v==null||v.Revision<1||v.Revision!=versions[0].Revision-i||v.Steps==null||v.Steps.Length<1||v.Deferred==null||v.Steps.Length+v.Deferred.Length>FlowLimits.Steps||
                String.IsNullOrWhiteSpace(v.Saved)||v.Saved.Length>64||v.Saved.Any(Char.IsControl))throw new InvalidDataException();
            FlowDesk.ValidateBackup(v);
        }
    }
    internal static void RestoreBackup(string name,Edition[] versions){
        ValidateVersions(versions);
        var path=Recipe(name);if(File.Exists(path))throw new InvalidOperationException("技能名已存在。请使用新名称。");
        var first=versions[0];var steps=first.Steps.Select(s=>s.Flat()).ToArray();
        steps[0].Revision=first.Revision;steps[0].Saved=first.Saved;steps[0].Deferred=first.Deferred;steps[0].History=versions.Skip(1).ToArray();
        steps[0].Lesson=first.Lesson;
        Put(path,steps,false);
    }
}

sealed partial class FlowDesk {
    internal static void ValidateBackup(FlowStore.Edition v){
        if(v.Lesson!=null){
            if(v.Steps.Any(s=>s==null))throw new InvalidDataException();
            v.Lesson.Validate(v.Steps);
        }
        if(v.Deferred.Any(s=>String.IsNullOrWhiteSpace(s)||s.Length>360||s.Any(c=>Char.IsControl(c)||c==0x2028||c==0x2029)))throw new InvalidDataException();
        string[] rest;Segments(Enumerable.Repeat("本页",v.Steps.Length).Concat(v.Deferred).ToArray(),out rest);
        if(!rest.SequenceEqual(v.Deferred))throw new InvalidDataException();
        for(int i=0;i<v.Steps.Length;i++){
            var s=v.Steps[i];if(s==null||s.History!=null||s.Lesson!=null||s.Deferred!=null||s.Destination==null)throw new InvalidDataException();
            foreach(var key in new[]{s.Source,s.Destination}.Where(k=>k!=null)){
                var pieces=key.Split(new[]{" / "},3,StringSplitOptions.None);
                if(key.Length>128||key.Any(Char.IsControl)||pieces.Length!=3||String.IsNullOrWhiteSpace(pieces[2]))throw new InvalidDataException();
                FlowStore.Operation(key);
            }
            string op=FlowStore.Operation(s.Destination),val=s.Literal??"";
            string kind=FlowStore.LinkKind(s.Destination);
            if(kind=="web-next")throw new InvalidDataException();
            if(kind!=null&&(s.Source!=null||val!=""||kind=="web"&&i>0&&FlowStore.LinkKind(v.Steps[i-1].Destination)!="web")||FlowStore.LinkKind(s.Source)!=null)throw new InvalidDataException();
            if(s.Source!=null&&(op!="fill"||FlowStore.Operation(s.Source)!="fill"||s.Source==s.Destination||val!=""))throw new InvalidDataException();
            if(val.Length>160||val.Trim()!=val||val.Any(c=>Char.IsControl(c)||c==0x2028||c==0x2029))throw new InvalidDataException();
            if(op=="branch")throw new InvalidDataException("展开操作需要重读现场，不可写入技能。");
            if(op=="fill"&&kind==null&&s.Source==null&&val.Length==0||op=="scroll"&&val!="up"&&val!="down"||op=="press"&&val!=""||
               op=="toggle"&&val!="on"&&val!="off"||ControlState.Choice(op)&&val!="select"||
               op=="range"&&!System.Text.RegularExpressions.Regex.IsMatch(val,@"^set -?[0-9]{1,9}(?:[.][0-9]{1,6})?$"))throw new InvalidDataException();
            if(i<v.Steps.Length-1&&(op=="tab"||op=="scroll"||op=="press")||i==v.Steps.Length-1&&rest.Length>0&&op!="tab"&&op!="scroll")throw new InvalidDataException();
        }
    }
    void ManageData(){
        if(!CanStart(false))return;InvalidatePlan("");int rev=revision;
        try{
            FlowStore.Inventory view;string[] skills;
            using(FlowStore.Lock()){
                skills=FlowStore.Names();
                try{view=FlowStore.InventoryNow();}
                catch{view=new FlowStore.Inventory{Summary="操作记录不可读，已禁用清理。请点下方「批量备份、选择恢复与切版核对」检查技能和记录。"};}
            }
            using(var dialog=new SceneDialog{Text="本机数据 · 此 Windows 账户",Font=Font,ClientSize=new Size(704,446),StartPosition=FormStartPosition.CenterParent,MinimizeBox=false,MaximizeBox=false,FormBorderStyle=FormBorderStyle.FixedDialog}){
                var info=new Label{UseMnemonic=false,Text=view.Summary};info.SetBounds(18,15,668,124);
                var name=new ComboBox{DropDownStyle=ComboBoxStyle.DropDown,MaxLength=36,AccessibleName="选择要备份的技能，或输入恢复后的新名称"};name.Items.AddRange(skills);name.SetBounds(18,176,309,34);
                var label=new Label{Text="单份备份：选择技能后导出，或输入一个新名称后恢复。仅限本机同一账户。"};label.SetBounds(18,142,664,29);
                var export=new Button{Text="备份所选技能",Enabled=false};export.SetBounds(341,174,155,36);
                var import=new Button{Text="恢复单份技能",Enabled=false};import.SetBounds(506,174,173,36);
                name.TextChanged+=(s,e)=>{export.Enabled=skills.Contains(name.Text.Trim(),StringComparer.OrdinalIgnoreCase);import.Enabled=!export.Enabled&&name.Text.Trim().Length>0;};
                var scope=new Label{Text="下面三项清理不删除未决操作或断点。批次余项须另行放弃。"};scope.SetBounds(18,262,666,42);
                var files=new Button{Text="清空文件归档",Enabled=view.FileCount>0};files.SetBounds(18,310,200,39);
                var receipts=new Button{Text="清除非待查业务归档",Enabled=view.BusinessCount>0};receipts.SetBounds(227,310,200,39);
                var last=new Button{Text="清除已结束的最近操作",Enabled=view.ClearLast};last.SetBounds(436,310,243,39);
                var bundle=new Button{Text="批量备份、选择恢复与切版核对",AccessibleName="批量备份、选择恢复与切版核对"};bundle.SetBounds(18,219,340,37);
                var abandon=new Button{Text="放弃本机批次余项…",Enabled=view.BatchRef!=null};abandon.SetBounds(370,219,309,37);
                var graph=new Button{Text="通用任务断点与经验…",Enabled=linked,AccessibleName="通用任务断点与经验：保存、接续、载入或清除"};graph.SetBounds(18,377,210,41);
        var back=new Button{Text="返回",DialogResult=DialogResult.Cancel};back.SetBounds(557,382,122,36);dialog.CancelButton=back;
                Button selected=null;foreach(var item in new[]{files,receipts,last,export,import,bundle,abandon,graph}){var choice=item;choice.Click+=(s,e)=>{selected=choice;dialog.DialogResult=DialogResult.OK;};}
                dialog.Controls.AddRange(new Control[]{info,label,name,export,import,bundle,abandon,scope,files,receipts,last,graph,back});detail=dialog;
                try{if(dialog.ShowDialog(this)!=DialogResult.OK||!Current(rev)||selected==null)return;}finally{FinishDialog(dialog);}
        if(selected==graph){GraphMenu(dataHub);return;}
                if(selected==bundle){ManageVault();return;}
                if(selected==abandon){
                    if(view.BatchRef==null||!Confirm("无法回到原会话？","只在确定不再接续该批次时使用。若要继续，请回到原会话和工作区。",view.BatchNote,"继续核对余项")||!Current(rev))return;
                    if(!Confirm("确认放弃本机批次余项","放弃后无法从断点恢复。其他面板也不能接续这份队列。",view.BatchNote,"放弃未派发余项")||!Current(rev))return;
                    using(FlowStore.Lock()){
                        var lastBatch=FlowStore.Previous();
                        if(lastBatch==null||lastBatch.Batch==null||FlowStore.Ref(lastBatch)!=view.BatchRef||FlowStore.InventoryNow().Stamp!=view.Stamp)
                            throw new InvalidOperationException("本机记录已变化，请重新核对。未放弃批次。");
                        FlowStore.ForgetDraft(view.BatchRef);
                    }
                    if(columnQueue!=null&&columnQueue.Context!=null||resumeRef==view.BatchRef){
                        ForgetBackup();ForgetRest();DropRows();Edit("");list.Items.Clear();
                    }
                    RefreshTicket();notice.Text=held?"已放弃余项。上次操作仍未决，请先核对。":"已放弃本机批次余项，保留操作记录和回执。";return;
                }
                string key=name.Text.Trim();
                if(selected==export){
                    string stamp=FlowStore.Stamp(key);
                    using(var pick=new SaveFileDialog{Title="另存加密技能 · 含固定文字及历史版",DefaultExt="pulse-skill",Filter="本机加密技能|*.pulse-skill",CheckPathExists=true,RestoreDirectory=true}){
                        if(pick.ShowDialog(this)!=DialogResult.OK||!Current(rev))return;
                        using(FlowStore.Lock())FlowStore.Backup(key,stamp,pick.FileName);
                        notice.Text="技能已加密备份并比对文件。仅可用原账户打开。";
                    }
                }else if(selected==import){
                    using(var pick=new OpenFileDialog{Title="选择本机技能备份",Filter="本机加密技能|*.pulse-skill",CheckFileExists=true,RestoreDirectory=true}){
                        if(pick.ShowDialog(this)!=DialogResult.OK||!Current(rev))return;
                        var editions=FlowStore.OpenBackup(pick.FileName);var top=editions[0];
                        var summary=String.Join(Environment.NewLine,top.Steps.Select(s=>s.Describe()).Concat(top.Deferred));
                    if(top.Lesson!=null)summary=top.Lesson.Summary()+Environment.NewLine+summary;
                        if(!Confirm("恢复为新技能 · "+key,"共 "+editions.Length+" 个版本。下列为最新版，不会恢复任何放行或业务记录。",summary,"恢复为新技能"))return;
                        using(FlowStore.Lock())FlowStore.RestoreBackup(key,editions);ReloadNames();recipes.Text=key;
                        notice.Text="已恢复为独立技能。需要使用时再手动载入、核对窗口并预演。";
                    }
                }else{
                    if(!Confirm(selected.Text,"清除后无法从面板恢复。技能、未决票据和防重摘要保留。",view.Summary,"确认清除"))return;
                    using(FlowStore.Lock())FlowStore.ClearLocal(view.Stamp,selected==files?"files":selected==receipts?"receipts":"last");
                    RefreshTicket();notice.Text="已清除所选本机记录，原应用未变更。";
                }
            }
        }catch(Exception ex){notice.Text=ex is CryptographicException||ex is InvalidDataException?"无法校验备份或本地记录。请确认原 Windows 账户和文件完整性。":Reason(ex);}
    }
}
