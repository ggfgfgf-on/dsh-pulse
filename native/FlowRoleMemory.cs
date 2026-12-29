using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Windows.Forms;

sealed partial class Surface {
    internal string AdviceOwner(){
        string before=Tie(),path;
        using(var process=Process.GetProcessById(pid))path=process.MainModule.FileName;
        if(String.IsNullOrWhiteSpace(path)||before!=Tie())throw new InvalidOperationException("无法确认原应用，未使用偏好。");
        return path.ToUpperInvariant()+"|"+ClassOf(hwnd);
    }
}

static partial class FlowStore {
    static readonly string RolePath=Path.Combine(Folder,"role-hints.bin");
    internal sealed class Preferences {
        public string Revision;
        public Dictionary<string,string> Links=new Dictionary<string,string>();
        public Preferences(){}
    }
    internal static Preferences Hints(){
        using(Lock()){
            if(!File.Exists(RolePath))return new Preferences();
            var p=Load<Preferences>(RolePath);Guid id;
            if(p==null||!Guid.TryParseExact(p.Revision,"N",out id)||p.Links==null||p.Links.Count>256||
                p.Links.Any(pair=>pair.Key.Length!=44||pair.Value==null||pair.Value.Length!=44))throw new InvalidDataException();
            return p;
        }
    }
    internal static void WriteHints(Preferences p,string old,Func<bool> live){
        using(Lock()){
            bool exists=File.Exists(RolePath);
            if((exists?Load<Preferences>(RolePath).Revision:null)!=old)throw new InvalidOperationException("其他面板已更新偏好，请重新打开。");
            if(p.Links.Count>256)throw new InvalidOperationException("已达 256 项，请先在本机偏好里清空不再需要的记录。");
            if(!live())throw new OperationCanceledException();
            p.Revision=Guid.NewGuid().ToString("N");Put(RolePath,p,exists);
        }
    }
}

sealed partial class FlowDesk {
    sealed partial class RoleReview {
        readonly Button prefs=new Button(),agree=new Button();
        static string Token(string input){return new FlowStore.Ticket{Run="role-preference/1"}.Mark(input);}
        static bool MayLearn(RoleSlot r,FlowField f){
            return r.Op!="item"&&f!=null&&!f.Exact&&f.Window.Area==null&&f.Window.Columns==null&&
                r.Pool.Count(x=>x.Item.Label==f.Item.Label)==1;
        }
        static string HintKey(RoleSlot r,Dictionary<Surface,string> apps){
            var app=r.Pool[0].Window.App;string owner;
            if(!apps.TryGetValue(app,out owner))apps[app]=owner=app.AdviceOwner();
            return Token(owner+"|"+r.Id);
        }
        static string HintValue(FlowField f){return Token("control/"+f.Item.Op+"/"+f.Item.Label);}
        System.Threading.Tasks.Task<FlowField[]> localReview;
        System.Threading.CancellationTokenSource reviewStop;
        void StartCheck(){
            var stop=reviewStop=new System.Threading.CancellationTokenSource();
            var signal=stop.Token;var ids=batch.Select(r=>r.Id).ToArray();
            // The second pass runs without saved hints and in reverse candidate
            // order. It can withhold a joint recommendation, not assign a field.
            var input=plan.Fields.Select(r=>new RoleSlot{Id=r.Id,Name=r.Name,Slot=r.Slot,Op=r.Op,Chosen=r.Chosen,Pool=r.Pool.Reverse().ToArray()}).ToArray();
            localReview=System.Threading.Tasks.Task.Run(()=>{
                signal.ThrowIfCancellationRequested();RoleRanker.Rank(input);signal.ThrowIfCancellationRequested();
                return ids.Select(id=>input.Single(r=>r.Id==id).Local).ToArray();
            },signal);
            ObserveLateFailure(localReview);
        }
        void StopCheck(){
            if(reviewStop!=null){reviewStop.Cancel();reviewStop.Dispose();reviewStop=null;}
            localReview=null;
        }
        FlowField[] Agreements(){
            var candidates=plan.Fields.Where(r=>r.Chosen==null&&r.Asked&&r.Independent==r.Local&&r.Local!=null&&r.Remote==r.Local&&
                MayLearn(r,r.Local)&&r.Order.Contains(r.Local)&&plan.Fields.Count(q=>q.Chosen==null&&q.Remote==r.Local)==1);
            return candidates.Select(r=>r.Local).Distinct().ToArray();
        }
        async void Agree(){
            if(!Live||!agree.Enabled||unconfirmed)return;
            checking=true;Buttons();
            try{
                var hits=Agreements();var subset=plan.Fields.Where(r=>r.Chosen==null&&hits.Contains(r.Local)&&r.Remote==r.Local).ToArray();
                if(subset.Length==0||hits.Length!=subset.Length)return;
                await desk.CheckRoles(plan,rev,()=>shown);if(!Live)return;
                string lines=String.Join(Environment.NewLine,subset.Select(r=>r.Title+" → "+r.Local.Caption+" · "+plan.Usage(r)));
                if(MessageBox.Show(this,lines+Environment.NewLine+"只确认这组一致的配对，不执行。","核对 "+hits.Length+" 组一致建议",MessageBoxButtons.OKCancel,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.OK||!Live)return;
                await desk.CheckRoles(plan,rev,()=>shown);if(!Live||!hits.SequenceEqual(Agreements()))return;
                foreach(var r in subset)r.Chosen=r.Local;
                RoleRanker.Rank(plan.Fields);RefreshRows(FirstOpen());Note("已核对一致项。其余分歧仍需选择；没有执行。");
            }catch(Exception ex){if(Live)Note(Reason(ex));}
            finally{checking=false;if(Live)Buttons();}
        }
        async void Preferences(){
            if(!Live||!prefs.Enabled||unconfirmed)return;
            checking=true;Buttons();
            try{
                await desk.CheckRoles(plan,rev,()=>shown);if(!Live)return;
                var saved=FlowStore.Hints();var apps=new Dictionary<Surface,string>();
                var keys=plan.Fields.Where(r=>r.Op!="item"&&r.Pool.Any(f=>MayLearn(r,f))).ToDictionary(r=>r,r=>HintKey(r,apps));
                var hits=new Dictionary<RoleSlot,FlowField>();var updates=new List<RoleSlot>();
                foreach(var pair in keys){
                    string mark;var r=pair.Key;
                    if(saved.Links.TryGetValue(pair.Value,out mark)){
                        var choices=r.Order.Where(f=>MayLearn(r,f)&&HintValue(f)==mark).ToArray();
                        if(choices.Length==1)hits.Add(r,choices[0]);
                    }
                    if(MayLearn(r,r.Chosen))updates.Add(r);
                }
                using(var dialog=new Form{Text="本机字段偏好 · 当前账户",Font=Font,StartPosition=FormStartPosition.CenterParent,ClientSize=new Size(726,415),AutoScroll=true,MaximizeBox=false,MinimizeBox=false}){
                    var help=new Label{Text="按应用路径、窗口类、槽位和字段名匹配。只在本机加密保存名称摘要，不保存实际值、操作或授权。重复标签和列表行不纳入。"};help.SetBounds(16,12,692,54);
                    var notes=new List<string>{"共 "+saved.Links.Count+" 条偏好。当前可参考："+hits.Count+" 条。"};
                    notes.AddRange(hits.Select(h=>"历史建议 · "+h.Key.Title+" → "+h.Value.Caption));
                    notes.Add("本次可记住的已确认选择："+updates.Count+" 条（更新同名偏好）");
                    notes.AddRange(updates.Select(r=>r.Title+" → "+r.Chosen.Caption));
                    var review=new TextBox{ReadOnly=true,Multiline=true,ScrollBars=ScrollBars.Vertical,Text=String.Join(Environment.NewLine,notes),BackColor=Color.White};review.SetBounds(16,72,692,259);
                    var load=new Button{Text="参考历史建议",Enabled=hits.Count>0,DialogResult=DialogResult.OK};load.SetBounds(179,350,157,40);
                    var keep=new Button{Text="记住已确认项",Enabled=updates.Count>0,DialogResult=DialogResult.Yes};keep.SetBounds(347,350,189,40);
                    var reset=new Button{Text="清空全部偏好…",Enabled=saved.Links.Count>0,DialogResult=DialogResult.No};reset.SetBounds(16,350,154,40);
                    var exit=new Button{Text="返回",DialogResult=DialogResult.Cancel};exit.SetBounds(547,350,161,40);
                    dialog.Controls.AddRange(new Control[]{help,review,load,keep,reset,exit});dialog.CancelButton=exit;
                    var result=dialog.ShowDialog(this);if(!Live||result==DialogResult.Cancel)return;
                    if(result==DialogResult.No&&MessageBox.Show(this,"清除当前账户全部 "+saved.Links.Count+" 条字段偏好？不影响技能和任务。","清空偏好",MessageBoxButtons.OKCancel,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.OK)return;
                    if(!Live)return;await desk.CheckRoles(plan,rev,()=>shown);if(!Live)return;
                    if(result==DialogResult.OK){
                        if(FlowStore.Hints().Revision!=saved.Revision)throw new InvalidOperationException("偏好已经改变，请重新打开。");
                        foreach(var r in plan.Fields){FlowField target;hits.TryGetValue(r,out target);r.Memory=target;}
                    }else{
                        if(result==DialogResult.Yes)foreach(var r in updates)saved.Links[keys[r]]=HintValue(r.Chosen);
                        else if(result==DialogResult.No)saved.Links.Clear();else return;
                        FlowStore.WriteHints(saved,saved.Revision,()=>Live);
                        foreach(var r in plan.Fields)r.Memory=null;
                    }
                    RoleRanker.Rank(plan.Fields);RefreshRows(FirstOpen());
                    Note(result==DialogResult.Yes?"已记住本次确认的配对。下次在「本机偏好」选择参考。":result==DialogResult.No?"已清空偏好；当前已确认项未改。":"历史选择已参与本机排序，尚未确认新的配对。");
                }
            }catch(Exception ex){if(Live)Note(Reason(ex));}
            finally{checking=false;if(Live)Buttons();}
        }
    }
}
