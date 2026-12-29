using System;
using System.Collections.Generic;
using System.Linq;
using System.Windows.Automation;

sealed partial class Surface {
    internal sealed class ColumnScope {
        internal readonly string Header,Code;
        internal string Signature,Table,Landing;
        internal ColumnScope(string header,string code){Header=header;Code=code;}
    }
    sealed class ColumnNode {
        internal int Row,Column;
        internal string Header,HeaderId,Owner,Id;
        internal AutomationElement Cell;
    }
    internal static string ReadColumnText(Target cell){
        if(cell.Op!="cell")throw new InvalidOperationException("来源不是表格列。");
        try{
            var info=cell.Node.Current;
            if(info.IsPassword||info.IsOffscreen||!info.IsEnabled||!cell.CanBind)
                throw new InvalidOperationException("表格来源已隐藏或不可用。");
            var value=CellValue(cell.Node);
            if(!ColumnText(value))throw new InvalidOperationException("表格列不是可复核的单行文本。");
            if(cell.Key!=Projection(new[]{cell.ColumnStamp,WidgetKey(cell.Node),value}))
                throw new InvalidOperationException("来源列或单元格值已变化，请重新按列读取。");
            return value;
        }catch(RecordPause ex){throw new InvalidOperationException(ex.Message);}
    }
    static bool WholeCell(AutomationElement element,System.Windows.Rect view){
        var r=element.Current.BoundingRectangle;
        return !view.IsEmpty&&!r.IsEmpty&&r.Width>0&&r.Height>0&&r.Top>=view.Top-1&&r.Bottom<=view.Bottom+1&&
            r.Left>=view.Left-1&&r.Right<=view.Right+1;
    }
    static string[] GridScroll(AutomationElement grid){
        object p;if(!grid.TryGetCurrentPattern(ScrollPattern.Pattern,out p))return new string[0];
        var state=((ScrollPattern)p).Current;var ci=System.Globalization.CultureInfo.InvariantCulture;
        return new[]{state.VerticalScrollPercent.ToString("R",ci),state.HorizontalScrollPercent.ToString("R",ci)};
    }
    internal List<Target> ReadColumns(ColumnScope scope){
        try{return VisibleColumns(scope);}catch(RecordPause e){throw new InvalidOperationException(e.Message);}
    }
    // Never call GridPattern.GetItem or VirtualizedItem.Realize: they can scroll the source.
    List<Target> VisibleColumns(ColumnScope scope,ColumnPage page=null){
        Check();var root=AutomationElement.FromHandle(hwnd);CheckGridNode(root);
        var query=new AndCondition(new PropertyCondition(AutomationElement.IsGridPatternAvailableProperty,true),
            new PropertyCondition(AutomationElement.IsOffscreenProperty,false));
        var grids=root.FindAll(TreeScope.Subtree,query).Cast<AutomationElement>().Where(g=>g.Current.ProcessId==pid&&
            (g.Current.ControlType==ControlType.DataGrid||g.Current.ControlType==ControlType.Table)).Take(2).ToArray();
        if(grids.Length!=1)throw new InvalidOperationException("来源窗口需要恰好一张可见的原生表格。请核对窗口和表格范围。");
        var grid=grids[0];CheckGridNode(grid);var frame=grid.Current.BoundingRectangle;
        var pattern=GridPatternOf<GridPattern>(grid,GridPattern.Pattern);int width=pattern.Current.ColumnCount,height=pattern.Current.RowCount;
        if(width<2||height<1)throw new InvalidOperationException("需要编号列和至少一列可读数据。");
        var scroll=GridScroll(grid);var tableKey=WidgetKey(grid);
        var visible=grid.FindAll(TreeScope.Descendants,new AndCondition(new PropertyCondition(AutomationElement.IsGridItemPatternAvailableProperty,true),
            new PropertyCondition(AutomationElement.IsOffscreenProperty,false)));
        if(visible.Count==0||visible.Count>512)throw new InvalidOperationException("未读到单元格或可见格超过 512 个。请调整窗口后重读。");
        var cells=new List<ColumnNode>();var ids=new HashSet<string>();
        var columns=new Dictionary<int,ColumnNode>();var owners=new Dictionary<int,string>();
        var seen=new HashSet<Tuple<int,int>>();var ci=System.Globalization.CultureInfo.InvariantCulture;
        foreach(AutomationElement node in visible){
            CheckGridNode(node);var item=GridPatternOf<GridItemPattern>(node,GridItemPattern.Pattern).Current;
            int r=item.Row,c=item.Column;
            if(r<0||c<0||r>=height||c>=width||item.RowSpan!=1||item.ColumnSpan!=1||item.ContainingGrid==null||
                !Automation.Compare(item.ContainingGrid,grid)||!seen.Add(Tuple.Create(r,c)))
                throw new InvalidOperationException("表格存在合并格、坐标重复或归属不清，已停止读取。");
            var parent=TreeWalker.ControlViewWalker.GetParent(node);CheckGridNode(parent);
            string id=WidgetKey(node),owner=WidgetKey(parent),prior;
            if(!ids.Add(Runtime(node))||parent.Current.ControlType!=ControlType.DataItem||owners.TryGetValue(r,out prior)&&prior!=owner)
                throw new InvalidOperationException("无法确认每个单元格都属于原记录，请重新读取。");
            owners[r]=owner;
            var headers=GridPatternOf<TableItemPattern>(node,TableItemPattern.Pattern).Current.GetColumnHeaderItems();
            if(headers==null||headers.Length!=1)throw new InvalidOperationException("单元格需要一个可读的列标题。");
            var h=headers[0];CheckGridNode(h);string name=h.Current.Name;
            if(h.Current.ControlType!=ControlType.HeaderItem||!ColumnText(name))throw new InvalidOperationException("列标题为空、过长或格式不安全。");
            var entry=new ColumnNode{Row=r,Column=c,Header=name,HeaderId=WidgetKey(h),Owner=owner,Id=id,Cell=node};
            ColumnNode col;
            if(columns.TryGetValue(c,out col)){
                if(col.HeaderId!=entry.HeaderId||col.Header!=name)throw new InvalidOperationException("同列标题不一致，已停止读取。");
            }else{CheckColumnOwner(h,grid);columns.Add(c,entry);}
            cells.Add(entry);
        }
        if(owners.Values.Distinct().Count()!=owners.Count||columns.Values.Select(v=>v.Header).Distinct(StringComparer.OrdinalIgnoreCase).Count()!=columns.Count||
            columns.Values.Select(v=>v.HeaderId).Distinct().Count()!=columns.Count)
            throw new InvalidOperationException("可见行容器或列标题重名，不能确定要取哪一列。");
        var key=columns.Values.SingleOrDefault(v=>v.Header==scope.Header);
        if(key==null)throw new InvalidOperationException("找不到完全匹配的编号列，请按原列名输入并确保该列可见。");
        var keys=cells.Where(v=>v.Column==key.Column).OrderBy(v=>v.Row).ToArray();
        if(keys.Length!=owners.Count||owners.Count>46)throw new InvalidOperationException("每个可见行都须有编号，最多 46 行。请调整表格范围。");
        var codes=new HashSet<string>(StringComparer.OrdinalIgnoreCase);var scopeRows=new List<string[]>();ColumnNode chosen=null;
        foreach(var part in keys){
            string value=CellValue(part.Cell);
            if(!ColumnText(value))throw new InvalidOperationException("编号列含不支持的文字，请换用单行编号。");
            if(!codes.Add(value))throw new InvalidOperationException("当前可见范围内有重复编号。请换用唯一编号列，不按位置猜测。");
            scopeRows.Add(new[]{part.Row.ToString(ci),part.Owner,part.Id,value});
            if(value==scope.Code)chosen=part;
        }
        if(page!=null){
            object raw;if(!grid.TryGetCurrentPattern(ScrollPattern.Pattern,out raw)||!((ScrollPattern)raw).Current.VerticallyScrollable)
                throw new InvalidOperationException("原表不提供可核对的垂直滚动。请手动定位编号。");
            page.At=((ScrollPattern)raw).Current.VerticalScrollPercent;
            page.Horizontal=scroll.Length==2?scroll[1]:null;page.Width=width;
            if(scroll.Length!=2||page.At.ToString("R",ci)!=scroll[0]||!(page.At>=0&&page.At<=100)||!scroll.SequenceEqual(GridScroll(grid))||grid.Current.IsOffscreen||
                pattern.Current.RowCount!=height||pattern.Current.ColumnCount!=width||keys.Last().Row-keys.First().Row+1!=keys.Length)
                throw new InvalidOperationException("滚动位置、行总数或可见行不连续，未自动翻页。");
            page.Found=chosen!=null&&WholeCell(chosen.Cell,frame);page.Height=height;page.Grid=grid;
            page.Table=Projection(new[]{tableKey,scope.Header,key.HeaderId});
            for(int i=0;i<keys.Length;i++)page.Ids.Add(keys[i].Row,Projection(scopeRows[i][3].ToUpperInvariant()));
            page.Mark=Projection(new object[]{page.Owner,page.Table,scroll,height,width,scopeRows,page.Found});
            Check();return new List<Target>();
        }
        if(chosen==null||!WholeCell(chosen.Cell,frame))throw new ColumnNotVisible();
        if(scope.Landing!=null&&scope.Landing!=Projection(new object[]{Tie(),scope.Table,scroll,height,width,scopeRows,true}))
            throw new InvalidOperationException("查找落点、可见行或编号已改变，请重读原表。");
        var selected=cells.Where(v=>v.Row==chosen.Row&&v.Column!=key.Column&&WholeCell(v.Cell,frame)).OrderBy(v=>v.Column).ToArray();
        if(selected.Length<1||selected.Length>32)throw new InvalidOperationException("目标行需要 1–32 个完整可见的数据列，请调整可见范围。");
        string identity=Projection(new[]{tableKey,scope.Header,key.HeaderId});
        if(scope.Table==null)scope.Table=identity;
        else if(scope.Table!=identity)throw new InvalidOperationException("表格或编号列已换件，请重新选择原窗口。");
        var stamp=Projection(new object[]{"grid/1",tableKey,scope.Header,key.HeaderId,key.Column,width,height,scroll,scopeRows,
            selected.Select(v=>new[]{v.Column.ToString(ci),v.Header,v.HeaderId,v.Id}).ToArray(),chosen.Id});
        var result=new List<Target>();
        foreach(var part in selected){
            string value;
            try{value=CellValue(part.Cell);}catch(RecordPause){continue;}
            if(!ColumnText(value))continue;
            var token=Projection(new[]{stamp,part.HeaderId,part.Id});
            result.Add(new Target{Node=part.Cell,Op="cell",Id=result.Count+1,Label=part.Header,ColumnStamp=token,
                Ordinal="原表第 "+(part.Column+1)+" 列",Detail="表格行 "+(chosen.Row+1),Key=Projection(new[]{token,part.Id,value})});
        }
        if(result.Count==0)throw new InvalidOperationException("该行没有可读的非空单行文本列。每格最多 64 字。");
        if(!scroll.SequenceEqual(GridScroll(grid))||tableKey!=WidgetKey(grid)||pattern.Current.ColumnCount!=width||pattern.Current.RowCount!=height||
            CellValue(chosen.Cell)!=scope.Code||!WholeCell(chosen.Cell,grid.Current.BoundingRectangle))
            throw new InvalidOperationException("读取期间编号或表格位置变化，未采用这次读取。");
        Check();
        // Keep completed and remaining columns tied to one observation across a panel restart.
        var version=Projection(new object[]{stamp,result.Select(t=>t.Key).ToArray()});
        if(scope.Signature==null)scope.Signature=version;
        else if(scope.Signature!=version)throw new InvalidOperationException("编号、可见记录、列位置或该行数据变化，请重新按列读取。");
        return result;
    }
    internal static bool ColumnText(string s){
        return !String.IsNullOrWhiteSpace(s)&&s.Length<=64&&s.Trim()==s&&!s.Any(c=>Char.IsControl(c)||c==0x2028||c==0x2029||
            Char.GetUnicodeCategory(c)==System.Globalization.UnicodeCategory.Format);
    }
}
