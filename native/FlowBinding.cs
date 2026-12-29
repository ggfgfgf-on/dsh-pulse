using System;
using System.Collections.Generic;
using System.Linq;
using System.Web.Script.Serialization;
using System.Windows.Automation;

sealed partial class Surface {
    // Context is local to one read. Never turn a visible index into a selector.
    static string Projection(object value){
        return new FlowStore.Ticket{Run="visible-controls/1"}.Mark(new JavaScriptSerializer().Serialize(value));
    }
    static string ControlId(AutomationElement el){
        string id=el.Current.AutomationId;
        return String.IsNullOrWhiteSpace(id)||id.Length>256||id.Any(Char.IsControl)?null:id;
    }
    static string ParentId(Target row){
        var el=TreeWalker.ControlViewWalker.GetParent(row.Node);
        if(el==null||el.Current.IsPassword||el.Current.IsOffscreen||el.Current.ProcessId!=row.Node.Current.ProcessId)return null;
        return ControlId(el);
    }
    static void IdentifyPeers(List<Target> rows){
        foreach(var group in rows.GroupBy(t=>new{t.Op,t.Label}).Where(g=>g.Count()>1)){
            var peers=group.ToArray();
            var own=peers.Select(r=>ControlId(r.Node)).ToArray();
            bool unique=own.All(v=>v!=null)&&own.Distinct().Count()==own.Length;
            var parents=peers.Select(r=>r.Op=="item"||unique?null:ParentId(r)).ToArray();
            var places=peers.Select(r=>PlaceOf(r.Node)).ToArray();
            if(places.Any(String.IsNullOrEmpty)||places.Distinct().Count()!=peers.Length)
                throw new InvalidOperationException("同名控件位置缺失或重合，请缩小范围。");
            var signature=Projection(peers.Select((r,i)=>new[]{r.Key,own[i],parents[i],places[i]}).ToArray());
            for(int i=0;i<peers.Length;i++){
                var row=peers[i];
                bool marked=own[i]!=null&&own.Count(v=>v==own[i])==1;
                // A parent is only additional evidence for non-list siblings.
                if(!marked&&parents[i]!=null)marked=parents.Count(v=>v==parents[i])==1;
                row.Ambiguous=true;row.CanBind=marked;
                row.Ordinal=(row.Ordinal==null?"":row.Ordinal+" · ")+"同名 "+(i+1)+"/"+peers.Length;
                string context=row.Op=="item"&&row.Detail!=null&&row.Detail.Contains(" · ")?row.Detail.Substring(row.Detail.IndexOf(" · ",StringComparison.Ordinal)+3):places[i];
                row.Detail=row.Ordinal+" · "+context+(marked?" · 可核对原件":" · 仅本次");
                row.Key=Projection(new[]{"peer",row.Key,signature,i.ToString(System.Globalization.CultureInfo.InvariantCulture)});
            }
        }
    }
    static void SealRows(List<Target> rows,string scope){
        var items=rows.Where(r=>r.Op=="item").ToArray();if(items.Length==0)return;
        var context=Projection(items.Select(r=>new[]{r.Key,r.Label,r.Detail}).ToArray());
        for(int i=0;i<items.Length;i++){
            var row=items[i];row.Ordinal="可见行 "+(i+1);
            row.Key=Projection(new[]{"row",scope,row.Key,context});
            row.Detail=row.Ordinal+(String.IsNullOrEmpty(row.Detail)?"":" · "+row.Detail);
        }
    }
}

sealed partial class FlowField {
    internal bool Exact {get{return Window.ColumnSet||Item.InvokeRole!=null||Item.Ambiguous||Item.Op=="item";}}
    internal bool Column {get{return Window.Columns!=null&&Item.Op=="cell";}}
    internal bool ListRow {get{return Window.Area!=null&&Item.Op=="item";}}
    internal void RequireBinding(){
        if(Exact&&!Item.CanBind)throw new ArgumentException(Key+" 同名且没有唯一原生标识。只能本次核对，不能保存断点或跨网页续做。");
    }
    // U+001F cannot occur in a UIA label accepted by the reader. The digest
    // stays inside the local draft; skills continue to use ordinary role names.
    internal string CheckpointRole(string kind){
        if(!Exact)return kind==null?RoleKey:Window.Slot+" / "+kind+" / "+Item.Label;
        var marker=new FlowStore.Ticket{Run="exact-field/1"};
        string id=marker.Mark(new JavaScriptSerializer().Serialize(new[]{Window.Slot,Window.Binding,Window.Identity(Item)}));
        return Window.Slot+" / "+(kind??Item.Op)+" / "+(Item.Op=="item"?"列表项":Item.Label)+(char)31+(Item.Ordinal??"原控件")+(char)31+id;
    }
    internal string ResumeKey {get{return CheckpointRole(null);}}
}

static partial class FlowStore {
    internal static bool FixedRole(string role){return role!=null&&role.IndexOf((char)31)>=0;}
    internal static string RoleText(string role){
        if(!FixedRole(role))return role;
        var split=role.Split((char)31);return split[0]+" · "+split[1];
    }
    internal static bool FitsRole(string role,FlowField field){
        return FixedRole(role)?field.Exact&&field.Item.CanBind&&field.ResumeKey==role:field.Item.InvokeRole==null&&field.RoleKey==role;
    }
    internal static SavedStep ForResume(FlowStep step){
        step.Dest.RequireBinding();if(step.From!=null)step.From.RequireBinding();
        return new SavedStep{Destination=step.Dest.CheckpointRole(step.StoredBridge),Source=step.From==null?null:step.From.ResumeKey,
            Literal=step.Bridge==null?step.Value:""};
    }
    internal static void CheckField(string role,FlowField field){
        if(FixedRole(role)&&(field==null||!FitsRole(role,field)))
            throw new InvalidOperationException("表格列、原控件或记录已改变。请按原编号、位置与取值重新核对，不能改绑替代项。");
    }
    internal static void CheckPinnedRows(Edition draft,List<FlowField> fields,Func<bool> current){
        var keys=draft.Keys().Where(FixedRole).ToArray();if(keys.Length==0)return;
        var mapping=draft.Match(fields);
        var chosen=keys.Select(key=>{FlowField f;mapping.TryGetValue(key,out f);CheckField(key,f);return f;}).ToArray();
        ConfirmSnapshot(chosen,current);
    }
    internal static void ConfirmSnapshot(FlowField[] fields,Func<bool> current){
        for(int pass=0;pass<2;pass++){
            if(pass!=0)System.Threading.Thread.Sleep(110);
            foreach(var group in fields.GroupBy(f=>f.Window)){
                if(!current())throw new OperationCanceledException();
                var fresh=group.Key.Fresh();
                foreach(var f in group)group.Key.Locate(f.Item,fresh,f.Item.InitiallyDisabled);
            }
            if(!current())throw new OperationCanceledException();
        }
    }
}
