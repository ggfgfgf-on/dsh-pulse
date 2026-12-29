using System;
using System.Linq;
using System.Threading.Tasks;
using System.Text;
using System.Drawing;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Diagnostics;
using System.Windows.Forms;

sealed partial class Surface {
    [DllImport("user32.dll",EntryPoint="GetWindow")] static extern IntPtr OwnerOf(IntPtr handle,uint relation);
    [DllImport("user32.dll",EntryPoint="IsWindow")] static extern bool WindowExists(IntPtr handle);
    internal string SafeCaption {get{
        var t=new string(title.Where(c=>!Char.IsControl(c)&&Char.GetUnicodeCategory(c)!=System.Globalization.UnicodeCategory.Format).Take(120).ToArray()).Trim();
        return String.IsNullOrEmpty(t)?"（无可读标题）":t;
    }}
    internal string ShapeKey(){
        int owner;var thread=GetWindowThreadProcessId(hwnd,out owner);
        if(thread==0||owner!=pid)throw new InvalidOperationException("候选窗口已变化。");
        return String.Join("|",hwnd.ToInt64(),pid,thread,ClassOf(hwnd));
    }
    internal bool Closed {get{return !WindowExists(hwnd);}}
    [DllImport("user32.dll",EntryPoint="GetAncestor")] static extern IntPtr RootOf(IntPtr handle,uint relation);
    [DllImport("user32.dll",EntryPoint="GetClassNameW",CharSet=CharSet.Unicode)] static extern int ClassNameOf(IntPtr handle,StringBuilder text,int capacity);
    const uint OwnerRelation=4,RootOwnerRelation=3;
    string selectedFamily;
    static string ClassOf(IntPtr h){
        var name=new StringBuilder(256);
        if(ClassNameOf(h,name,name.Capacity)==0)throw new InvalidOperationException("窗口已失效，请刷新列表。");
        return name.ToString();
    }
    internal string Tie(){
        int current;int thread=GetWindowThreadProcessId(hwnd,out current);
        if(thread==0||current!=pid||!IsWindowVisible(hwnd)||IsIconic(hwnd)||title!=Title(hwnd))
            throw new InvalidOperationException("窗口已重开、更名或最小化，请重新选定。");
        IntPtr owner=OwnerOf(hwnd,OwnerRelation),root=RootOf(hwnd,RootOwnerRelation);
        if(root==IntPtr.Zero)throw new InvalidOperationException("无法核对根窗口。");
        long start;using(var proc=Process.GetProcessById(pid))start=proc.StartTime.ToUniversalTime().Ticks;
        var tie=String.Join("|",hwnd.ToInt64(),pid,start,thread,owner.ToInt64(),root.ToInt64(),ClassOf(hwnd),title);
        if(selectedFamily!=null&&selectedFamily!=tie)throw new InvalidOperationException("窗口或拥有者已变化，请重新选择。");
        return tie;
    }
    internal void Pin(){selectedFamily=Tie();}
    internal bool TryRestorePin(Surface other){
        if(selectedFamily==null||!SameHandle(other))return false;
        try{
            if(selectedFamily!=Tie()||selectedFamily!=other.Tie())return false;
            other.selectedFamily=selectedFamily;
            return true;
        }
        catch(Exception){return false;}
    }
    internal bool SameHandle(Surface other){return other!=null&&hwnd==other.hwnd;}
    internal bool IsOwnedBy(Surface parent){
        if(parent==null||parent.pid!=pid||hwnd==parent.hwnd||OwnerOf(hwnd,OwnerRelation)!=parent.hwnd)return false;
        parent.Tie();Tie();
        return OwnerOf(hwnd,OwnerRelation)==parent.hwnd&&RootOf(hwnd,RootOwnerRelation)==RootOf(parent.hwnd,RootOwnerRelation);
    }
    internal bool EnabledNow {get{Tie();return IsWindowEnabled(hwnd);}}
    internal string RelationLabel(){
        IntPtr owner=OwnerOf(hwnd,OwnerRelation);int other;
        if(owner==IntPtr.Zero||GetWindowThreadProcessId(owner,out other)==0||other!=pid)return ToString();
        return ToString()+(IsWindowEnabled(owner)?" · 从属窗口":" · 父窗已禁用")+" ← "+Title(owner);
    }
    internal Surface VisibleParent(){
        Tie();var owner=OwnerOf(hwnd,OwnerRelation);
        return List().FirstOrDefault(w=>w.hwnd==owner&&w.pid==pid);
    }
    // Enumerate an existing modal chain without activating a window. Every
    // intermediate owner must be a visible, disabled window in the same process.
    internal Surface[] NestedOwners(Surface leaf,List<Surface> visible){
        if(leaf==null||leaf.pid!=pid||leaf.hwnd==hwnd||!leaf.EnabledNow||EnabledNow)return null;
        var seen=new HashSet<IntPtr>{leaf.hwnd};var path=new List<Surface>();var child=leaf;
        for(int i=0;i<visible.Count+1;i++){
            var handle=OwnerOf(child.hwnd,OwnerRelation);
            if(handle==IntPtr.Zero||!seen.Add(handle))return null;
            var parent=handle==hwnd?this:visible.SingleOrDefault(w=>w.hwnd==handle&&w.pid==pid);
            if(parent==null||parent.EnabledNow||!child.IsOwnedBy(parent))return null;
            path.Add(parent);
            if(parent==this){
                if(path.Count<2)return null;
                path.Reverse();return path.ToArray();
            }
            child=parent;
        }
        return null;
    }
}

static class FlowLimits {
    internal const string Letters="ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    internal const int Steps=48,Pages=16,Script=18432,Goal=1600;
    internal static bool Slot(string name){return name!=null&&name.Length==1&&Letters.IndexOf(name,StringComparison.Ordinal)>=0;}
}

sealed partial class FlowDesk {
    readonly ComboBox bank=new ComboBox();
    readonly Label[] letters=new Label[FlowLimits.Letters.Length];
    ComboBox[] selectors;
    void ShowBank(int group){
        if(group<0||group>=(Slots.Length+3)/4)return;
        for(int i=0;i<Slots.Length;i++){
            bool show=i/4==group;letters[i].Visible=show;Slots[i].Visible=show;
        }
        bank.AccessibleDescription="当前显示第 "+(group+1)+" 组。其他组已选择的窗口仍然生效。";
    }
    void DisplaySlot(string slot){if(FlowLimits.Slot(slot))bank.SelectedIndex=FlowLimits.Letters.IndexOf(slot,StringComparison.Ordinal)/4;}
    string SelectedSlots(){return String.Concat(Slots.Select((box,i)=>box.SelectedItem is Surface?Letter(i):""));}
    void RefreshBankTitles(){
        if(selectors==null||bank.Items.Count==0)return;
        string all=SelectedSlots();Text="Pulse · 连续任务  |  全组选中："+(all.Length==0?"无":all);
        for(int i=0;i<bank.Items.Count;i++){
            int start=i*4,last=Math.Min(start+3,Slots.Length-1);
            string active=String.Concat(Enumerable.Range(start,last-start+1).Where(k=>Slots[k].SelectedItem is Surface).Select(Letter));
            string label="窗口 "+Letter(start)+"–"+Letter(last)+(active.Length>0?" · "+active:" · 空");
            if((string)bank.Items[i]!=label)bank.Items[i]=label;
        }
    }
    readonly Dictionary<string,Stack<Surface>> parents=new Dictionary<string,Stack<Surface>>();
    Surface ParentFor(string key){
        Stack<Surface> path;return parents.TryGetValue(key,out path)&&path.Count>0?path.Peek():null;
    }
    void ChangeParent(string key,Surface before,bool returning){
        Stack<Surface> path;
        if(!parents.TryGetValue(key,out path)){if(returning)return;parents[key]=path=new Stack<Surface>();}
        if(!returning)path.Push(before);
        else{path.Pop();if(path.Count==0)parents.Remove(key);}
    }
    void PickAgain(string key,List<Surface> available){
        var pick=Slots[FlowLimits.Letters.IndexOf(key,StringComparison.Ordinal)];
        movingWindow=true;
        try{
            parents.Remove(key);pick.Items.Clear();if(pick!=first)pick.Items.Add("不使用");
            foreach(var app in available)pick.Items.Add(app);
            pick.SelectedIndex=pick==first?-1:0;
        }finally{movingWindow=false;}
        SelectionChanged();notice.Text="请重选窗口 "+key+"，再点「读取控件」。其他槽位保留。";
        DisplaySlot(key);RefreshBankTitles();pick.Focus();pick.DroppedDown=true;
    }
    bool movingWindow;
    ComboBox[] Slots {get{return selectors;}}
    static string Letter(int i){return FlowLimits.Letters[i].ToString();}
    Dictionary<string,Surface> CurrentWindows(){
        var result=new Dictionary<string,Surface>();var controls=Slots;
        for(int i=0;i<controls.Length;i++){
            var app=controls[i].SelectedItem as Surface;
            if(app==null)continue;
            var repeat=result.FirstOrDefault(kv=>kv.Value.SameHandle(app)).Key;
            if(repeat!=null)throw new ArgumentException("窗口 "+repeat+" 和 "+Letter(i)+" 指向同一窗口。请取消一个选择。");
            result.Add(Letter(i),app);
        }
        if(!result.ContainsKey("A"))throw new ArgumentException("请先选择窗口 A，用上方分组选择 B–Z，其余可留空。");
        return result;
    }
    void BuildChooser(){
        selectors=Enumerable.Range(0,FlowLimits.Letters.Length).Select(i=>i==0?first:i==1?second:new ComboBox()).ToArray();
        Place(bank,20,47,167,33);bank.AccessibleName="窗口分组，切换显示保留其他组的选择";
        for(int group=0;group<(selectors.Length+3)/4;group++)bank.Items.Add("窗口组 "+(group+1));
        for(int i=0;i<selectors.Length;i++){
            int index=i;var picker=selectors[i];
            int column=i%4;letters[i]=TextAt(19+175*column,85,22,Letter(i));
            Place(picker,40+175*column,86,147,30);picker.AccessibleName="窗口 "+Letter(i);
            letters[i].Visible=picker.Visible=i<4;
            picker.FormattingEnabled=true;picker.DropDownWidth=520;
            picker.Format+=(s,e)=>{var app=e.ListItem as Surface;if(app!=null)e.Value=app.RelationLabel();};
            picker.SelectedIndexChanged+=(s,e)=>{
                if(movingWindow)return;parents.Remove(Letter(index));SelectionChanged();
                var selected=picker.SelectedItem as Surface;
                if(selected!=null){
                    try{selected.Pin();}
                    catch(Exception){
                        movingWindow=true;try{picker.SelectedIndex=index==0?-1:0;}finally{movingWindow=false;}
                        notice.Text="窗口 "+Letter(index)+" 已变化，请刷新后重选。";
                    }
                }
                RefreshBankTitles();
            };
        }
        bank.SelectedIndexChanged+=(s,e)=>ShowBank(bank.SelectedIndex);
        bank.SelectedIndex=0;RefreshBankTitles();
    }
    void PopulateWindows(){
        var available=Surface.List();int group=Math.Max(0,bank.SelectedIndex);movingWindow=true;
        try{
            parents.Clear();
            foreach(var picker in Slots){
                var previous=picker.SelectedItem as Surface;
                var verified=previous==null?null:available.FirstOrDefault(x=>previous.TryRestorePin(x));
                picker.Items.Clear();if(picker!=first)picker.Items.Add("不使用");
                foreach(var app in available)picker.Items.Add(app);
                if(verified==null)picker.SelectedIndex=picker==first?-1:0;
                else picker.SelectedItem=verified;
            }
        }finally{movingWindow=false;}
        bank.SelectedIndex=group;RefreshBankTitles();
    }
    sealed class Association {
        internal string Slot,Description;internal Surface Before,After;internal bool Return,Remembered;
        internal Surface[] Path;internal int Pop;internal bool Fresh;
        public override string ToString(){return Slot+" · "+Description+(After==null?"":" → "+After.ToString());}
    }
    Association SavedParent(string key,Surface app,Dictionary<string,Surface> slots){
        Stack<Surface> stack;if(!parents.TryGetValue(key,out stack))return null;
        int depth=0;bool closed=app.Closed;
        foreach(var parent in stack){
            depth++;
            if(parent.Closed){if(!closed)return null;continue;}
            if(!parent.EnabledNow||!closed&&!app.IsOwnedBy(parent)||slots.Values.Any(s=>s.SameHandle(parent)))return null;
            return new Association{Before=app,After=parent,Slot=key,Return=true,Remembered=true,Pop=depth,
                Description=depth==1?"返回先前选择的父窗口":"中间弹窗已关闭，返回第 "+depth+" 层父窗口"};
        }
        return null;
    }
    static void AddNested(string key,Surface app,List<Surface> all,Dictionary<string,Surface> slots,List<Association> options){
        if(app.EnabledNow)return;
        foreach(var leaf in all){
            try{
                if(slots.Values.Any(s=>s.SameHandle(leaf)))continue;
                var chain=app.NestedOwners(leaf,all);
                if(chain==null||chain.Skip(1).Any(p=>slots.Values.Any(w=>w.SameHandle(p))))continue;
                foreach(var parent in chain)parent.Pin();leaf.Pin();
                options.Add(new Association{Before=app,After=leaf,Slot=key,Path=chain,
                    Description="进入第 "+chain.Length+" 层弹窗，经 "+String.Join(" → ",chain.Skip(1).Select(w=>w.ToString()))});
            }catch(InvalidOperationException){}catch(ArgumentException){}catch(System.ComponentModel.Win32Exception){}
        }
    }
    static void RecheckNested(Association selected,Dictionary<string,Surface> slots){
        var chain=selected.Path;
        if(chain.Length<2||chain.Distinct().Count()!=chain.Length||chain[0]!=selected.Before||!selected.After.EnabledNow||
            slots.Values.Any(w=>w.SameHandle(selected.After)))throw new InvalidOperationException("弹窗目标已变化，请重新选择。");
        for(int i=0;i<chain.Length;i++){
            var child=i+1<chain.Length?chain[i+1]:selected.After;
            if(chain[i].EnabledNow||!child.IsOwnedBy(chain[i])||i>0&&slots.Values.Any(w=>w.SameHandle(chain[i])))
                throw new InvalidOperationException("嵌套弹窗的拥有者或状态已变化，未切换。");
        }
    }
    sealed class CandidateWindow {
        internal Surface App;internal string Tag,Parent,Label;
        internal bool Blocking;
    }
    static List<CandidateWindow> ExtraWindows(SharedScene scope,Func<bool> live){
        var found=new List<CandidateWindow>();
        foreach(var app in Surface.List()){
            if(!live())throw new OperationCanceledException();
            if(scope.Windows.Any(w=>w.App.SameHandle(app)))continue;
            try{
                var parent=scope.Windows.FirstOrDefault(w=>app.IsOwnedBy(w.App));
                if(parent==null&&scope.Initial.Contains(app.ShapeKey()))continue;
                app.Pin();if(!app.EnabledNow)continue;
                found.Add(new CandidateWindow{App=app,Tag=Surface.SceneMark(scope.Salt,app.Tie()),Label=app.SafeCaption,
                    Parent=parent==null?null:parent.Slot,Blocking=parent!=null&&!parent.App.EnabledNow});
            }catch(InvalidOperationException){}catch(System.ComponentModel.Win32Exception){}catch(ArgumentException){}
        }
        return found.OrderByDescending(w=>w.Blocking).ThenByDescending(w=>w.Parent!=null).ThenBy(w=>w.Tag,StringComparer.Ordinal).ToList();
    }
    async Task Discover(SharedScene scope,string request,Func<bool> live,int page){
        if(scope.Initial==null)throw new SharedScene.ReadFailure("discovery-scope","请另行选择包含新窗口标题的现场共享。");
        var firstPass=await Task.Run(()=>ExtraWindows(scope,live));
        await Task.Delay(110);var after=await Task.Run(()=>ExtraWindows(scope,live));
        if(!live())throw new OperationCanceledException();
        scope.OptionOffset=(page-1)*12;
        var prior=firstPass.ToLookup(y=>y.Tag);
        var stable=after.Where(x=>prior[x.Tag].Any(y=>y.Parent==x.Parent&&y.Blocking==x.Blocking&&y.Label==x.Label))
            .Skip(scope.OptionOffset).Take(13).ToList();
        scope.Options=stable.Take(12).ToList();
        scope.OptionsUntil=clock.ElapsedMilliseconds+30000;
        var windows=scope.Options.Select((w,i)=>new{number=scope.OptionOffset+i+1,label=w.Label,parent=w.Parent,blocking=w.Blocking}).ToArray();
        emit(new{kind="flow-scene-reply",lease=scope.Id,id=request,status="ok",picture=new{windows,page,limited=stable.Count>12}});
        notice.Text=windows.Length==0?"未读到稳定的新窗口。":"第 "+page+" 页有 "+windows.Length+" 个候选。30 秒内点「接入弹窗 / 返回」，选带编号的新窗口。切换后须重新共享。";
    }
    void LinkDialog(){
        if(!CanStart(false))return;
        InvalidatePlan("正在核对父子窗口，旧预演已撤销。");
        try{
            var slots=CurrentWindows();var options=new List<Association>();var all=Surface.List();
            var scope=sharedScene;
            if(scope!=null&&scope.Options!=null&&ValidScene(scope)&&clock.ElapsedMilliseconds<scope.OptionsUntil){
                string free=FlowLimits.Letters.Skip(1).Select(c=>c.ToString()).FirstOrDefault(key=>!slots.ContainsKey(key));
                int number=scope.OptionOffset;
                foreach(var item in scope.Options){
                    number++;string key=item.Parent??free;
                    if(key==null||slots.Values.Any(x=>x.SameHandle(item.App)))continue;
                    try{
                        if(!item.App.EnabledNow||Surface.SceneMark(scope.Salt,item.App.Tie())!=item.Tag)continue;
                        options.Add(new Association{Fresh=true,Slot=key,Before=item.Parent==null?null:slots[key],After=item.App,
                            Description="新窗口 "+number+(item.Parent==null?" · 加到空位":" · 接入从属窗口")});
                    }catch(InvalidOperationException){}
                }
            }
            foreach(var pair in slots){
                string key=pair.Key;var app=pair.Value;var prior=ParentFor(key);
                try{
                var previous=SavedParent(key,app,slots);
                if(previous!=null)options.Add(previous);
                    if(app.Closed)continue;
                    app.Pin();
                    foreach(var child in all.Where(w=>w.IsOwnedBy(app)&&w.EnabledNow&&!slots.Values.Any(a=>a.SameHandle(w)))){
                        child.Pin();options.Add(new Association{Slot=key,Before=app,After=child,Description=app.EnabledNow?"进入从属窗口":"进入阻塞父窗的弹窗"});
                    }
                AddNested(key,app,all,slots,options);
                    var parent=app.VisibleParent();
                    if(prior==null&&parent!=null&&parent.EnabledNow&&!slots.Values.Any(a=>a.SameHandle(parent))){
                        parent.Pin();options.Add(new Association{Slot=key,Before=app,After=parent,Return=true,Description="返回拥有者窗口"});
                    }
                }catch(InvalidOperationException){}catch(ArgumentException){}catch(System.ComponentModel.Win32Exception){}
                finally{options.Add(new Association{Slot=key,Before=app,Description="刷新并重选此槽位…"});}
            }
            if(options.Count==0){notice.Text="未找到同进程直接从属窗口。请打开弹窗，或先关闭弹窗再返回父窗口。";return;}
            int rev=revision;Association choice;
            using(var dlg=new SceneDialog{Text="Pulse · 切换关联窗口",Font=Font,ClientSize=new Size(655,320),StartPosition=FormStartPosition.CenterParent,FormBorderStyle=FormBorderStyle.FixedDialog,MinimizeBox=false,MaximizeBox=false}){
                var intro=new Label{Text="带编号的新窗口可加入空位；从属弹窗替换父窗，按可见从属链逐层核对。切换将结束共享，重读后须重新授权。",AutoSize=false};intro.SetBounds(18,14,610,52);
                var rows=new ListBox{HorizontalScrollbar=true,IntegralHeight=false,AccessibleName="可切换的关联窗口"};rows.SetBounds(18,68,618,180);rows.Items.AddRange(options.ToArray());
                var ok=new Button{Text="切换并读取",DialogResult=DialogResult.OK,Enabled=false};ok.SetBounds(492,264,144,36);
                var back=new Button{Text="取消",DialogResult=DialogResult.Cancel};back.SetBounds(374,264,105,36);dlg.CancelButton=back;
                rows.SelectedIndexChanged+=(s,e)=>{var a=rows.SelectedItem as Association;ok.Enabled=a!=null;ok.Text=a!=null&&a.After==null?"重选此槽":"切换并读取";};
                dlg.Controls.AddRange(new Control[]{intro,rows,back,ok});detail=dlg;
                try{if(dlg.ShowDialog(this)!=DialogResult.OK||!Current(rev))return;choice=rows.SelectedItem as Association;}
                finally{FinishDialog(dlg);}
            }
            if(choice!=null)DisplaySlot(choice.Slot);
            if(choice!=null&&choice.Fresh){
                var check=CurrentWindows();Surface original;check.TryGetValue(choice.Slot,out original);
                if(!ValidScene(scope)||clock.ElapsedMilliseconds>=scope.OptionsUntil||original!=choice.Before||
                   !choice.After.EnabledNow||check.Values.Any(x=>x.SameHandle(choice.After))||
                   original!=null&&!choice.After.IsOwnedBy(original))throw new InvalidOperationException("候选过期或窗口已变，请重新查找。");
                var picker=Slots[FlowLimits.Letters.IndexOf(choice.Slot,StringComparison.Ordinal)];movingWindow=true;
                try{picker.Items.Add(choice.After);picker.SelectedItem=choice.After;}finally{movingWindow=false;}
                if(original!=null)ChangeParent(choice.Slot,original,false);else parents.Remove(choice.Slot);
                RefreshBankTitles();ReadControls();return;
            }
            if(choice==null||choice.Before!=CurrentWindows()[choice.Slot])throw new InvalidOperationException("窗口已更换。");
            if(choice.After==null){PickAgain(choice.Slot,Surface.List());return;}
            if(!choice.After.EnabledNow)throw new InvalidOperationException("目标窗口已失效。");
            if(choice.Path!=null)RecheckNested(choice,CurrentWindows());
            else if(choice.Remembered){
                var saved=SavedParent(choice.Slot,choice.Before,CurrentWindows());
                if(saved==null||saved.After!=choice.After||saved.Pop!=choice.Pop)throw new InvalidOperationException("原父窗口路径已失效，请重新选择。");
            }
            else if(choice.Return?!choice.Before.IsOwnedBy(choice.After):!choice.After.IsOwnedBy(choice.Before))throw new InvalidOperationException("从属关系已变化，未切换。");
            var box=Slots[FlowLimits.Letters.IndexOf(choice.Slot,StringComparison.Ordinal)];movingWindow=true;
            try{box.Items.Add(choice.After);box.SelectedItem=choice.After;}finally{movingWindow=false;}
            if(choice.Path!=null){foreach(var parent in choice.Path)ChangeParent(choice.Slot,parent,false);}
            else if(choice.Remembered){for(int n=0;n<choice.Pop;n++)ChangeParent(choice.Slot,choice.Before,true);}
            else ChangeParent(choice.Slot,choice.Before,choice.Return);
            RefreshBankTitles();ReadControls();
        }catch(Exception e){notice.Text=Reason(e);}
    }
}
