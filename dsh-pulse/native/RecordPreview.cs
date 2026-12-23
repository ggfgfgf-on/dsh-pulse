using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Text.RegularExpressions;
using System.Windows.Automation;

// Opt-in provider contract. Do not infer a key from arbitrary HelpText or a row index.
sealed partial class Surface {
    static readonly Regex RecordHeader = new Regex(@"\Adsh[.]records:v1:([1-9][0-9]{0,15}):([1-9][0-9]{0,5})\z");
    static readonly Regex RecordMarker = new Regex(@"\Adsh[.]record:([A-Za-z0-9_.-]{1,64})\z");

    internal sealed class Record {
        internal Target Control;
        internal string Key, Scope, Root, Version;
        internal long Captured;
        internal Surface Source;
        internal GridSnapshot Grid;
        // Local picker only. Never serialize this object, its label or the UIA node.
        public override string ToString(){
            return Grid==null?Key+" · "+Control.Op+" · "+Control.Label:Key+" → "+Control.Label;
        }
    }

    internal sealed class RecordPause : Exception {
        internal RecordPause(string reason) : base(reason) {}
    }

    static string Runtime(AutomationElement node){
        int[] value=node.GetRuntimeId();
        if(value==null || value.Length==0)throw new RecordPause("控件运行时身份缺失");
        return String.Join(".",value);
    }

    string Version(AutomationElement root,out int count){
        var c=root.Current;
        if(c.ProcessId!=pid || c.Name!=title)throw new RecordPause("窗口身份已变更");
        var m=RecordHeader.Match(c.HelpText??"");
        if(!m.Success)throw new RecordPause("应用未提供记录版本和总数");
        count=int.Parse(m.Groups[2].Value);
        if(count>48)throw new RecordPause("候选过多，无法证明记录唯一");
        return m.Value;
    }

    Record DescribeRecord(Target row,string rootId){
        var node=row.Node;
        Record result=null;
        for(int depth=0;node!=null && depth<=6;depth++){
            var c=node.Current;
            if(c.ProcessId!=pid)throw new RecordPause("控件所属进程已变化");
            string scope=Runtime(node);
            if(scope==rootId)return result;
            if(depth==0 && (c.IsOffscreen || !c.IsEnabled || c.IsPassword ||
                scope+"/"+c.AutomationId!=row.Key))throw new RecordPause("控件不可用或已替换");
            string text=c.HelpText??"";
            if(text.StartsWith("dsh.record",StringComparison.Ordinal)){
                var m=RecordMarker.Match(text);
                if(!m.Success)throw new RecordPause("业务编号缺失或格式无效");
                if(result!=null)throw new RecordPause("同一控件存在多个业务身份来源");
                result=new Record{Source=this,Control=row,Key=m.Groups[1].Value,Scope=scope,Root=rootId};
            }
            node=TreeWalker.ControlViewWalker.GetParent(node);
        }
        throw new RecordPause("无法证明控件属于所选窗口");
    }

    internal List<Record> ReadRecords(){
        long started=Stopwatch.GetTimestamp();
        Check();
        var root=AutomationElement.FromHandle(hwnd);
        int count;
        string version=Version(root,out count), rootId=Runtime(root);
        var targets=Read();
        // Read() stops at 48. Even a full page with exactly 48 results is inconclusive.
        if(targets.Count>=48)throw new RecordPause("候选列表可能被截断");
        var records=new List<Record>();
        foreach(var row in targets){
            if(row.Op!="press" && row.Op!="fill")continue;
            var item=DescribeRecord(row,rootId);
            if(item==null)continue; // unmarked chrome/non-record controls are never offered
            item.Version=version; item.Captured=started;
            records.Add(item);
        }
        var current=AutomationElement.FromHandle(hwnd);
        int latest;
        if(Runtime(current)!=rootId || Version(current,out latest)!=version)
            throw new RecordPause("读取期间窗口或记录版本发生变化");
        Check();
        if(records.Count==0)throw new RecordPause("未找到业务编号");
        if(records.Count!=count)throw new RecordPause("记录控件数量不符，可能缺失或截断");
        if(records.GroupBy(r=>r.Key).Any(g=>g.Select(r=>r.Scope).Distinct().Count()!=1))
            throw new RecordPause("多个记录具有相同业务编号");
        if(records.GroupBy(r=>r.Scope).Any(g=>g.Select(r=>r.Key).Distinct().Count()!=1) ||
            records.GroupBy(r=>r.Control.Key).Any(g=>g.Count()!=1))
            throw new RecordPause("控件身份不唯一或不一致");
        if(AgeMs(started)>750)throw new RecordPause("本次读取耗时过长");
        return records;
    }

    static double AgeMs(long at){return (Stopwatch.GetTimestamp()-at)*1000.0/Stopwatch.Frequency;}
    internal Record RecheckRecord(Record pinned){
        if(pinned==null || pinned.Source!=this)throw new RecordPause("窗口或选择已变化");
        if(AgeMs(pinned.Captured)>20000)throw new RecordPause("业务身份证据过期");
        if(pinned.Grid!=null)return RecheckGrid(pinned);
        var current=ReadRecords().SingleOrDefault(r=>r.Control.Key==pinned.Control.Key);
        if(current==null || current.Root!=pinned.Root || current.Control.Op!=pinned.Control.Op ||
           current.Control.Label!=pinned.Control.Label || current.Scope!=pinned.Scope)
            throw new RecordPause("记录控件或所属行已更换");
        if(current.Key!=pinned.Key)throw new RecordPause("同一控件已对应其他记录");
        if(current.Version!=pinned.Version || AgeMs(pinned.Captured)>20000)
            throw new RecordPause("记录版本变化或证据过期");
        return current;
    }
}

// This path can display a local candidate, never an actionable pending item.
sealed partial class Studio {
    Surface.Record recordRequest;

    void IdentityChanged(){
        // Neither voice listening nor permission to send a wider payload survives a mode change.
        mic.Checked=false;cloud.Checked=false;share.Checked=false;Stop();
        rows.Clear();items.Items.Clear();modelMs=-1;
        cloud.Text=identityPreview.Checked?"模型判断核对意图（不附图）":"模型规划（文字与控件名）";
        share.Enabled=false;
        if(win==null)return;
        tip.Text=identityPreview.Checked?"读控件，或输入：读表 编号列 核对列 已知总行数。只读。":"选控件后输入口令，Esc 停止。";
        Status(identityPreview.Checked?"本地只读。无标记表格示例：读表 Number Project 3。请使用已知的全表总行数。":"已退出只读核对，请重新读控件；如需模型或语音，请重新开启。","idle");
    }

    void PauseRecord(string reason){
        Cut(); items.Items.Clear();
        string next=reason=="应用未提供记录版本和总数"?"若为标准表格，请使用「读表」命令。":"请重新读取并选择记录。";
        Status("只读核对暂停："+reason+"。"+next,"identity-blocked");
    }

    // A selection is local and explicit. Never silently reselect the first row after a change.
    async void CheckRecord(bool list, string text, bool reply){
        if(win==null || !identityPreview.Checked)return;
        bool grid=!reply && text!=null && text.StartsWith("读表",StringComparison.Ordinal);
        list=list || grid;
        var pinned=reply?recordRequest:items.SelectedItem as Surface.Record;
        if(!list && pinned==null){PauseRecord("尚未选择记录");return;}
        if(applying || reading || verifying){PauseRecord("上一次读取或操作尚未结束");return;}
        Cut();
        var source=win; int stamp=id; reading=true;
        Status("正在核对记录身份…","reading");
        try {
            if(list){
                items.Items.Clear();
                var found=await System.Threading.Tasks.Task.Run(()=>grid
                    ?source.ReadGrid(new Surface.GridQuery(text)):source.ReadRecords());
                if(closing || id!=stamp || win!=source)return;
                foreach(var record in found)items.Items.Add(record);
                Status("已读取 "+found.Count+(grid?" 行。请选择编号，输入「核对所选记录」。":" 个记录控件。请手动选择，再输入核对目标。"),"identity-ready");
                return;
            }
            var current=await System.Threading.Tasks.Task.Run(()=>source.RecheckRecord(pinned));
            if(closing || id!=stamp || win!=source || !identityPreview.Checked)return;
            if(items.SelectedItem!=pinned){PauseRecord("所选记录已变化");return;}
            if(!reply && cloud.Checked && online){
                // Cut already consumed the preceding epoch in the streaming planner.
                id++;recordRequest=pinned;waiting=true;deadline=time.ElapsedMilliseconds+20000;
                Send(new{kind="ask",id=id,mode="record-preview",identityPolicy="preview-only-unique",
                    text=text,identityEvidence=new{state="unique",reference="R"+id,operation=current.Control.Op}});
                Status("模型正在判断核对意图。返回后本机将重新读取记录。","planning");
                return;
            }
            request.Text="只读候选 · "+TrimText(current.ToString(),140);
            deadline=time.ElapsedMilliseconds+5000;
            Status(current.Grid==null?"编号唯一，控件与所选记录仍一致。仅为本次读数，未执行操作。":
                "按所给总行数，编号和对应值与所选项一致。只读结果，未验证后台数据。","identity-preview");
        }catch(Exception e){
            if(!closing && stamp==id)PauseRecord(e is Surface.RecordPause?e.Message:"无法完成窗口读取");
        }finally{reading=false;}
    }

    void RecordReply(string kind,Dictionary<string,object> data){
        object reference;
        if(kind=="identity-review" && data.TryGetValue("reference",out reference) &&
           (reference as string)=="R"+id && recordRequest!=null && recordRequest==items.SelectedItem){
            CheckRecord(false,null,true);return;
        }
        PauseRecord(kind=="identity-pause"?"模型无法确认所选目标":"响应无效或已过期");
    }
}
