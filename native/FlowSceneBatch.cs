using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows.Forms;

sealed partial class FlowPlan {
    internal string[] GroupSteps;
    internal Action<FlowStep,Func<bool>> GroupReadBack;
    internal string PartRequest;
}

sealed partial class FlowDesk {
    volatile bool groupWords;
    async Task PrepareSceneGroup(SharedScene scope,string request,Dictionary<string,object> packet,
        SharedScene.Snapshot scene,Func<bool> live){
        var ids=new List<string>();var lines=new List<string>();var refs=new HashSet<string>();
        var sources=new HashSet<string>();
        foreach(var raw in (IEnumerable)packet["batch"]){
            var part=(Dictionary<string,object>)raw;
            string id=SceneText(part,"step"),line=SceneText(part,"line");
            if(ids.Count>=16||ids.Contains(id)||!Regex.IsMatch(id??"",@"\A[A-Za-z][A-Za-z0-9_-]{0,31}\z"))
                throw new InvalidOperationException("请重新核对组内步骤编号。");
            var step=FlowStep.Parse(line,scene.Fields);var item=scene.Items.Single(x=>x.key==step.Dest.Key);
            if(step.NativeSource||step.Bridge!=null||step.Dest.Item.InvokeRole!=null||!item.stable||!item.enabled||
               item.@ref!=SceneText(part,"ref")||!refs.Add(item.@ref)||
               !(step.Op=="fill"||step.Op=="range"||step.Op=="toggle"))
                throw new InvalidOperationException("同组只接受不同、可复核的输入框、数值或开关。");
            if(step.From!=null){
                var sourceItem=scene.Items.Single(x=>x.key==step.From.Key);
                if(!sourceItem.stable||!sourceItem.enabled||sourceItem.op!="fill")throw new InvalidOperationException("转填来源变化。");
                sources.Add(sourceItem.@ref);
            }
            ids.Add(id);lines.Add(line);
        }
        if(ids.Count<2||sources.Overlaps(refs)||lines[0]!=SceneText(packet,"line"))throw new InvalidOperationException("本组存在写入依赖，请逐步核对。");
        string limits=SceneText(packet,"limits")??"",name=SceneText(packet,"stageId")??"";
        if(limits.Length>2600||limits.Any(Char.IsControl)||name.Length>32||name.Any(Char.IsControl))throw new InvalidOperationException("分组条件不完整。");
        var p=await Task.Run(()=>new FlowPlan(lines,scene.Fields,live));
        if(!live()||HasWords||detail!=null||plan!=null||!String.IsNullOrWhiteSpace(editor.Text))throw new OperationCanceledException();
        using(FlowStore.Lock())FlowStore.CheckResume(p,FlowStore.Previous());
        p.GroupSteps=ids.ToArray();p.SceneRequest=request;p.SceneLease=scope.Id;p.SceneExpects=true;
        p.DisplayNumbers=Enumerable.Range(1,ids.Count).ToArray();
        p.SceneConditions=(name.Length==0?"":"阶段 "+name+Environment.NewLine)+
            "本组编号："+String.Join(" → ",ids)+Environment.NewLine+limits;
        // Compare the complete shared scene, allowing only the state changes
        // already forecast for completed steps. Text values stay in FlowPlan.
        p.CheckScene=valid=>{
            Func<bool> ok=()=>valid()&&ValidScene(scope)&&CurrentGroup(scope,p);
            if(!ok())throw new OperationCanceledException();
            var actual=scope.Capture(ok);
            if(!ok()||actual.Stamp!=Surface.SceneStamp(scope.Salt,scene.Items))
                throw new InvalidOperationException("组内出现预期外的控件、位置、文字或状态变化。请重新观察。");
        };
        p.GroupReadBack=(step,ok)=>{
            var expected=scene.Items.Single(x=>x.key==step.Dest.Key);
            if(step.Op!="fill")expected.state=ControlState.Observed(step.Op,step.After);
            p.Check(ok);p.CheckScene(ok);System.Threading.Thread.Sleep(100);
            p.Check(ok);p.CheckScene(ok);
        };
        previousMode=mode.SelectedIndex;mode.SelectedIndex=2;BindRows(scene.Fields);list.Items.Clear();
        listOrigin=0;firstUnsent=-1;listNumbers=p.DisplayNumbers;plan=p;
        foreach(var step in p.Steps)list.Items.Add(new ListViewItem(new[]{step.Dest.Caption,step.Action,step.Predicted,"待核对"}));
        stage.Text="按顺序逐项回读 · "+String.Join(" → ",ids);
        State("review","请核对整组 "+ids.Count+" 项。一次确认，逐项读回；Esc 停止余项，已写内容不自动撤销。",0,ids.Count);
        emit(new{kind="flow-scene-reply",lease=scope.Id,id=request,status="ok"});
    }
    bool CurrentGroup(SharedScene scope,FlowPlan p){
        return scope!=null&&scope.Id==p.SceneLease&&plan==p&&!p.Expired&&!groupWords;
    }

    async void RunSceneGroup(FlowPlan p,int rev){
        var scope=sharedScene;var count=p.Steps.Count;
        Func<bool> live=()=>Current(rev)&&ValidScene(scope)&&CurrentGroup(scope,p);
        if(!live()||!ReleaseReady(p)){
            if(plan==p)InvalidatePlan("分组已失效或另有待核对操作，未执行。请重新观察。");return;
        }
        if(!Review(p,p.Steps.ToArray(),false)||!live()){
            if(plan==p)InvalidatePlan("本组未执行。请重新核对计划。");return;
        }
        bool same=false,claimed=false;int completed=0;string status="unsent",attempt=null;
        busy=true;applyingScene=p;ForgetBackup();Buttons();
        try{
            while(completed<count){
                if(!live()||p.Index!=completed)throw new OperationCanceledException();
                var step=p.Current;claimed=false;
                object next=completed==0?(object)new{action="scene-check",lease=p.SceneLease,id=p.SceneRequest,part=completed}:
                    new{action="scene-check",lease=p.SceneLease,id=p.SceneRequest,part=completed,previous=attempt,same};
                var answer=await Exchange(rev,next,"原计划或授权已失效，未继续本组。");
                object active;Guid nonce;
                if(!answer.TryGetValue("active",out active)||!true.Equals(active)||
                   !Guid.TryParseExact(SceneText(answer,"attempt"),"D",out nonce))throw new OperationCanceledException();
                attempt=p.PartRequest=nonce.ToString("D");claimed=true;
                if(!live())throw new OperationCanceledException();
                var journal=FlowStore.Journal(answer,attempt);
                int i=completed;string title="本组第 "+(i+1)+" / "+count+" 项 · "+p.GroupSteps[i]+" · "+step.Dest.Caption;
                RememberSceneResult(attempt,title+Environment.NewLine+step.Action+Environment.NewLine+p.SceneConditions);
                list.Items[i].SubItems[3].Text="复核中";list.Items[i].EnsureVisible();State("running",title+"。Esc 停止余项。",i,count);
                string result;
                using(FlowStore.Lock()){
                    if(!live())throw new OperationCanceledException();
                    if(journal!=null)FlowStore.AdvanceGraph(journal,attempt);
                    result=await Task.Run(()=>p.Execute(live,false,true));
                }
                same=step.Before==step.After;completed++;
                emit(new{kind="flow-scene-progress",lease=p.SceneLease,id=p.SceneRequest,status="part-read",group=new{completed,attempt,same}});
                if(i<list.Items.Count)list.Items[i].SubItems[3].Text=result;
            }
            status="matched";stage.Text="整组控件已读回，请重新观察并核对任务目标。";
            State("complete","已核对 "+count+" 项。仅说明控件值相符，不证明已保存或提交。",completed,count);
        }catch(Exception error){
            bool unsure=claimed&&p.Dispatched;
            status=unsure?"unknown":"unsent";
            if(unsure)reviewRequested=attempt;
            if(!ended&&applyingScene==p&&(plan==null||plan==p)){
                MarkRemaining(completed,unsure);
                State(unsure?"uncertain":"stopped",Reason(error)+" 已核对 "+completed+" / "+count+" 项。"+
                    (unsure?"当前项待核对上次。":"当前项未派发。")+"余项未执行，请修订后再观察。",completed,count);
            }
        }finally{
            if(plan==p)plan=null;busy=false;applyingScene=null;
            if(!ended){
                emit(new{kind="flow-scene-progress",lease=p.SceneLease,id=p.SceneRequest,status,group=new{completed,attempt,same}});
                if(sharedScene!=scope)emit(new{kind="flow-scene-close",lease=p.SceneLease});
                RefreshTicket();Buttons();
            }
        }
    }
}
