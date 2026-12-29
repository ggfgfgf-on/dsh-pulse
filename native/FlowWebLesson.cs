using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;

static partial class FlowStore {
    // These salted hints can suggest a freshly observed item. No operation number,
    // transferable token, URL, page text or native instance belongs to a lesson.
    internal sealed class RouteStep {
        public string From,To,Kind,Op,Anchor,Offset;
        public RouteStep(){}
        internal string Caption {get{return Op=="open"?"打开同站链接":(Kind=="page"?"整页":"滚动区")+(Op=="next"?"下翻":"上翻");}}
    }
    internal sealed class WebLesson {
        internal const int Limit=8;
        public string Seed,Arrival;
        public RouteStep[] Moves;
        public string[] Sources;
        public WebLesson(){}
        internal static WebLesson Start(){return new WebLesson{Seed=Guid.NewGuid().ToString("N"),Moves=new RouteStep[0]};}
        internal string Mark(string domain,string value){
            return value==null?null:new Ticket{Run=Seed}.Mark("lesson/1/"+domain+"/"+value);
        }
        internal string Offset(int top){return Mark("scroll",top.ToString(System.Globalization.CultureInfo.InvariantCulture));}
        internal string Screen(string scope){return Mark("route",scope);}
        internal string Pick(string id){return Mark("item",id);}
        internal WebLesson Bind(IEnumerable<string> anchors){
            return new WebLesson{Seed=Seed,Arrival=Arrival,Moves=Moves,Sources=anchors.Select(Pick).ToArray()};
        }
        static bool ValidMark(string text){
            if(text==null||text.Length!=44)return false;
            try{byte[] data=Convert.FromBase64String(text);return data.Length==32&&Convert.ToBase64String(data)==text;}
            catch(FormatException){return false;}
        }
        internal void Validate(SavedStep[] steps){
            Guid id;
            if(!Guid.TryParseExact(Seed,"N",out id)||!ValidMark(Arrival)||Moves==null||Moves.Length>Limit||Sources==null||
               Sources.Length==0||Sources.Length!=steps.TakeWhile(x=>LinkKind(x.Destination)=="web").Count())throw new InvalidDataException();
            var available=Sources.Where(x=>x!=null).ToArray();
            if(available.Any(x=>!ValidMark(x))||available.Distinct().Count()!=available.Length||
               (available.Length==0&&Moves.Length==0))throw new InvalidDataException();
            string page=null;
            foreach(var hop in Moves){
                if(hop==null||!ValidMark(hop.From)||!ValidMark(hop.To)||!ValidMark(hop.Anchor)||
                   (page!=null&&hop.From!=page))throw new InvalidDataException();
                if(hop.Op=="open"){
                    if(hop.Kind!="link"||hop.Offset!=null||hop.From==hop.To)throw new InvalidDataException();
                }else if((hop.Op!="prev"&&hop.Op!="next")||(hop.Kind!="page"&&hop.Kind!="list")||
                         hop.From!=hop.To||!ValidMark(hop.Offset))throw new InvalidDataException();
                page=hop.To;
            }
            if(page!=null&&Arrival!=page)throw new InvalidDataException();
        }
        internal string Summary(){
            int known=Sources.Count(x=>x!=null);
            return (Moves.Length==0?"仅记配对":"导航提示："+String.Join(" → ",Moves.Select(x=>x.Caption)))+
                "。网页来源标记 "+known+" / "+Sources.Length+"，其余手选。无网页原文，每次重新核对。";
        }
    }
}

sealed partial class FlowPlan {
    internal FlowStore.WebLesson Lesson {get{return Inputs.Length==0?null:Inputs[0].Lesson;}}
}

sealed partial class FlowDesk {
    // Resolve the complete set of native destinations again after an explicit
    // remap or reorder. A resumed tail can never inherit these suggestions.
    sealed class WebBinding {
        internal string Name,Stamp;
        internal int Generation,Version;
        internal string[] Destinations;
        internal FlowStore.WebLesson Lesson;
    }
    sealed class PendingRoute {
        internal FlowStore.WebLesson Lesson;
        internal string Layout,Move;
        internal long Until;
    }
    WebBinding webBinding;
    WebBinding previousWeb;
    void RememberWeb(){
        var lesson=BoundLesson(new FlowStep[0]);
        previousWeb=lesson==null?null:new WebBinding{Name=loadedName,Stamp=loadedStamp,Version=webBinding.Version,
            Generation=bindings,Lesson=lesson,Destinations=editor.Lines.Where(x=>!String.IsNullOrWhiteSpace(x)).Take(lesson.Sources.Length).Select(x=>x.Trim()).ToArray()};
    }
    void RestoreWeb(WebBinding from,bool remapped){
        pendingRoute=null;webBinding=null;
        if(from==null)return;
        try{
            if(loadedName!=from.Name||loadedStamp!=from.Stamp||restoredPartial||remainder!=null||held||hasTail)throw new InvalidOperationException();
            using(FlowStore.Lock()){
                if(FlowStore.Stamp(from.Name)!=from.Stamp)throw new InvalidOperationException();
                var version=FlowStore.Versions(from.Name).Single(v=>v.Revision==from.Version);
                if(version.Lesson==null||version.Lesson.Seed!=from.Lesson.Seed)throw new InvalidOperationException();
            }
            var lines=editor.Lines.Where(x=>!String.IsNullOrWhiteSpace(x)).Select(x=>x.Trim()).TakeWhile(x=>x.EndsWith("<-web",StringComparison.Ordinal)).ToArray();
            if(lines.Length!=from.Destinations.Length||lines.Distinct().Count()!=lines.Length||
               (!remapped&&(from.Generation!=bindings||!from.Destinations.SequenceEqual(lines))))throw new InvalidOperationException();
            AttachLesson(from.Lesson,lines,from.Version);
            notice.Text="草稿已恢复，网页提示来自第 "+from.Version+" 版。请重新读页并预演。";
        }catch{notice.Text="仅恢复步骤。原版本或绑定无法核对，已清除网页提示，请重新选择来源。";}
    }
    static string Eviction(FlowStore.Edition[] versions){
        if(versions.Length<5)return "";
        var last=versions[versions.Length-1];
        return "将移出第 "+last.Revision+" 版"+(last.Lesson==null?"。":"及其网页提示。需要保留请先备份或另取名称。")+Environment.NewLine;
    }
    PendingRoute pendingRoute;
    void AttachLesson(FlowStore.WebLesson lesson,IEnumerable<string> draft,int version){
        pendingRoute=null;
        webBinding=lesson==null?null:new WebBinding{Name=loadedName,Stamp=loadedStamp,Generation=bindings,Version=version,Lesson=lesson,
            Destinations=draft.Take(lesson.Sources.Length).ToArray()};
    }
    FlowStore.WebLesson BoundLesson(FlowStep[] steps){
        var b=webBinding;
        if(b==null||b.Name!=loadedName||b.Stamp!=loadedStamp||b.Generation!=bindings||held||hasTail||remainder!=null||restoredPartial)return null;
        var lines=steps.Length>0?steps.Select(s=>s.Script):editor.Lines.Where(l=>!String.IsNullOrWhiteSpace(l)).Select(l=>l.Trim()).TakeWhile(l=>l.EndsWith("<-web",StringComparison.Ordinal));
        var targets=lines.ToArray();
        if(targets.Length!=b.Destinations.Length||targets.Distinct().Count()!=targets.Length)return null;
        if(targets.SequenceEqual(b.Destinations))return b.Lesson;
        var order=targets.Select(line=>Array.IndexOf(b.Destinations,line)).ToArray();
        if(order.Any(i=>i<0))return null;
        var lesson=b.Lesson;
        return new FlowStore.WebLesson{Seed=lesson.Seed,Moves=lesson.Moves,Arrival=lesson.Arrival,
            Sources=order.Select(i=>lesson.Sources[i]).ToArray()};
    }
    static string LessonHelp(FlowStore.WebLesson lesson){
        if(lesson==null)return "";
        return lesson.Moves.Length>0?"先到「网页来源 / 示范」点「技能引导」，逐步核对。已在目标页可直接预演配对。":"预演时可点「按技能找来源」，每项仍须核对。";
    }
    static string LessonReview(FlowPlan p,FlowStore.WebLesson previous){
        if(p.Lesson==null)return previous==null?"":"本版未带网页提示。需要保留请返回预演，或用新名称保存。"+Environment.NewLine;
        var lesson=p.Lesson;
        string changes="";
        if(previous!=null&&previous.Sources.Length==p.Inputs.Length){
            var diff=p.Inputs.Select((row,i)=>previous.Sources[i]!=previous.Pick(row.Anchor)?(i+1).ToString():null).Where(s=>s!=null).ToArray();
            if(diff.Length>0)changes="与旧版相同步号相比，来源标记有变化：第 "+String.Join("、",diff)+" 项。";
            if(previous.Moves.Length>0&&lesson.Moves.Length==0)changes+="本版不保留原导航。";
        }
        var pairs=p.Inputs.Select((item,i)=>(i+1)+". "+p.Steps[i].Dest.Caption+" ← "+item.Position+(item.Anchor==null?"（下次手选）":"（下次提示）"));
        return lesson.Summary()+changes+Environment.NewLine+String.Join(Environment.NewLine,pairs)+Environment.NewLine;
    }
}
