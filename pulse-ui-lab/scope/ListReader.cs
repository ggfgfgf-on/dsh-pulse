using System;
using System.Collections.Generic;
using System.Linq;
using System.Windows.Automation;

// Compiled only in this lab, together with Pulse Window.cs. No desktop enumeration.
sealed partial class Surface {
    readonly Dictionary<string,int> aliases=new Dictionary<string,int>();
    string rootToken;
    public static Surface Owned(IntPtr handle,int owner){
        var surface=new Surface(handle,owner,ScopeLab.Caption);
        surface.Check();
        surface.rootToken=Token(AutomationElement.FromHandle(handle));
        return surface;
    }

    static string Token(AutomationElement el){
        var id=el.GetRuntimeId();
        if(id==null || id.Length==0)throw new ElementNotAvailableException();
        return string.Join(".",id);
    }

    AutomationElement Root(){
        Check();
        var root=AutomationElement.FromHandle(hwnd);
        if(root.Current.ProcessId!=pid || root.Current.Name!=title || Token(root)!=rootToken)
            throw new InvalidOperationException("window identity changed");
        return root;
    }

    bool Visible(AutomationElement el){
        if(el==null || el.Current.ProcessId!=pid)throw new InvalidOperationException("foreign element");
        var c=el.Current;
        return c.IsEnabled && !c.IsPassword && !c.IsOffscreen && !c.BoundingRectangle.IsEmpty;
    }

    static AutomationElement[] Children(AutomationElement root,ControlType type){
        return root.FindAll(TreeScope.Children,new PropertyCondition(AutomationElement.ControlTypeProperty,type))
                   .Cast<AutomationElement>().ToArray();
    }

    object Observe(AutomationElement root){
        var lists=Children(root,ControlType.DataGrid);
        if(lists.Length!=1 || Children(root,ControlType.Table).Length!=0)return new {error="unsupported"};
        var list=lists[0];
        if(!Visible(list) || list.Current.ClassName.IndexOf("SysListView32",StringComparison.OrdinalIgnoreCase)<0)
            return new {error="unsupported"};
        string runtime=Token(list);
        if(!aliases.ContainsKey(runtime))aliases.Add(runtime,aliases.Count+1);
        int instance=aliases[runtime];
        var labels=Children(root,ControlType.Text);
        if(labels.Length!=2 || !labels.All(Visible))return new {error="status"};
        var status=labels.Select(l=>l.Current.Name).OrderBy(s=>s,StringComparer.Ordinal).ToArray();
        // An empty WinForms label may inherit the preceding label as its UIA name.
        if(status[0]==status[1] || status.Any(String.IsNullOrWhiteSpace))return new {error="status"};
        object p;
        if(!list.TryGetCurrentPattern(GridPattern.Pattern,out p))return new {error="unsupported"};
        var grid=(GridPattern)p;
        int n=grid.Current.RowCount, width=grid.Current.ColumnCount;
        if(n<1 || n>32 || width!=3)return new {error="size"};
        if(list.TryGetCurrentPattern(ScrollPattern.Pattern,out p)){
            var scroll=((ScrollPattern)p).Current;
            if(scroll.VerticallyScrollable || scroll.HorizontallyScrollable)return new {error="viewport"};
        }
        if(Children(list,ControlType.ScrollBar).Any(Visible))return new {error="viewport"};
        var bounds=list.Current.BoundingRectangle;
        var heads=Children(list,ControlType.Header);
        if(heads.Length!=1 || !Visible(heads[0]))return new {error="headers"};
        var headers=Children(heads[0],ControlType.HeaderItem);
        if(headers.Length!=width || !headers.All(Visible))return new {error="headers"};
        var names=headers.Select(h=>h.Current.Name).ToArray();
        if(!names.OrderBy(s=>s,StringComparer.Ordinal).SequenceEqual(new[]{"Note","Number","Project"}))
            return new {error="headers"};
        // Never use GetItem or request offscreen realization. This proxy uses Text.Name, not ValuePattern.
        var rows=Children(list,ControlType.DataItem);
        if(rows.Length!=n)return new {error="viewport"};
        var values=new string[n][];
        foreach(var row in rows){
            if(!Visible(row) || !bounds.Contains(row.Current.BoundingRectangle))return new {error="viewport"};
            var cells=Children(row,ControlType.Text);
            if(cells.Length!=width)return new {error="cells"};
            int owner=-1;var data=new string[width];
            foreach(var cell in cells){
                if(!Visible(cell) || !bounds.Contains(cell.Current.BoundingRectangle))return new {error="viewport"};
                if(!cell.TryGetCurrentPattern(GridItemPattern.Pattern,out p))return new {error="cells"};
                var position=((GridItemPattern)p).Current;
                int r=position.Row,c=position.Column;
                if(r<0 || r>=n || c<0 || c>=width || (owner!=-1 && owner!=r) || data[c]!=null ||
                   position.RowSpan!=1 || position.ColumnSpan!=1 || !Automation.Compare(position.ContainingGrid,list))
                    return new {error="cells"};
                if(!cell.TryGetCurrentPattern(TableItemPattern.Pattern,out p))return new {error="headers"};
                var links=((TableItemPattern)p).Current.GetColumnHeaderItems();
                if(links==null || links.Length!=1 || !Automation.Compare(links[0],headers[c]))return new {error="headers"};
                owner=r;data[c]=cell.Current.Name;
            }
            if(owner<0 || values[owner]!=null || data.Any(s=>s==null))return new {error="cells"};
            values[owner]=data;
        }
        var finalRoot=Root();var again=Children(finalRoot,ControlType.DataGrid);
        if(again.Length!=1 || Token(again[0])!=runtime || grid.Current.RowCount!=n || grid.Current.ColumnCount!=width ||
           !Children(finalRoot,ControlType.Text).Select(l=>l.Current.Name).OrderBy(s=>s,StringComparer.Ordinal).SequenceEqual(status))
            return new {error="unstable"};
        int key=Array.IndexOf(names,"Number"),field=Array.IndexOf(names,"Project");
        return new {instance,status,n,columns=names,rows=values.Select(row=>new[]{row[key],row[field]}).ToArray()};
    }

    public object ReadScope(){
        try{return Observe(Root());}
        catch(ElementNotAvailableException){Root();return new {error="unavailable"};}
    }
}
