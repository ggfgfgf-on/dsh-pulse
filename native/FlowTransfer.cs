using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;

static partial class FlowStore {
    static void CheckOperationIndex(string[] seen,Ticket last,Ticket[] receipts){
        if(seen.Length>2500||seen.Distinct().Count()!=seen.Length||seen.Any(x=>x==null||x.Length!=44||Convert.FromBase64String(x).Length!=32))
            throw new InvalidDataException();
        var records=last!=null&&last.Business!=null?receipts.Concat(new[]{last}):receipts.AsEnumerable();
        if(records.Any(t=>t.State!="unsent"&&(t.Business.Dispatch=="reserved"||t.Business.Dispatch=="returned")&&!seen.Contains(OperationKey(t.Business))))
            throw new InvalidDataException("已有业务记录缺少防重摘要。");
    }
    internal sealed class TransferScan {
        internal SkillInfo[] Skills;
        internal string[] Issues;
        internal string Notes;
        internal string Coverage(SkillSet bundle){
            if(bundle==null)return "尚未核对备份。";
            var source=bundle.Items.ToDictionary(x=>x.Name,StringComparer.OrdinalIgnoreCase);
            int covered=0,changed=0,missing=0,broken=0;
            foreach(var s in Skills.Where(x=>x.Valid)){
                SkillInfo item;
                if(!source.TryGetValue(s.Name,out item))missing++;
                else if(!item.Valid)broken++;
                else if(item.Content!=s.Content)changed++;
                else covered++;
            }
            return "本机可读技能：同名全版本相符 "+covered+"，内容不同 "+changed+"，包内缺失 "+missing+"，对应条目损坏 "+broken+"。";
        }
        internal string Compare(SkillInfo item){
            var current=Skills.FirstOrDefault(s=>String.Equals(s.Name,item.Name,StringComparison.OrdinalIgnoreCase));
            if(!item.Valid)return "备份不可用";
            if(current==null)return "本机无同名";
            if(!current.Valid)return "本机同名不可读";
            return current.Content==item.Content?"同名全版本相符":"同名内容不同";
        }
    }
    internal static TransferScan InspectLocal(Func<bool> live){
        var entries=new List<SkillInfo>();var issues=new List<string>();var notes=new List<string>();
        string[] names;using(Lock())names=Names();
        foreach(var name in names){
            if(!live())throw new OperationCanceledException();
            var s=new SkillInfo{Name=name};entries.Add(s);
            try{
                using(Lock()){
                    s.Stamp=Stamp(name);if(s.Stamp==null)throw new IOException();
                    s.Describe(Versions(name),false);CheckStamp(name,s.Stamp);
                }
            }catch(Exception e){s.Problem=PartIssue(e);}
        }
        if(!live())throw new OperationCanceledException();
        using(Lock()){
            if(!names.SequenceEqual(Names()))throw new InvalidOperationException("技能清单已改变，请重新检查。");
            foreach(var s in entries.Where(x=>x.Valid)){
                if(!live())throw new OperationCanceledException();
                CheckStamp(s.Name,s.Stamp);
            }
            Ticket last=null;Ticket[] receipts=new Ticket[0];
            try{
                last=Previous();int left=TailCount(last);
                if(last!=null&&(last.Unresolved||NeedsProof(last)))issues.Add("最近操作仍待核对，请按原号处理，不要重发。");
            if(last!=null&&last.Batch!=null)issues.Add(last.Batch.Caption+" 尚未结束，preview.36 及以前不支持加密批次。请先处理或放弃余项。");
                if(left!=0&&last.ColumnSet)issues.Add("表格转填还有 "+left+" 步。preview.34 及以前不能接续，请先在新版处理断点。");
                else if(left!=0&&last.ExactBindings)issues.Add("原任务含固定字段或列表绑定。preview.33 及以前不能接续，切版前请先核对原断点。");
                if(left!=0&&last.Gather!=null)issues.Add(last.Gather.Caption+" 仍有 "+left+" 步。preview.32 及以前不能接续，请先在当前版本处理原断点。");
                else if(left!=0)issues.Add("有 "+left+" 步未派发断点，请先续做或在原入口处理。");
            }catch{issues.Add("最近操作或断点不可读，请保留原记录并核查。");}
            try{
                receipts=ArchivedReceipts();
                if(receipts.Any(x=>NeedsProof(x)&&(last==null||last.Run!=x.Run)))issues.Add("业务归档仍有待查项，请按原操作号核对。");
                notes.Add("业务归档 "+receipts.Length+" 份");
            }catch{issues.Add("业务归档不可读，不能排除未结操作。");}
            try{
                var records=ListData<Ticket>(FileArchive);
                if(records.Length>20||records.Any(t=>t==null||t.Operation!="save-as"||t.Rest!=null||t.Unresolved))throw new InvalidDataException();
                notes.Add("文件归档 "+records.Length+" 份");
            }catch{issues.Add("文件归档无法核对，请保留原文件。");}
            try{
                var seen=ListData<string>(UsedPath);
                CheckOperationIndex(seen,last,receipts);
                notes.Add("防重记录 "+seen.Length+" / 2500");
                if(seen.Length==2500)issues.Add("防重记录已满，不能继续关联新业务操作。");
            }catch{issues.Add("防重索引缺项或不可读。请保留记录，不要重发或清理。");}
        }
        int broken=entries.Count(x=>!x.Valid),web=entries.Count(x=>x.Valid&&x.HasWeb);
        if(broken>0)issues.Add(broken+" 个本机技能不可读，请核对旧备份。");
        notes.Insert(0,"本机技能 "+entries.Count+" 份，其中可读 "+(entries.Count-broken)+" 份、含网页提示 "+web+" 份");
        return new TransferScan{Skills=entries.ToArray(),Issues=issues.ToArray(),Notes=String.Join("；",notes)+"。"};
    }
    internal sealed class ImportChoice {
        internal string From,To;internal int Revision;
        internal string Selection {get{return Revision==0?"全部版本":"仅第 "+Revision+" 版";}}
    }
    internal static string[] SuggestNames(TransferScan scan,SkillSet set){
        var used=new HashSet<string>(scan.Skills.Select(x=>x.Name),StringComparer.OrdinalIgnoreCase);
        return set.Items.Select(s=>{
            if(!s.Valid)return "";
            string candidate=s.Name;int n=0;
            while(!used.Add(candidate)){
                string suffix="-恢复"+(++n==1?"":n.ToString(System.Globalization.CultureInfo.InvariantCulture));
                candidate=s.Name.Substring(0,Math.Min(s.Name.Length,36-suffix.Length))+suffix;
            }
            return candidate;
        }).ToArray();
    }
    internal static void CheckTargets(ImportChoice[] choices){
        if(choices.Length<1||choices.Length>BundleLimit||choices.Select(s=>s.From).Distinct(StringComparer.OrdinalIgnoreCase).Count()!=choices.Length)
            throw new InvalidOperationException("请勾选要恢复的完整技能。");
        var proposed=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach(var c in choices){
            var path=Recipe(c.To);
            if(!proposed.Add(c.To))throw new InvalidOperationException("重复的恢复名称："+c.To+"。请逐项指定不同的名称。");
            if(File.Exists(path)||Directory.Exists(path))throw new InvalidOperationException("名称已占用："+c.To+"。请选择其他名称。");
        }
    }
    // Each target is created independently and never replaces a skill. A failed
    // or interrupted batch reports the confirmed prefix and never replays it.
    internal static string RestoreSet(SkillSet expected,ImportChoice[] choices,Func<bool> live){
        using(var input=SheetReview.Open(SetPath(expected.Path,false))){
            var actual=InspectSet(input,expected.Path,live);
            if(expected.Identity!=actual.Identity||expected.Hash!=actual.Hash)
                throw new InvalidOperationException("备份已更换或内容有变化。请重新打开并核对，未恢复。");
            using(Lock()){
                CheckTargets(choices);
                var payloads=choices.Select(c=>{
                    var item=actual.Items.SingleOrDefault(x=>x.Valid&&x.Name==c.From);
                    if(item==null)throw new InvalidDataException();
                    var selected=c.Revision==0?item.Versions:item.Versions.Where(v=>v.Revision==c.Revision).ToArray();
                    ValidateVersions(selected);return selected;
                }).ToArray();
                var results=new List<string>();int verified=0;
                for(int i=0;i<choices.Length;i++){
                    var choice=choices[i];
                    if(!live()){results.Add("已停止。此项及其后未开始："+choice.From);break;}
                    try{
                        RestoreBackup(choice.To,payloads[i]);
                        var before=new SkillInfo();before.Describe(payloads[i],false);
                        var after=new SkillInfo();after.Describe(Versions(choice.To),false);
                        if(before.Content!=after.Content)throw new InvalidDataException();
                        results.Add(choice.From+" → "+choice.To+"（"+choice.Selection+"，已核对）");verified++;
                    }catch{
                        results.Add("无法确认："+choice.To+"。请先查看本机技能，勿直接重复恢复。后续 "+(choices.Length-i-1)+" 项未开始。");break;
                    }
                }
                return "已新建并核对 "+verified+" / "+choices.Length+" 份。未载入或执行。"+Environment.NewLine+String.Join(Environment.NewLine,results);
            }
        }
    }
}
