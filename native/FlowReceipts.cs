using System;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Drawing;

static partial class FlowStore {
    // Archive the previous file ticket before replacing Last. If interrupted,
    // the same run can occur in both records; Last always takes precedence.
    static string FileArchive {get{return Path.Combine(Folder,"files.bin");}}
    internal static Ticket[] FileTickets(){
        var last=Previous();
        var archive=File.Exists(FileArchive)?Load<Ticket[]>(FileArchive):new Ticket[0];
        if(archive==null||archive.Length>20||archive.Any(t=>t==null||t.Operation!="save-as"||t.Rest!=null||t.Unresolved))throw new InvalidDataException();
        if(last==null||last.Operation!="save-as")return archive;
        return new[]{last}.Concat(archive.Where(t=>t.Run!=last.Run)).Take(20).ToArray();
    }
    static void ArchiveFile(Ticket prev){
        if(prev==null||prev.Operation!="save-as"||prev.Unresolved)return;
        var records=FileTickets();
        foreach(var item in records){item.Trail=null;item.Earlier=false;}
        Put(FileArchive,records,true);
    }
    internal static string FileEvidence(Ticket ticket,Func<bool> live){
        string info="操作 "+ticket.Run+" / "+ticket.Position+" · "+ticket.When+Environment.NewLine+ticket.Output+Environment.NewLine;
        if(ticket.OpenedBy!=null)info="原任务 "+ticket.Origin+" · 第 "+ticket.Ordinal+" 步"+Environment.NewLine+"打开弹窗 "+ticket.OpenedBy+Environment.NewLine+info;
        string phase=ticket.SavePhase=="path"?"文件名写入可能已发生，尚未调用保存按钮。":
            ticket.SavePhase=="save"?"保存调用可能已开始。":ticket.SavePhase=="sent"?"保存调用已返回，没有首次文件证据。":
            ticket.SavePhase=="read"?"已取得首次文件双读。":"未确认写入阶段。";
        string result=info+phase+" 记录："+ticket.State+"。业务提交：未知（business-unknown）。"+Environment.NewLine;
        if(ticket.State=="unsent")return info+"派发前停止，未尝试写入。";
        if(ticket.SavePhase=="path"||ticket.SavePhase==null)return result+"请核对原应用的文件名框。";
        try{
            string proof=ReadFileTwice(ticket.Output,live);
            if(proof==null)return result+"目前无法取得稳定文件，请人工检查原应用和路径。";
            if(ticket.OutputProof==null)return result+"现在有稳定文件，但无首次证据，不能归入本次操作。";
            if(ticket.Mark(proof)!=ticket.OutputProof)return result+"文件身份或内容已变化，未通过复核。";
            return result+"本次复核通过（verified）：文件身份和内容与首次双读一致。";
        }catch(Exception){return result+"路径不可用，不能确认结果。请核对原应用。";}
    }
}

sealed partial class FlowDesk {
    async void ReviewFile(){
        if(!CanStart(false))return;InvalidatePlan("");int rev=revision;
        building=true;Buttons();
        try{
            FlowStore.Ticket[] records;using(FlowStore.Lock())records=FlowStore.FileTickets();
            if(records.Length==0){notice.Text="还没有另存记录。";return;}
            using(var picker=new Form{Text="本机文件回执 · 最近 20 次",Font=Font,ClientSize=new Size(690,346),StartPosition=FormStartPosition.CenterParent,MinimizeBox=false,MaximizeBox=false}){
                var note=new Label{Text="选择原操作号，仅重新打开文件核对。不会再次保存，也不会确认业务提交。"};note.SetBounds(16,12,656,42);
                var rows=new ListBox{HorizontalScrollbar=true,IntegralHeight=false,AccessibleName="另存记录"};rows.SetBounds(16,56,658,222);
                foreach(var t in records)rows.Items.Add(t.When+" · "+t.State+" · "+Path.GetFileName(t.Output)+" · "+t.Run+(t.OpenedBy==null?"":" · 续自 "+t.Origin+" 步 "+t.Ordinal));
                var back=new Button{Text="返回",DialogResult=DialogResult.Cancel};back.SetBounds(405,292,106,36);
                var open=new Button{Text="重新核对文件",DialogResult=DialogResult.OK,Enabled=false};open.SetBounds(524,292,150,36);
                rows.SelectedIndexChanged+=(s,e)=>open.Enabled=rows.SelectedIndex>=0;
                picker.Controls.AddRange(new Control[]{note,rows,back,open});picker.CancelButton=back;detail=picker;
                try{if(picker.ShowDialog(this)!=DialogResult.OK||!Current(rev))return;}finally{detail=null;}
                var ticket=records[rows.SelectedIndex];
                string result=await Task.Run(()=>FlowStore.FileEvidence(ticket,()=>Current(rev)));
                if(!Current(rev))return;
                MessageBox.Show(this,result+(ticket.Unresolved?Environment.NewLine+"请在「待核对上次」中完成人工核对。":""),"另存文件 · 只读核对");
            }
        }catch(Exception e){if(Current(rev))notice.Text=Reason(e);}
        finally{building=false;if(!ended)RefreshTicket();}
    }
}
