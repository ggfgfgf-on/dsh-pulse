using System;
using System.Collections.Generic;
using System.Linq;
using System.Diagnostics;
using System.Windows.Automation;

sealed partial class Surface {
    internal sealed class FlowWindow {
        internal readonly Surface App;
        internal bool IsInbox {get{return App.title=="Pulse · 本机待办收件箱";}}
        internal readonly string Slot;
        internal readonly List<Target> Targets;
        readonly long started;
        internal readonly ListArea Area;
        internal readonly ColumnScope Columns;
        internal readonly bool ColumnSet;
        readonly string family;
        readonly bool includeLater;
        internal FlowWindow(Surface app,string slot,ListArea area=null,bool waitForButtons=false,ColumnScope columns=null,bool columnSet=false){
            Columns=columns;ColumnSet=columnSet||columns!=null;
            includeLater=waitForButtons;Area=area;App=app;Slot=slot;app.Pin();family=app.Tie();started=Birth(app);Targets=Fresh();
            if(Targets.Count==0)throw new InvalidOperationException(slot+" 窗口没有可用控件。");
        }
        internal List<Target> Fresh(){
            if(App.Tie()!=family||Birth(App)!=started)throw new InvalidOperationException(Slot+" 窗口或拥有者已改变，请重新选择。");
            var rows=Columns!=null?App.ReadColumns(Columns):Area==null?App.ReadControls(true,includeLater):App.ReadSlice(Area);
            if(Columns==null&&Area==null&&rows.Any(r=>String.IsNullOrEmpty(r.Key)||r.Key.StartsWith("/",StringComparison.Ordinal)))
                throw new InvalidOperationException(Slot+" 控件没有运行标识，请重新读取。");
            if(Columns==null&&Area==null&&rows.Select(r=>r.Key.Split('/')[0]).Distinct().Count()!=rows.Count)
                throw new InvalidOperationException(Slot+" 控件运行标识重复，不能按位置猜测目标。");
            SealRows(rows,Area==null?"window":Area.Key);
            IdentifyPeers(rows);
            if(rows.Count>=(Area==null&&Columns==null?100:48) || rows.Select(x=>x.Key).Distinct().Count()!=rows.Count)
                throw new InvalidOperationException(Slot+" 控件过多或身份重复，请缩小窗口范围。");
            if(App.Tie()!=family)throw new InvalidOperationException("读取期间窗口发生变化。");
            return rows;
        }
        internal string QueueBinding {get{return family+"/"+(Columns==null?"recipient":"source/"+Columns.Table);}}
        internal string Binding {get{return family+"/"+(Columns!=null?"grid/"+Columns.Signature:ColumnSet?"grid-target":Area==null?"window":"list/"+Area.Key);}}
        internal string Identity(Target target){return family+"/"+target.Key+"/"+target.Op+"/"+target.Label;}
        internal Target Locate(Target expected,List<Target> rows,bool future=false){
            var r=rows.SingleOrDefault(x=>x.Key==expected.Key && x.Op==expected.Op && x.Label==expected.Label);
            if(r==null || r.Node.Current.IsOffscreen || (!r.Node.Current.IsEnabled&&!(future&&expected.InitiallyDisabled&&r.Op=="press")) || r.Node.Current.IsPassword)
                throw new InvalidOperationException(Slot+expected.Id+" 已换件、隐藏或不可用，请重读。");
            return r;
        }
    }
}

// Target numbers are labels for one snapshot, never selectors for a subsequent read.
sealed partial class FlowField {
    internal Surface.FlowWindow Window;
    internal Surface.Target Item;
    internal string Key {get{return Window.Slot+Item.Id;}}
    string Hint {get{return (Item.InitiallyDisabled?"（初读未启用）":"")+(String.IsNullOrEmpty(Item.Detail)?"":"（"+Item.Detail+"）");}}
    internal string Caption {get{return Key+" · "+Item.Label+Hint;}}
    internal string Role {get{return Item.InvokeRole!=null?"可调用控件":Column?"表格列":ControlState.Label(Item.Op);}}
    internal string RoleKey {get{return Window.Slot+" / "+Item.Op+" / "+Item.Label;}}
    internal bool InboxRegistration {get{return Window.IsInbox&&Item.Op=="press"&&Item.Label=="登记待办";}}
    public override string ToString(){return Key+" · "+Role+" · "+Item.Label+Hint;}
    internal Surface.Target Resolve(){return Window.Locate(Item,Window.Fresh());}
    internal static ValuePattern Edit(Surface.Target row){
        var pattern=(ValuePattern)row.Node.GetCurrentPattern(ValuePattern.Pattern);
        if(row.Op!="fill"||pattern.Current.IsReadOnly||row.Node.Current.IsPassword)throw new InvalidOperationException("输入框不允许填写。");
        return pattern;
    }
    internal static string Read(Surface.Target row){
        if(row.Op=="cell")return Surface.ReadColumnText(row);
        if(ControlState.Supported(row.Op))return ControlState.Read(row);
        if(row.Op=="fill"){
            string v=Edit(row).Current.Value;
            if(v==null||v.Length>160||v.Any(c=>Char.IsControl(c)||c==0x2028||c==0x2029))throw new InvalidOperationException("只支持 160 字以内的单行文本。");
            return v;
        }
        if(row.Op=="scroll"){
            var v=((ScrollPattern)row.Node.GetCurrentPattern(ScrollPattern.Pattern)).Current.VerticalScrollPercent;
            if(!(v>=0&&v<=100))throw new InvalidOperationException("滚动位置不可读。");
            return v.ToString("R",System.Globalization.CultureInfo.InvariantCulture);
        }
        return "";
    }
}

sealed class FlowStep {
    internal FlowField Dest,From;
    internal string Value,Before,After;
    internal string Bridge;
    internal bool NewWebPage;
    internal bool FromRow {get{return From!=null&&From.ListRow;}}
    internal bool FromColumn {get{return From!=null&&From.Column;}}
    internal bool NativeSource {get{return FromRow||FromColumn;}}
    internal string StoredBridge {get{return NewWebPage?"web-next":Bridge;}}
    internal string StoredRole {get{return Bridge==null?Dest.RoleKey:Dest.Window.Slot+" / "+StoredBridge+" / "+Dest.Item.Label;}}
    internal static string LinkSuffix(string kind){return kind=="web-next"?"<-web:next":kind=="web"?"<-web":kind=="receipt"?"!receipt":kind=="save"?"!save":"";}
    internal static string LinkCaption(string kind){return kind=="web-next"?"换页取网页行":kind=="web"?"取网页行":kind=="receipt"?"业务核验":kind=="save"?"打开另存为":"";}
    internal string Op {get{return Dest.Item.Op;}}
    internal string Action {get{
        if(FromColumn)return "取列 "+From.Key;
        if(FromRow)return "取列表行 "+From.Key;
        if(NewWebPage)return "取网页行（新段）";
        if(Bridge!=null)return LinkCaption(StoredBridge);
        if(Op=="toggle")return Value=="on"?"勾选":"取消勾选";
        if(Op=="range")return "设置数值";
        if(Op=="branch")return Value=="expand"?"展开":"收起";
        if(ControlState.Choice(Op))return "选中"+Dest.Role;
        return Op=="press"?"仅点击":Op=="scroll"?(Value=="up"?"上翻":"下翻"):From==null?"填写":"转填 "+From.Key;
    }}
    internal string Predicted {get{return ControlState.Display(Op,After);}}
    internal string Preview {get{return Dest.Caption+"  ·  "+(From==null?Action:(FromColumn?"取列自 ":FromRow?"取行名自 ":"转填自 ")+From.Caption)+(After==null?"":"  ·  原值「"+ControlState.Display(Op,Before)+"」 → 「"+Predicted+"」");}}
    internal string Script {get{return Dest.Key+(Bridge!=null?LinkSuffix(StoredBridge):Op=="press"?"!":Op!="fill"?" "+Value:From==null?"="+Value:(FromColumn?"<-cell:":FromRow?"<-row:":"<-")+From.Key);}}
    internal static FlowStep Parse(string line,List<FlowField> fields){
        var column=System.Text.RegularExpressions.Regex.Match(line,@"\A([A-Z][1-9][0-9]?)<-cell:([A-Z][1-9][0-9]?)\z");
        if(column.Success){
            var to=fields.SingleOrDefault(f=>f.Key==column.Groups[1].Value&&f.Item.Op=="fill"&&f.Window.ColumnSet);
            var from=fields.SingleOrDefault(f=>f.Key==column.Groups[2].Value&&f.Column);
            if(to==null||from==null||to.Window.Slot==from.Window.Slot)
                throw new ArgumentException("请先按列转填，核对来源列和另一窗口的输入框。");
            return new FlowStep{Dest=to,From=from,Value=""};
        }
        var rowRead=System.Text.RegularExpressions.Regex.Match(line,@"\A([A-Z][1-9][0-9]?)<-row:([A-Z][1-9][0-9]?)\z");
        if(rowRead.Success){
            var to=fields.SingleOrDefault(f=>f.Key==rowRead.Groups[1].Value&&f.Item.Op=="fill");
            var from=fields.SingleOrDefault(f=>f.Key==rowRead.Groups[2].Value&&f.ListRow);
            if(to==null||from==null||to.Window.Slot==from.Window.Slot)
                throw new ArgumentException("取列表行需要可见行和另一窗口的输入框。请点「浏览列表」并勾选同时读取其他窗口。");
            return new FlowStep{Dest=to,From=from,Value=""};
        }
        var endpoint=System.Text.RegularExpressions.Regex.Match(line,@"\A[A-Z][1-9][0-9]?(?:<-web(?::next)?|!receipt|!save)\z");
        if(endpoint.Success){
            int cut=line.IndexOfAny(new[]{'<','!'});string suffix=line.Substring(cut);
            var field=fields.SingleOrDefault(f=>f.Key==line.Substring(0,cut));
            string kind=suffix.StartsWith("<-web",StringComparison.Ordinal)?"web":suffix.Substring(1);
            if(field==null||field.Item.InvokeRole!=null||field.Item.Op!=(kind=="web"?"fill":"press"))throw new ArgumentException("交接动作与目标类型不符，请核对编号。");
            return new FlowStep{Bridge=kind,NewWebPage=suffix=="<-web:next",Dest=field,Value=""};
        }
        var m=System.Text.RegularExpressions.Regex.Match(line,@"\A([A-Z][1-9][0-9]?)(?:=(.+)|<-([A-Z][1-9][0-9]?)| (up|down)|(!)| (on|off|select|expand|collapse|set -?[0-9]{1,9}(?:[.][0-9]{1,6})?))\z");
        if(!m.Success||line.Length>166||line.Any(c=>Char.IsControl(c)||c==0x2028||c==0x2029))throw new ArgumentException("步骤格式：A1=文本、B2<-A1、A3 on/off、A4 select、A5 expand/collapse、B5 set 40、A6 down 或 A7!。");
        var d=fields.SingleOrDefault(f=>f.Key==m.Groups[1].Value);
        if(d==null)throw new ArgumentException("找不到这个控件，请重新读取。");
        var step=new FlowStep{Dest=d,Value=m.Groups[2].Value};
        string op=m.Groups[5].Success?"press":m.Groups[4].Success?"scroll":"fill";
        if(m.Groups[6].Success){
            step.Value=m.Groups[6].Value;
            if(step.Value=="select"){if(!ControlState.Choice(d.Item.Op))throw new ArgumentException("请选择单选项、标签页或列表项。");op=d.Item.Op;}
            else if(step.Value=="expand"||step.Value=="collapse")op="branch";
            else op=step.Value.StartsWith("set ",StringComparison.Ordinal)?"range":"toggle";
        }
        if(d.Item.Op!=op)throw new ArgumentException(d.Key+" 不支持这个操作。");
        if(d.InboxRegistration)throw new ArgumentException("本机待办只接受「业务核验」，请用 !receipt 而不是普通点击。");
        if(op=="press"&&d.Item.InitiallyDisabled)throw new ArgumentException("初读未启用的按钮仅可作为核验或另存末步。普通点击请等启用后重新读取。");
        if(op=="scroll")step.Value=m.Groups[4].Value;
        if(m.Groups[3].Success){
            step.From=fields.SingleOrDefault(f=>f.Key==m.Groups[3].Value&&f.Item.Op=="fill");
            if(step.From==null||step.From==d)throw new ArgumentException("转填需要另一个输入框。");
        }else if(op=="fill"&&(String.IsNullOrWhiteSpace(step.Value)||step.Value!=step.Value.Trim()||step.Value.Length>160))
            throw new ArgumentException("填写内容须为 1–160 个字符，首尾不留空格。");
        return step;
    }
}

sealed partial class FlowPlan {
    internal readonly List<FlowStep> Steps=new List<FlowStep>();
    internal readonly Dictionary<FlowField,string> Expected=new Dictionary<FlowField,string>();
    readonly Stopwatch age=Stopwatch.StartNew();
    internal readonly string RunId=Guid.NewGuid().ToString("N");
    internal int Index;
    internal bool Dispatched,PageChanged;
    internal bool Persist;internal string ResumeRef;
    internal FlowStore.BusinessEntry Linked;internal string WebRow;
    internal readonly string[] NextPage;
    internal int[] DisplayNumbers;
    internal int[] TailNumbers(int from){return DisplayNumbers==null?null:DisplayNumbers.Skip(from).ToArray();}
    internal readonly Surface.FlowWindow[] Windows;
    internal readonly SelectedPage page;
    internal long SecondsLeft {get{return Math.Max(0,(60000-age.ElapsedMilliseconds+999)/1000);}}
    internal bool Expired {get{return age.ElapsedMilliseconds>=60000||Input!=null&&!Input.Fresh();}}
    internal FlowStep Current {get{return Steps[Index];}}
    bool CanWait(FlowField field){
        if(!field.Item.InitiallyDisabled||Index>=Steps.Count-1)return false;
        var end=Steps[Steps.Count-1];return field==end.Dest&&(end.Bridge=="receipt"||end.Bridge=="save");
    }
    internal FlowPlan(IEnumerable<string> lines,List<FlowField> fields,Func<bool> valid,SelectedPage bound=null,string[] later=null,WebInput[] inputs=null,FlowStore.Carry[] guards=null){
        Inputs=inputs??new WebInput[0];Guards=guards??new FlowStore.Carry[0];
        Windows=fields.Select(f=>f.Window).Distinct().OrderBy(w=>w.Slot).ToArray();
        page=bound;NextPage=later==null?new string[0]:later.ToArray();
        if(!valid())throw new OperationCanceledException();
        if(page!=null)page.Verify();
        foreach(var line in lines){
            var step=FlowStep.Parse(line,fields);
            if((step.Bridge=="web")!=(Steps.Count<Inputs.Length))throw new ArgumentException("请把所有取网页行操作连续放在本段开头。");
            if(step.Bridge=="web"&&Steps.Any(s=>s.Dest==step.Dest))throw new ArgumentException("每个网页来源需要不同目标，请先检查清单。");
            if(Steps.Count>=FlowLimits.Steps||Steps.Any(s=>s.Op=="branch"||s.Op=="press"||s.Op=="scroll"||s.Op=="tab"))throw new ArgumentException("滚动和标签切换后请使用「下一页：」。按钮放末尾，最多 48 步。");
            Steps.Add(step);
        }
        if(Steps.Count==0)throw new ArgumentException("请先添加步骤。");
        if(Steps.Any(s=>s.Op=="branch"||s.Dest.Item.InvokeRole!=null)&&(Steps.Count!=1||NextPage.Length>0))
            throw new ArgumentException("菜单、链接或展开操作可能改变界面。请单独核对这一步，完成后重读。");
        if(Windows.Any(w=>w.ColumnSet)){
            var transfers=Steps.TakeWhile(s=>s.FromColumn).ToArray();
            if(Windows.Count(w=>w.Columns!=null)!=1||Steps.Skip(transfers.Length).Any(s=>s.FromColumn)||NextPage.Length!=0||
                Steps.Any(s=>s.Op=="tab"||s.Op=="scroll"||s.Bridge=="web"))
                throw new ArgumentException("按列转填需放在清单开头，同一行内完成。换页或滚动请另建任务。");
            if(transfers.Select(s=>s.Dest).Distinct().Count()!=transfers.Length||transfers.Select(s=>s.From).Distinct().Count()!=transfers.Length)
                throw new ArgumentException("同一批来源列与接收框须一一对应，请去掉重复项。");
        }
        if(Inputs.Length>Steps.Count)throw new ArgumentException("网页行数与目标数不符。");
        var involved=Steps.SelectMany(s=>new[]{s.Dest,s.From}).Where(x=>x!=null).Distinct();
        foreach(var group in involved.GroupBy(f=>f.Window)){
            var rows=group.Key.Fresh();
            foreach(var f in group)Expected[f]=FlowField.Read(f.Window.Locate(f.Item,rows,CanWait(f)));
        }
        AttachGuards(fields);
        var forecast=new Dictionary<FlowField,string>(Expected);
        int sourceIndex=0;
        foreach(var s in Steps){
            s.Before=forecast[s.Dest];
            if(ControlState.Supported(s.Op)){
                s.After=ControlState.Predict(s);ControlState.UpdateExpected(forecast,s);continue;
            }
            if(s.Op!="fill")continue;
            s.After=s.Bridge=="web"?Inputs[sourceIndex++].Text:s.From==null?s.Value:s.FromRow?s.From.Item.Label:forecast[s.From];
            if(String.IsNullOrWhiteSpace(s.After))throw new ArgumentException("转填来源为空，请核对原始字段。");
            forecast[s.Dest]=s.After;
        }
        Check(valid);
    }
    internal void Check(Func<bool> valid){
        foreach(var w in Windows)if(!w.App.EnabledNow)throw new InvalidOperationException(w.Slot+" 窗口被阻塞，请重新选定窗口或接入弹窗。");
        if(page!=null)page.Verify();
        if(Expired||!valid())throw new OperationCanceledException();
        foreach(var g in Expected.Keys.GroupBy(f=>f.Window)){
            var rows=g.Key.Fresh();
            foreach(var f in g){
                if(FlowField.Read(g.Key.Locate(f.Item,rows,CanWait(f)))!=Expected[f])
                    throw new InvalidOperationException(f.Key+(Steps.Skip(Index).Any(s=>s.From==f)?" 转填来源":" 目标原值")+"偏离预演，后续步骤已取消。");
            }
        }
        if(page!=null)page.Verify();
        if(Expired||!valid())throw new OperationCanceledException();
    }
    internal string Execute(Func<bool> valid,bool background,bool continuous,Action opening=null){
        if(Dispatched||PageChanged)throw new InvalidOperationException("上一步或当前页面待核对。");
        var step=Current;var field=step.Dest;
        if(step.FromColumn&&background)throw new InvalidOperationException("按列转填须在面板逐步或按同一行确认。");
        if(step.FromRow&&(background||continuous))throw new InvalidOperationException("取列表行仅支持逐步确认，请先核对行名和接收框。");
        if((step.Bridge=="save")!=(opening!=null))throw new InvalidOperationException("另存步骤需单独核对原弹窗。");
        if(step.Bridge!=null&&(!LinkArmed||background||continuous||step.Bridge=="receipt"&&(Linked==null||ReceiptButton==null)||step.Bridge=="web"&&Input==null))
            throw new InvalidOperationException("交接步骤需要在面板单独确认并重新核对来源。");
        if(continuous&&(step.Op=="branch"||step.Op!="fill"&&!ControlState.Supported(step.Op)))throw new InvalidOperationException("当前动作必须单独确认。");
        Check(valid);
        if(CheckScene!=null)CheckScene(()=>!Expired&&valid());
        if(background&&step.Op!="fill")throw new InvalidOperationException("后台和流式只接受文本填写。");
        if(step.After!=null&&step.Before==step.After){
            if(GroupReadBack!=null)GroupReadBack(step,()=>!Expired&&valid());
            var skipped=FlowStore.Prepare(this,step);
            if(step.Op=="tab"&&NextPage.Length>0)FlowStore.SetLanding(skipped,field,step.After);
            FlowStore.Finish(skipped,"skipped");ResumeRef=FlowStore.Ref(skipped);
            Guards=skipped.DuringCall??new FlowStore.Carry[0];
            if(step.Op=="tab"&&NextPage.Length>0)PageChanged=true;
            Index++;return "原值已相符，跳过";
        }
        Func<bool> live=()=>!Expired&&valid();
        var row=field.Resolve();
        if(FlowField.Read(row)!=step.Before||!live())throw new OperationCanceledException();
        var ticket=FlowStore.Prepare(this,step);
        try{
            var nextGuards=ticket.DuringCall;
            Check(valid);if(CheckScene!=null)CheckScene(live);row=field.Resolve();
            if(ControlState.Supported(step.Op)){
                var apply=ControlState.Prepare(row,step);
                if(!live())throw new OperationCanceledException();
                Dispatched=true;apply();ControlState.UpdateExpected(Expected,step);
            }else if(step.Op=="fill"){
                var edit=FlowField.Edit(row);
                if(edit.Current.Value!=step.Before||!live())throw new OperationCanceledException();
                if(step.From!=null){
                    var source=step.From.Resolve();
                    if(step.FromRow){
                        if(source.Node.Current.Name.Trim()!=step.After||FlowField.Read(source)!=Expected[step.From])
                            throw new InvalidOperationException("来源行或列表选择已变化，未填写。请重新读取。");
                    }else if(FlowField.Read(source)!=step.After)throw new OperationCanceledException();
                    row=field.Resolve();edit=FlowField.Edit(row);
                    if(edit.Current.Value!=step.Before||!live())throw new OperationCanceledException();
                }
                Dispatched=true;Guards=nextGuards;edit.SetValue(step.After);Expected[field]=step.After;
            }else if(step.Op=="scroll"){
                var scroll=(ScrollPattern)row.Node.GetCurrentPattern(ScrollPattern.Pattern);
                if(FlowField.Read(row)!=step.Before||!live())throw new OperationCanceledException();
                Dispatched=true;scroll.Scroll(ScrollAmount.NoAmount,step.Value=="up"?ScrollAmount.LargeDecrement:ScrollAmount.LargeIncrement);
                System.Threading.Thread.Sleep(110);
                var after=FlowField.Read(field.Resolve());
                var ci=System.Globalization.CultureInfo.InvariantCulture;
                double delta=Double.Parse(after,ci)-Double.Parse(step.Before,ci);
                if((step.Value=="up"?-delta:delta)<0.001)throw new InvalidOperationException("未读到预期方向的滚动。");
                Expected[field]=after;step.After=after;PageChanged=true;
            }else{
                if(NeedsFileComparison){
                    if(FileComparison==null||step.Bridge!=null||SceneRequest==null)throw new InvalidOperationException("原文件核对缺失。");
                    FileComparison.Check(live);
                }
                if(step.Bridge=="save")FlowDesk.CheckLauncher(field,row);
                if(step.Bridge=="receipt"&&row.Node.Current.AutomationId!=ReceiptButton)throw new InvalidOperationException("业务按钮的原生标识已改变。");
                var button=(InvokePattern)row.Node.GetCurrentPattern(InvokePattern.Pattern);
                if(!live())throw new OperationCanceledException();
                if(Linked!=null){
                    FlowStore.ReserveOperation(Linked);
                    if(Linked.Issuer=="local-inbox"){FlowStore.Finish(ticket,"pending");ResumeRef=FlowStore.Ref(ticket);}
                    if(!live())throw new OperationCanceledException();
                }
                Dispatched=true;
                if(opening!=null){
                    opening();button.Invoke();
                    return "打开按钮调用已返回，待核对原弹窗";
                }
                button.Invoke();
                if(Linked!=null)Linked.Dispatch="returned";
                FlowStore.Finish(ticket,"dispatched");ResumeRef=FlowStore.Ref(ticket);
                return "按钮已派发，未确认应用结果";
            }
            if(step.Op=="branch"){
                var elapsed=Stopwatch.StartNew();int consecutive=0;
                while(live()&&elapsed.ElapsedMilliseconds<1200&&consecutive<2){
                    System.Threading.Thread.Sleep(75);
                    consecutive=FlowField.Read(field.Resolve())==step.After?consecutive+1:0;
                }
                if(consecutive<2||!live())throw new InvalidOperationException("未能连续确认展开状态，已暂停。请检查原应用。");
            }
            if(step.Op=="tab"){
                PageChanged=true;
                var elapsed=Stopwatch.StartNew();bool matched=false;
                while(live()&&elapsed.ElapsedMilliseconds<900){
                    if(FlowField.Read(field.Resolve())==step.After){matched=true;break;}
                    System.Threading.Thread.Sleep(55);
                }
                if(!matched||!live()||elapsed.ElapsedMilliseconds>=900)throw new InvalidOperationException("应用未及时确认标签切换，请核对上次操作。");
            }else if(step.Op=="scroll"){
                if(!live()||FlowField.Read(field.Resolve())!=step.After||!live())throw new InvalidOperationException("列表仍在滚动，请核对原窗口。");
            }else Check(valid);
            if(GroupReadBack!=null)GroupReadBack(step,live);
            if(PageChanged&&ticket.Rest!=null)FlowStore.SetLanding(ticket,field,step.After);
            FlowStore.Finish(ticket,"matched");ResumeRef=FlowStore.Ref(ticket);Dispatched=false;Index++;
            return "已回读相符";
        }catch{
            // An interrupted check before the native call is known not to have written.
            if(!Dispatched){
                FlowStore.ReleaseUnsent(Linked);
                ticket.Rest=FlowStore.Tail(this,Index);ticket.Guards=ticket.Rest==null?null:Guards;ticket.AnchorKey=ticket.AnchorValue=null;
                ticket.OriginalNumbers=ticket.Rest==null?null:TailNumbers(Index);
                FlowStore.SealWebTail(ticket,this,Index);
                if(page!=null&&Persist)page.Seal(ticket);
                FlowStore.Finish(ticket,"unsent");ResumeRef=FlowStore.Ref(ticket);
            }
            throw;
        }
    }
}
