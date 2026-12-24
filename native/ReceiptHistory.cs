using System;
using System.IO;
using System.Text;
using System.Linq;
using System.Threading;
using System.Security.Cryptography;
using System.Windows.Forms;

sealed partial class Delivery {
    static readonly byte[] Purpose=Encoding.ASCII.GetBytes("Pulse/receipt/history/1");
    internal void Manage(string operation,string path,string backup,CancellationToken stop){
        stop.ThrowIfCancellationRequested();
        using(var source=SheetReview.Open(SheetReview.Local(path,".docx"))){
            var id=CheckBody(source,null);string pin=Pin(source);
            string intent=PathFor(id,".intent"),verified=PathFor(id,".ok"),archive=PathFor(id,".history");
            string expected="Pulse1:"+id+":"+pin;
            if(operation=="restore"){
                using(var f=SheetReview.Open(SheetReview.Local(backup,".pulse-receipt"))){
                    SheetReview.Need(f.Length<=8192,"回执文件过大。");
                    byte[] bytes=new BinaryReader(f).ReadBytes((int)f.Length);
                    byte[] data=ProtectedData.Unprotect(bytes,Purpose,DataProtectionScope.CurrentUser);
                    SheetReview.Need(Encoding.ASCII.GetString(data)==expected,"所选原件与回执不符。");
                }
                SheetReview.Need(!File.Exists(intent)&&!File.Exists(verified)&&!File.Exists(archive),"已有本机记录，不覆盖。");
                stop.ThrowIfCancellationRequested();Directory.CreateDirectory(store);Log(id,".history",pin);
                return;
            }
            bool historical=File.Exists(archive)&&File.ReadAllText(archive)==pin;
            bool saved=File.Exists(intent)&&File.Exists(verified)&&File.ReadAllText(intent)==pin&&File.ReadAllText(verified)==pin;
            SheetReview.Need(saved||historical,"请选择有完成回执或历史记录的原件。未确认的意图不能删除或导出。");
            if(operation=="export"){
                var data=ProtectedData.Protect(Encoding.ASCII.GetBytes(expected),Purpose,DataProtectionScope.CurrentUser);
                stop.ThrowIfCancellationRequested();
                using(var f=new FileStream(SheetReview.Local(backup,".pulse-receipt"),FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                    f.Write(data,0,data.Length);f.Flush(true);
                }
                return;
            }
            SheetReview.Need(operation=="forget","未知操作。");stop.ThrowIfCancellationRequested();
            // Drop completed proof first. A partial deletion may only demote a result.
            if(historical)File.Delete(archive);
            if(saved){File.Delete(verified);File.Delete(intent);}
        }
    }
}

sealed partial class DeliveryForm {
    readonly Button manage=ButtonOf("回执管理 ▾");
    void InstallMenu(){
        var menu=new ContextMenuStrip();
        menu.Items.Add("导出加密回执…",null,(s,e)=>Manage("export"));
        menu.Items.Add("恢复为只读历史…",null,(s,e)=>Manage("restore"));
        menu.Items.Add("删除本机回执…",null,(s,e)=>Manage("forget"));
        manage.Click+=(s,e)=>menu.Show(manage,0,manage.Height);FormClosed+=(s,e)=>menu.Dispose();
    }
    void Manage(string op){
        try{
            using(var pick=new OpenFileDialog{Title="选择交接单原件",Filter="Word 交接单|*.docx",RestoreDirectory=true}){
                if(pick.ShowDialog(this)!=DialogResult.OK||stop.IsCancellationRequested)return;
                string backup=null;
                if(op=="forget"){
                    if(MessageBox.Show(this,"删除这份交接单的本机回执？文档会保留，之后只能用备份恢复为只读历史。","删除回执",MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)return;
                }else{
                    using(FileDialog prompt=op=="export"?(FileDialog)new SaveFileDialog{Title="新建本机账户专用回执备份",OverwritePrompt=false,DefaultExt="pulse-receipt"}:new OpenFileDialog{Title="选择该账户导出的回执"}){
                        prompt.Filter="加密回执|*.pulse-receipt";prompt.RestoreDirectory=true;
                        if(prompt.ShowDialog(this)!=DialogResult.OK)return;backup=prompt.FileName;
                    }
                }
                writer.Manage(op,pick.FileName,backup,stop.Token);
                note.Text=op=="forget"?"本机回执已删除，原文档仍保留。":op=="export"?"已导出当前 Windows 账户的加密回执，不含单元格明文。":"已恢复为历史记录，不恢复完成状态、选择或权限。";
                Send(op);
            }
        }catch(InvalidDataException e){note.Text=SheetReviewError(e);Send("check-failed");}
        catch{note.Text="处理失败。请检查原件、账户、文件占用及重名情况。";Send("check-failed");}
    }
    static string SheetReviewError(Exception e){return e.Message.Length<110?e.Message:"请检查原件与回执。";}
}
