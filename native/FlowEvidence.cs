using System;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

// Local evidence only. Neither the path nor the fingerprints cross the panel boundary.
sealed class LocalFileComparison {
    readonly string path,before;
    string fragment;
    readonly bool wasPresent;
    internal string TextCheck {get;private set;}
    internal static bool CanCheckText(string path){
        string ext=Path.GetExtension(path).ToLowerInvariant();
        return ext==".txt"||ext==".csv"||ext==".json"||ext==".docx"||ext==".xlsx"||ext==".pptx";
    }
    internal LocalFileComparison(string selected,string expected,Func<bool> live){
        path=FlowStore.LocalOutput(selected,false);before=FlowStore.ReadFileTwice(path,live);
        if(before==null||!live())throw new InvalidOperationException("原文件不稳定或无法读取，未取得比较基线。");
        fragment=expected;TextCheck=String.IsNullOrEmpty(fragment)?"not-requested":"unknown";
        if(TextCheck=="unknown"){
            if(!CanCheckText(path)||fragment.Length>160||String.IsNullOrWhiteSpace(fragment))
                throw new InvalidOperationException("请核对文件格式和本机查找文字。");
            wasPresent=ContainsAt(before,live);
            if(!live())throw new OperationCanceledException();
        }
    }
    bool ContainsAt(string proof,Func<bool> live){
        using(var stream=SheetReview.Open(FlowStore.LocalOutput(path,false))){
            if(SheetReview.ID(stream)+":"+SheetReview.Hash(stream)!=proof)throw new InvalidOperationException("文字核对时文件已变化。");
            stream.Position=0;string ext=Path.GetExtension(path).ToLowerInvariant();
            if(ext==".docx"||ext==".xlsx"||ext==".pptx"){
                try{return OfficeTextEvidence.Contains(stream,ext,fragment,live);}
                catch(OperationCanceledException){throw;}
                catch(Exception){throw new InvalidDataException("无法核对该文档结构，请检查文件或留空只比较文件变化。");}
            }
            try{
                using(var reader=new StreamReader(stream,new System.Text.UTF8Encoding(false,true),false)){
                    var text=reader.ReadToEnd();
                    if(text.IndexOf((char)0)>=0)throw new InvalidDataException("此文件不是可核对的 UTF-8 文本。");
                    return text.IndexOf(fragment,StringComparison.Ordinal)>=0;
                }
            }catch(System.Text.DecoderFallbackException){throw new InvalidDataException("文字核对仅支持 UTF-8 文本。");}
        }
    }
    string Finish(string identity,string proof,Func<bool> live){
        if(!live())return "unknown";
        if(!String.IsNullOrEmpty(fragment)&&identity!="replaced"){
            try{
                bool present=ContainsAt(proof,live);
                if(!live())return "unknown";
                TextCheck=present?(wasPresent?"already-present":"appeared"):"missing";
            }catch(Exception){return "unknown";}
        }
        return identity;
    }
    string Stamp(){
        using(var stream=SheetReview.Open(FlowStore.LocalOutput(path,false)))return SheetReview.ID(stream)+":"+SheetReview.Hash(stream);
    }
    internal void Check(Func<bool> live){
        if(!live()||Stamp()!=before||!live())throw new InvalidOperationException("文件或授权在派发前变化，本步停止。");
    }
    internal string Observe(Func<bool> live){
        try{return Compare(live);}finally{fragment=null;}
    }
    string Compare(Func<bool> live){
        var timer=System.Diagnostics.Stopwatch.StartNew();string last=null;int consistent=0;
        while(live()&&timer.ElapsedMilliseconds<3600){
            Thread.Sleep(150);if(!live())return "unknown";
            string now;try{now=Stamp();}catch(Exception){last=null;consistent=0;continue;}
            consistent=now==last?consistent+1:1;last=now;
            if(consistent<2||!live()||timer.ElapsedMilliseconds>=3600)continue;
            if(now!=before){
                string[] old=before.Split(':'),current=now.Split(':');
                if(old[0]!=current[0])return "replaced";
                if(old[1]!=current[1])return Finish("changed",now,live);
            }
        }
        return live()&&consistent>=2&&last==before?Finish("unchanged",last,live):"unknown";
    }
}

sealed partial class FlowPlan {
    internal bool NeedsFileComparison;
    internal LocalFileComparison FileComparison;
}

sealed partial class FlowDesk {
    bool ConfirmEvidence(string path,out string expected){
        expected=null;bool canCheck=LocalFileComparison.CanCheckText(path);
        string ext=Path.GetExtension(path).ToLowerInvariant();
        string scope=ext==".docx"?"Word 正文段落":ext==".xlsx"?"Excel 文本单元格":ext==".pptx"?"幻灯片文本段落":"UTF-8 原文";
        using(var dialog=new SceneDialog{Text="本机文件核对",Font=Font,StartPosition=FormStartPosition.CenterParent,
            ClientSize=new System.Drawing.Size(610,356),FormBorderStyle=FormBorderStyle.FixedDialog,MinimizeBox=false,MaximizeBox=false}){
            var title=new Label{Text="允许在这次操作前后读取以下文件，比较身份和内容变化？"};title.SetBounds(16,14,576,30);
            var filename=new TextBox{Text=path,AccessibleName="已选原文件",Multiline=true,ReadOnly=true,ScrollBars=ScrollBars.Vertical};filename.SetBounds(16,48,576,62);
            var prompt=new Label{Text=canCheck?scope+" · 期望新出现的文字（可选，区分大小写，最多 160 字）":"此格式只比较文件变化，不核对原文。"};prompt.SetBounds(16,124,576,32);
            var marker=new TextBox{MaxLength=160,AccessibleName="保存后应出现的原文（可选）",Visible=canCheck};marker.SetBounds(16,159,576,30);
            var note=new Label{Text="仅报告文件及文字变化，不发送路径、摘要或原文。Office 只查存储的段落或文本格，可能含隐藏内容；不查公式、图像或排版。命中不代表保存正确。"};
            note.SetBounds(16,204,576,78);
            var cancel=new Button{Text="返回",DialogResult=DialogResult.Cancel};cancel.SetBounds(298,301,105,39);
            var allow=new Button{Text="允许本次核对",BackColor=green,ForeColor=System.Drawing.Color.White,FlatStyle=FlatStyle.Flat,DialogResult=DialogResult.OK};allow.SetBounds(411,301,182,39);
            dialog.Controls.AddRange(new Control[]{title,filename,prompt,marker,note,cancel,allow});dialog.CancelButton=cancel;dialog.ActiveControl=cancel;detail=dialog;
            try{
                if(dialog.ShowDialog(this)!=DialogResult.OK)return false;
                if(canCheck&&marker.TextLength>0)expected=marker.Text;
                return true;
            }finally{marker.Clear();FinishDialog(dialog);}
        }
    }
    async Task<LocalFileComparison> SelectEvidenceFile(int rev,SharedScene scope,Func<bool> same){
        if(!Current(rev)||!ValidScene(scope)||!same()||detail!=null||busy)return null;
        building=true;Buttons();
        try{
            string selected;
            using(var file=new OpenFileDialog{Title="选择原文件 · 取消将结束共享，不执行本步",CheckFileExists=true,Multiselect=false,
                RestoreDirectory=true,DereferenceLinks=false,Filter="本机文档（8 MiB 内）|*.txt;*.csv;*.json;*.pdf;*.docx;*.xlsx;*.pptx"}){
                if(file.ShowDialog(this)!=DialogResult.OK){EndScene("已取消文件选择，未执行本步。请重新共享原窗口并核对任务。");return null;}
                selected=file.FileName;
            }
            if(!ValidScene(scope)||!Current(rev)||!same())return null;
            string expected;if(!ConfirmEvidence(selected,out expected))return null;
            Func<bool> live=()=>Current(rev)&&ValidScene(scope)&&same();
            if(!live())return null;
            var proof=await Task.Run(()=>new LocalFileComparison(selected,expected,live));return live()?proof:null;
        }catch(Exception e){if(Current(rev))notice.Text=Reason(e);return null;}
        finally{building=false;if(!ended)Buttons();}
    }
    async Task<string> ReadFileOutcome(LocalFileComparison check,string request,SharedScene scope,Func<bool> live){
        if(check==null)return "";
        string verdict=await Task.Run(()=>check.Observe(live));
        if(!live()||!ValidScene(scope))return " 文件核对中断，结果未知。";
        string textCheck=check.TextCheck;
        emit(new{kind="flow-scene-file",lease=scope.Id,id=request,verdict,textCheck});
        string detailText=textCheck=="appeared"?" 目标原文已新出现。":textCheck=="already-present"?" 原文在操作前已经存在。":
            textCheck=="missing"?" 未找到目标原文。":textCheck=="unknown"?" 原文无法核对。":"";
        return (verdict=="changed"?" 原文件内容有变化。":verdict=="unchanged"?" 核对期内未见原文件内容变化。":
            verdict=="replaced"?" 原路径文件身份改变，请人工检查新文件。":" 文件不稳定或不可读，结果未知。")+detailText;
    }
}
