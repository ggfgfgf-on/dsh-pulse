using System;
using System.Collections.Generic;
using System.Linq;
using System.IO;
using System.Web.Script.Serialization;

sealed partial class FlowPlan {
    // Only Steps can execute. Later web pages have no source text or credentials.
    internal FlowStep[] LaterWeb=new FlowStep[0];
    internal int WebPart=1,WebParts=1;
    internal bool Collecting {get{return WebParts>1;}}
    internal IEnumerable<FlowStep> UnsentAt(int offset){return Steps.Skip(offset).Concat(LaterWeb);}
    internal string PartName {get{return "网页第 "+WebPart+" / "+WebParts+" 段";}}
    internal int PendingCount {get{return NextPage.Length+LaterWeb.Length;}}
}

static partial class FlowStore {
    internal sealed class WebStage {
        // A separate seed survives the change of native ticket number on a web move.
        public string Seed,Phase,Page,Fields;
        public int Part,Parts;
        public WebStage(){}
        string Mark(string text){return new Ticket{Run=Seed}.Mark(text);}
        internal bool Matches(string page){return !String.IsNullOrEmpty(page)&&Page==Mark("page/"+page);}
        internal string Caption {get{return "网页第 "+Part+" / "+Parts+" 段";}}
        internal void Land(string page){
            if(Phase!="moving"||String.IsNullOrEmpty(page)||Matches(page))throw new InvalidOperationException("没有读到新的网页位置，请核对上次导航。");
            Page=Mark("page/"+page);Phase="landed";
        }
        static string Control(FlowField f){return f==null?null:f.Window.Slot+"/"+f.Window.Identity(f.Item);}
        string Signature(IEnumerable<FlowStep> steps){
            var keys=steps.Select(s=>new[]{s.StoredBridge,s.Op,Control(s.Dest),Control(s.From)}).ToArray();
            return Mark("targets/"+new JavaScriptSerializer().Serialize(keys));
        }
        internal static WebStage From(FlowPlan p,int from){
            if(!p.Collecting||from>=p.Inputs.Length&&p.LaterWeb.Length==0)return null;
            bool boundary=from>=p.Inputs.Length;
            var stage=new WebStage{Seed=Guid.NewGuid().ToString("N"),Parts=p.WebParts,
                Part=p.WebPart+(boundary?1:0),Phase=boundary?"depart":"bound"};
            stage.Fields=stage.Signature(p.UnsentAt(from));stage.Page=stage.Mark("page/"+p.Inputs[0].Segment);
            return stage;
        }
        internal void Validate(FlowStep[] steps,bool departure){
            Guid id;
            if(!Guid.TryParseExact(Seed,"N",out id)||Parts<2||Parts>FlowLimits.Pages||Part<1||Part>Parts||
                steps.Length<1||steps[0].Bridge!="web"||steps.Skip(1).Count(x=>x.NewWebPage)+Part!=Parts||
                Fields!=Signature(steps))throw new InvalidOperationException("跨页余项的窗口、控件或先后已改变，请恢复原任务，不能换目标续写。");
            if(departure){
                if(Phase!="depart"||!steps[0].NewWebPage||Part==1)throw new InvalidOperationException("当前不是待换页的断点。请先重新预演当前页。");
            }else{
                if(Phase=="depart")throw new InvalidOperationException(Caption+" 尚未换页。请点「继续换网页」确认一次导航，再配对新页。");
                if(Phase!="bound"&&Phase!="landed"||Phase=="landed"&&(!steps[0].NewWebPage||Part==1))
                    throw new InvalidOperationException("原导航尚未完成核对，不能继续取值或重新导航。");
            }
        }
    }
    internal static void SealWebTail(Ticket t,FlowPlan p,int from){
        t.Gather=t.Rest==null?null:WebStage.From(p,from);
        t.WaitingRows=t.Rest==null?null:p.WebTail(from);
    }
    internal static void CheckGather(Ticket t,FlowPlan p){
        if(t.Gather==null){
            if(t.Rest.Steps.Any(x=>LinkKind(x.Destination)=="web-next"))throw new InvalidDataException();
            return;
        }
        t.Gather.Validate(p.UnsentAt(p.Index).ToArray(),false);
        if(!p.Collecting||t.Gather.Part!=p.WebPart||t.Gather.Parts!=p.WebParts||p.Input==null||
           !t.Gather.Matches(p.Input.Segment)||t.Gather.Phase=="bound"&&(t.WaitingRows==null||t.WaitingRows.Length==0))
            throw new InvalidOperationException("网页段或来源位置已改变，不能继续原操作。");
    }
    // The checkpoint remains present on the pending navigation ticket. A crash
    // never converts an uncertain move into permission for another one.
    internal static Ticket BeginPageMove(string checkpoint,FlowStep[] pending,List<FlowField> snapshot,string op,string page,
        string reference,string destination,int offset,Func<bool> live){
        using(Lock()){
            var prior=Previous();
            if(prior==null||prior.Unresolved||WaitingBusiness(prior)||Ref(prior)!=checkpoint||prior.Rest==null||
                prior.Gather==null||prior.AnchorKey!=null||prior.Rest.Deferred.Length!=0||
                prior.WaitingRows==null||prior.WaitingRows.Length!=0||!prior.Gather.Matches(page))
                throw new InvalidOperationException("当前网页、原操作或断点不符。请恢复原页面并重新核对。");
            var windows=snapshot.Select(f=>f.Window).Distinct().ToArray();
            ValidateWindows(prior,windows);prior.Gather.Validate(pending,true);
            CheckRoles(prior.Rest,pending,prior.Guards??new Carry[0]);
            if(!live())throw new OperationCanceledException();
            var move=new Ticket{Run=Guid.NewGuid().ToString("N"),Origin=prior.Origin,Operation="web-"+op,Window="受控网页",
                Position=1,Count=1,Ordinal=checked(prior.Ordinal+(prior.State=="unsent"?0:1)),Revision=1,
                When=DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"),State="pending",Rest=prior.Rest,Guards=prior.Guards,
                Gather=prior.Gather,WaitingRows=prior.WaitingRows,WebOffset=offset};
            if(!WebMove(move)||String.IsNullOrEmpty(destination)||destination.Length!=64)throw new InvalidDataException();
            move.Gather.Phase="moving";move.Target=move.Mark(page+"/"+op+"/"+reference);move.WebTarget=move.Mark(destination);
            move.ExactBindings=prior.ExactBindings;
            move.Pins=WindowPins(move,windows);JoinTrail(move,prior);
            if(!live())throw new OperationCanceledException();
            Put(Last,move,true);return move;
        }
    }
    internal static void ReviewLanding(Ticket move,string page){
        if(!WebMove(move)||!move.Unresolved||move.Gather==null||move.Rest==null)throw new InvalidDataException();
        move.Gather.Land(page);move.Value=move.Mark(page);Finish(move,"reviewed");
    }
}
