using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Text.RegularExpressions;
using System.Windows.Automation;

// Explicit read-only query. A grid reports its current view, not the size of the underlying data set.
sealed partial class Surface {
    internal sealed class GridQuery {
        internal readonly string IdColumn, ValueColumn;
        internal readonly int Total;
        internal GridQuery(string command){
            string[] parts=command.Split(new[]{' '},StringSplitOptions.RemoveEmptyEntries);
            int total;
            if(parts.Length!=4 || parts[0]!="读表" || parts[1].Length>64 || parts[2].Length>64 ||
               parts[1].Equals(parts[2],StringComparison.OrdinalIgnoreCase) ||
               !int.TryParse(parts[3],out total) || total<1 || total>32 || total.ToString()!=parts[3])
                throw new RecordPause("请输入：读表 编号列 核对列 已知总行数（1–32）");
            IdColumn=parts[1];ValueColumn=parts[2];Total=total;
        }
    }

    // Session memory only. Sorting rows alone does not change the key-to-value map.
    internal sealed class GridSnapshot {
        internal GridQuery Query;
        internal string Root, Table;
        internal string[] Headers;
        internal readonly Dictionary<string,string> Values=new Dictionary<string,string>(StringComparer.Ordinal);

        internal bool Same(GridSnapshot next){
            return Query.IdColumn==next.Query.IdColumn && Query.ValueColumn==next.Query.ValueColumn &&
                Query.Total==next.Query.Total && Root==next.Root && Table==next.Table && Headers.SequenceEqual(next.Headers) &&
                Values.Count==next.Values.Count && Values.All(kv=>{
                    string v;return next.Values.TryGetValue(kv.Key,out v) && v==kv.Value;
                });
        }
    }

    static readonly Regex PageHint=new Regex(@"(?:\bpage\s*\d+\s*(?:of|/)\s*\d+|第\s*\d+\s*页|共\s*\d+\s*页|^\s*\d+\s*/\s*\d+\s*$)",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    static T GridPatternOf<T>(AutomationElement node,AutomationPattern pattern) where T:class {
        object p;
        if(node==null || !node.TryGetCurrentPattern(pattern,out p) || !(p is T))
            throw new RecordPause("表格缺少必要的行列或数值接口");
        return (T)p;
    }

    void CheckGridNode(AutomationElement node){
        if(node==null || node.Current.ProcessId!=pid || node.Current.IsOffscreen || node.Current.IsPassword ||
           !node.Current.IsEnabled)throw new RecordPause("表格包含不可见或不可读取的元素");
    }

    void CheckScrolling(AutomationElement table){
        // Lack of a scroll provider is not proof that the viewport covers the data.
        object own;
        bool hasOwn=table.TryGetCurrentPattern(ScrollPattern.Pattern,out own);
        if(hasOwn)RejectScrollable((ScrollPattern)own);
        var viewers=table.FindAll(TreeScope.Descendants,new PropertyCondition(
            AutomationElement.IsScrollPatternAvailableProperty,true));
        if(!hasOwn && viewers.Count==0)throw new RecordPause("没有滚动范围证据");
        foreach(AutomationElement viewer in viewers){
            CheckGridNode(viewer);
            RejectScrollable(GridPatternOf<ScrollPattern>(viewer,ScrollPattern.Pattern));
        }
    }

    static void RejectScrollable(ScrollPattern pattern){
        var scroll=pattern.Current;
        if(scroll.VerticallyScrollable || scroll.HorizontallyScrollable)
            throw new RecordPause("表格可滚动，无法确认所有行列都已显示");
    }

    AutomationElement SingleGrid(AutomationElement root){
        var grids=root.FindAll(TreeScope.Descendants,
            new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.DataGrid));
        if(grids.Count!=1)throw new RecordPause("需要一个可辨认的 DataGrid 表格");
        var table=grids[0];CheckGridNode(table);
        CheckScrolling(table);
        var labels=root.FindAll(TreeScope.Descendants,new OrCondition(
            new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Text),
            new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Button)));
        if(labels.Count>256)throw new RecordPause("无法完整检查分页提示");
        foreach(AutomationElement label in labels){
            var c=label.Current;
            if(c.ProcessId!=pid || c.IsOffscreen || c.IsPassword)continue;
            string name=c.Name??"";
            if(name.Length>512 || PageHint.IsMatch(name) || name=="下一页" || name=="上一页" ||
               name.Equals("Next page",StringComparison.OrdinalIgnoreCase))
                throw new RecordPause("无法排除分页，不能把当前页当作全表");
        }
        return table;
    }

    void CheckColumnOwner(AutomationElement header,AutomationElement table){
        for(int depth=0;depth<6;depth++){
            header=TreeWalker.ControlViewWalker.GetParent(header);
            CheckGridNode(header);
            if(Automation.Compare(header,table))return;
        }
        throw new RecordPause("无法证明列标题属于当前表格");
    }

    GridSnapshot ScanGrid(GridQuery query){
        Check();
        var root=AutomationElement.FromHandle(hwnd);CheckGridNode(root);
        var table=SingleGrid(root);
        var grid=GridPatternOf<GridPattern>(table,GridPattern.Pattern);
        int height=grid.Current.RowCount,width=grid.Current.ColumnCount;
        if(height!=query.Total)throw new RecordPause("表格行数与已知总行数不符");
        if(width<2 || width>16 || height*width>96)throw new RecordPause("表格超出只读核对范围");
        var view=new GridSnapshot{Query=query,Root=Runtime(root),Table=Runtime(table),Headers=new string[width]};
        // GetItem may realize an offscreen row and scroll a virtualized WPF grid.
        // Only inspect peers that already exist, never realize or scroll to an item.
        var cells=table.FindAll(TreeScope.Descendants,new PropertyCondition(
            AutomationElement.IsGridItemPatternAvailableProperty,true));
        if(cells.Count!=height*width)throw new RecordPause("单元格缺失或列表已截断");
        var slots=new AutomationElement[height,width];
        var headerIds=new string[width];var parents=new string[height];
        foreach(AutomationElement cell in cells){
            CheckGridNode(cell);
            var item=GridPatternOf<GridItemPattern>(cell,GridItemPattern.Pattern).Current;
            int r=item.Row,c=item.Column;
            if(r<0 || r>=height || c<0 || c>=width || slots[r,c]!=null || item.RowSpan!=1 || item.ColumnSpan!=1 ||
               !Automation.Compare(item.ContainingGrid,table))throw new RecordPause("单元格坐标或表格归属不一致");
            var parent=TreeWalker.ControlViewWalker.GetParent(cell);CheckGridNode(parent);
            string owner=Runtime(parent);
            if(parent.Current.ControlType!=ControlType.DataItem || (parents[r]!=null && parents[r]!=owner))
                throw new RecordPause("无法证明单元格属于同一行");
            parents[r]=owner;
            var headers=GridPatternOf<TableItemPattern>(cell,TableItemPattern.Pattern).Current.GetColumnHeaderItems();
            if(headers==null || headers.Length!=1)throw new RecordPause("单元格缺少唯一列标题");
            var h=headers[0];CheckGridNode(h);
            string id=Runtime(h), name=h.Current.Name;
            if(h.Current.ControlType!=ControlType.HeaderItem || String.IsNullOrWhiteSpace(name) ||
               (headerIds[c]!=null && (headerIds[c]!=id || view.Headers[c]!=name)))
                throw new RecordPause("列标题关联不一致");
            if(headerIds[c]==null)CheckColumnOwner(h,table);
            headerIds[c]=id;view.Headers[c]=name;slots[r,c]=cell;
        }
        int key=Array.IndexOf(view.Headers,query.IdColumn), field=Array.IndexOf(view.Headers,query.ValueColumn);
        if(key<0 || field<0 || view.Headers.Distinct(StringComparer.OrdinalIgnoreCase).Count()!=width ||
           headerIds.Distinct().Count()!=width || parents.Distinct().Count()!=height)
            throw new RecordPause("找不到唯一的列标题或行容器");
        var keys=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        for(int i=0;i<height;i++){
            string code=CellValue(slots[i,key]), value=CellValue(slots[i,field]);
            if(!keys.Add(code))throw new RecordPause("表格编号重复");
            view.Values.Add(code,value);
        }
        var currentRoot=AutomationElement.FromHandle(hwnd);CheckGridNode(currentRoot);
        if(Runtime(currentRoot)!=view.Root || Runtime(SingleGrid(currentRoot))!=view.Table ||
           grid.Current.RowCount!=height || grid.Current.ColumnCount!=width)
            throw new RecordPause("读取期间窗口、表格或行列发生变化");
        Check();return view;
    }

    static string CellValue(AutomationElement cell){
        string value=GridPatternOf<ValuePattern>(cell,ValuePattern.Pattern).Current.Value;
        if(String.IsNullOrWhiteSpace(value) || value.Length>64 || value.Trim()!=value ||
           value.Any(ch=>Char.IsControl(ch) || Char.GetUnicodeCategory(ch)==System.Globalization.UnicodeCategory.Format))
            throw new RecordPause("单元格为空或无法可靠显示");
        return value;
    }

    internal List<Record> ReadGrid(GridQuery query){
        long started=Stopwatch.GetTimestamp();
        var view=ScanGrid(query);
        if(!view.Same(ScanGrid(query)))throw new RecordPause("表格两次读数不一致");
        if(AgeMs(started)>750)throw new RecordPause("本次读取耗时过长");
        return view.Values.Select(kv=>new Record{Source=this,Captured=started,Key=kv.Key,Grid=view,
            Control=new Target{Op="cell",Label=kv.Value}}).ToList();
    }

    Record RecheckGrid(Record pinned){
        var rows=ReadGrid(pinned.Grid.Query);
        if(!pinned.Grid.Same(rows[0].Grid) || AgeMs(pinned.Captured)>20000)
            throw new RecordPause("表格身份、编号或核对值变化，或读数过期");
        return rows.Single(r=>r.Key==pinned.Key);
    }
}
