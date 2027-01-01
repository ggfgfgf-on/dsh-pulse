using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
using System.Linq;
using System.Text.RegularExpressions;
using Map = System.Collections.Generic.Dictionary<string,object>;

// Parse the closed instruction set once, including unreachable branches. No host
// objects, script evaluation, unbounded recursion or computed input permissions.
sealed partial class ProgramMachine {
    internal sealed class Fault : Exception {
        internal readonly string Code;
        internal Fault(string code):base(code){Code=code;}
    }
    internal readonly CanvasPixels Seed;
    internal readonly Dictionary<string,Rectangle> Zones=new Dictionary<string,Rectangle>();
    internal readonly List<string> Rights=new List<string>();
    internal readonly Dictionary<string,string> Sensors=new Dictionary<string,string>();
    internal readonly HashSet<string> Targets=new HashSet<string>();
    // Same domain as Finite and the host schema. These are representation
    // bounds, never a grant to keep a source open or send an input.
    internal const int ProgramNumber=1000000000;
    internal readonly int Millis,Limit,Tick,Gap;
    internal readonly int ApprovedMillis;
    long actionReserve;
    internal readonly string Anchor,Profile,Guard;
    internal readonly string[] Veto=new string[0];
    readonly Dictionary<string,int> goals=new Dictionary<string,int>();
    internal readonly int Settle;internal readonly string FinishLabel;readonly Node endCheck,entryCheck;internal readonly string EntryLabel;
    internal int Decibels;
    readonly Dictionary<string,Probe> probes=new Dictionary<string,Probe>();
    readonly Dictionary<string,Node[]> functions=new Dictionary<string,Node[]>();
    readonly List<KeyValuePair<string,Node[]>> events=new List<KeyValuePair<string,Node[]>>();
    readonly HashSet<string> names=new HashSet<string>();
    readonly Dictionary<string,double> values=new Dictionary<string,double>();
    readonly Dictionary<string,List<double>> lists=new Dictionary<string,List<double>>();
    readonly Node[] main;
    int nodes,terms;internal string Location="schema";
    static readonly string[] Gestures={"tap","move","drag","wheelUp","wheelDown","ArrowLeft","ArrowRight","ArrowUp","ArrowDown","PageUp","PageDown","Home","End","Space","Ctrl+A","Ctrl+Home","Ctrl+End"};
    static readonly string[] Builtins={"ms","frames","sent","seen","gap","cost","coincide","skew"};
    static readonly string[] Fields={"rise","fall","stable","still","settled","age","ratio","x","y","dx","dy","r","g","b","count","lost","segment","vx","vy","confidence","missMs","locked","margin","reacquired","recent","changes","visibleMs","sinceSeen","jitter","streak"};
    static void Need(bool ok,string code="syntax"){if(!ok)throw new Fault(code);}
    static string Id(object x){var s=x as string;Need(s!=null&&Regex.IsMatch(s,@"\A[A-Za-z][A-Za-z0-9_]{0,23}\z"),"name");return s;}
    static Map ObjectMap(object x){Need(x is Map);return (Map)x;}
    static Map Optional(Map m,string k){return m.ContainsKey(k)?ObjectMap(m[k]):new Map();}
    static object[] ListOf(object x){var a=x as IList;Need(a!=null);return a.Cast<object>().ToArray();}
    static int Int(object x,int min,int max){Need(x is int&&(int)x>=min&&(int)x<=max,"range");return (int)x;}
    static int Bound(Map m,string k,int min,int max,int fallback){return m.ContainsKey(k)?Int(m[k],min,max):fallback;}
    static double Num(object n){Need(n is int||n is decimal||n is double||n is long,"number");return Finite(Convert.ToDouble(n,CultureInfo.InvariantCulture));}
    static double Finite(double n){Need(!Double.IsNaN(n)&&Math.Abs(n)<=1e9,"arithmetic");return n;}
    string Zone(object n){var k=Id(n);Need(Zones.ContainsKey(k),"zone");return k;}
    string Variable(object x){var n=Id(x);Need(!Builtins.Contains(n)&&!probes.ContainsKey(n),"reserved");names.Add(n);Need(names.Count<=48,"memory");return n;}
    internal ProgramMachine(CanvasPixels seed,Map raw,Map memory=null){
        Seed=seed;
        Need(raw.Keys.All(k=>new[]{"ms","limit","tick","gap","zones","anchor","watch","fn","on","code","init","profile","strategy","compare","sync","capture","proof","guard","entry","finish","veto","also"}.Contains(k)),"unknown-field");
        Strategy=raw.ContainsKey("strategy")?Id(raw["strategy"]):"auto";
        Need(new[]{"auto","react","track","standard","strict","monitor"}.Contains(Strategy),"strategy");
        Profile=raw.ContainsKey("profile")?Id(raw["profile"]):Strategy=="react"?"fast":Strategy=="track"||Strategy=="monitor"?"auto":"balanced";
        Need(new[]{"auto","fast","balanced","quiet"}.Contains(Profile),"profile");
        CaptureMode=raw.ContainsKey("capture")?Id(raw["capture"]):(Profile=="fast"||Profile=="auto")?"auto":"print";
        Need(new[]{"auto","graphics","print","isolated"}.Contains(CaptureMode),"capture");
        Millis=Bound(raw,"ms",300,ProgramNumber,10000);Tick=Bound(raw,"tick",8,250,Profile=="quiet"?64:Profile=="fast"?8:16);Gap=Bound(raw,"gap",80,2000,450);
        Limit=Bound(raw,"limit",0,ProgramNumber,0);Need(Tick<Gap,"range");Need(Strategy!="monitor"||Limit==0,"monitor-read-only");
        foreach(var z in Optional(raw,"zones")){
            var p=ListOf(z.Value).Select(a=>Int(a,0,1000)).ToArray();
            Need(p.Length==4&&p[2]>p[0]&&p[3]>p[1]&&Zones.Count<32,"zone");
            var box=Rectangle.FromLTRB(p[0]*seed.Width/1000,p[1]*seed.Height/1000,(p[2]*seed.Width+999)/1000,(p[3]*seed.Height+999)/1000);
            Need(box.Width>=4&&box.Height>=4,"zone");Zones.Add(Id(z.Key),box);
        }
        if(raw.ContainsKey("anchor")){
            Anchor=Zone(raw["anchor"]);var area=Zones[Anchor];int edges=0;
            Need(area.Width>=12&&area.Height>=12&&area.Width*area.Height<=90000,"anchor-size");
            for(int y=area.Top;y<area.Bottom;y++)for(int x=area.Left+1;x<area.Right;x++){int i=y*seed.Width+x;if(CanvasPixels.Gap(seed.ColorData[i],seed.ColorData[i-1])>36)edges++;}
            Need(edges>=Math.Max(12,area.Width*area.Height/200),"anchor-detail");
        }
        foreach(var entry in Optional(raw,"watch")){
            string name=Id(entry.Key);Need(probes.Count<24&&!Builtins.Contains(name),"sensor");
            probes.Add(name,ReadProbe(name,ListOf(entry.Value)));
        }
        if(raw.ContainsKey("sync")){
            var pair=ListOf(raw["sync"]);Need(pair.Length==3,"sync");FirstSignal=Id(pair[0]);SecondSignal=Id(pair[1]);
            PairWindow=Int(pair[2],10,1000);Need(FirstSignal!=SecondSignal&&probes.ContainsKey(FirstSignal)&&probes.ContainsKey(SecondSignal)&&
                probes[FirstSignal].Kind!="pixel"&&probes[SecondSignal].Kind!="pixel","sync");
        }
        Func<string,bool> steady=k=>probes.ContainsKey(k)&&!new[]{"diff","motion","pixel","sound"}.Contains(probes[k].Kind);
        if(raw.ContainsKey("guard")){Guard=Id(raw["guard"]);Need(steady(Guard),"guard");}
        if(raw.ContainsKey("compare"))ConfigureLinks(raw["compare"]);
        if(raw.ContainsKey("entry")){
            var f=ListOf(raw["entry"]);Need(f.Length==4,"entry");var k=Id(f[0]);Need(steady(k),"entry");
            int goal=Int(f[1],0,1),time=Int(f[2],40,Millis),hold=Int(f[3],40,time);
            entryCheck=new Node{At="entry",Name=k,Op="await",Time=time,Hold=hold,A=()=>Value(k)==goal&&probes[k].Why==null?1:0};
            EntryLabel=k+" = "+goal+" · 连续 "+hold+" 毫秒";
        }
        if(raw.ContainsKey("finish")){
            var f=ListOf(raw["finish"]);Need(f.Length==4,"finish");var k=Id(f[0]);Need(steady(k),"finish");
            int goal=Int(f[1],0,1),time=Int(f[2],1,Millis);Settle=Int(f[3],0,time);
            goals.Add(k,goal);
            if(raw.ContainsKey("also")){
                var list=ListOf(raw["also"]);Need(list.Length>0&&list.Length<=5,"finish");
                foreach(var item in list){
                    var pair=ListOf(item);Need(pair.Length==2,"finish");string signal=Id(pair[0]);
                    Need(steady(signal)&&!goals.ContainsKey(signal),"finish");goals.Add(signal,Int(pair[1],0,1));
                }
            }
            endCheck=new Node{At="finish",Op="await",Time=time,Hold=Settle,A=()=>GoalsSatisfied()?1:0};
            FinishLabel=String.Join(" 且 ",goals.Select(g=>g.Key+" = "+g.Value))+" · 连续 "+Settle+" 毫秒";
        }else Need(!raw.ContainsKey("also"),"finish");
        if(raw.ContainsKey("proof")){
            var a=ListOf(raw["proof"]);Need(endCheck!=null&&a.Length==2,"proof");
            ProofCount=Int(a[0],1,5);ProofSpacing=Int(a[1],20,500);
            Need(ProofSpacing<Gap&&ProofSpacing*ProofCount<Millis,"proof");
            FinishLabel+="，再读 "+ProofCount+" 次，每次至少间隔 "+ProofSpacing+" 毫秒";
        }
        if(raw.ContainsKey("veto")){
            Veto=ListOf(raw["veto"]).Select(Id).ToArray();
            Need(Veto.Length>0&&Veto.Length<=6&&Veto.All(k=>probes.ContainsKey(k)&&probes[k].Landmark.IsEmpty&&probes[k].Kind!="pixel"&&k!=Guard&&(!goals.ContainsKey(k)||goals[k]==0)),"veto");
        }
        LoadMemory(Optional(raw,"init"));if(memory!=null)LoadMemory(memory);
        foreach(var n in Builtins)values[n]=0;
        var fn=Optional(raw,"fn");Need(fn.Count<=16,"functions");foreach(var k in fn.Keys)functions.Add(Id(k),null);
        foreach(var e in fn)functions[e.Key]=Block(e.Value,e.Key,0,false);
        foreach(var e in Optional(raw,"on")){
            var bits=e.Key.Split('.');Need(bits.Length==2&&probes.ContainsKey(bits[0])&&(bits[1]=="rise"||bits[1]=="fall"),"event");
            events.Add(new KeyValuePair<string,Node[]>(e.Key,Block(e.Value,e.Key,0,true)));
        }
        Need(raw.ContainsKey("code"));main=Block(raw["code"],"code",0,false);
        Need(routeLabels.Count==0||main.Length==1,"route-spec");
        Need(main.Length>0&&(Rights.Count==0?Limit==0:Limit>0&&Anchor!=null),"scope");
        Need(Rights.Count<=16&&Targets.Count<=12&&!Targets.Contains(Anchor),"scope");
        // Match programBudget(): allow one last committed input and its proof,
        // never an extra trigger window. The entire bound is reviewed up front.
        long closeReads=endCheck==null?0L:endCheck.Time+(ProofCount+1L)*Gap;
        long approved=Millis+(actionReserve==0?0:actionReserve+closeReads);
        Need(approved<=ProgramNumber,"budget");ApprovedMillis=(int)approved;
        PlanFocusChecks();GroupColorProbes();
        Location="start";
    }
    void LoadMemory(Map m){
        foreach(var e in m){var k=Variable(e.Key);values.Remove(k);lists.Remove(k);
            if(e.Value is IList){var l=ListOf(e.Value);Need(l.Length<=96,"memory");lists[k]=l.Select(Num).ToList();}
            else values[k]=Num(e.Value);
        }
        Need(lists.Values.Sum(l=>l.Count)<=256,"memory");
    }
    sealed class Node {internal string At,Op,Name,Other,Dest,Follow,Focus;internal string[] Choices,Routes;internal int Time,Hold,Expected,MaxStep,MinimumFrames,MinHold,Keep,Relock;internal Func<double> RetryIf;internal bool AfterAck;internal Func<double> Pulse;internal Node[] Yes,No;internal Func<double> A,B;}
    Node[] Block(object raw,string path,int depth,bool handler){
        Need(depth<=8,"nesting");var block=new List<Node>();
        foreach(var entry in ListOf(raw)){
            Need(++nodes<=256,"instructions");var a=ListOf(entry);int n=a.Length;Need(n>0&&a[0] is string);
            Location=path+"."+(block.Count+1);var c=new Node{At=Location,Op=(string)a[0]};block.Add(c);
            if(handler)Need(new[]{"set","push","clear","if","halt"}.Contains(c.Op),"handler");
            switch(c.Op){
                case "set":case "push":
                    Need(n==3||c.Op=="push"&&n==4);c.Name=Variable(a[1]);c.A=Expression(a[2],0);
                    if(n==4)c.Keep=Int(a[3],1,96);break;
                case "clear":Need(n==2);c.Name=Variable(a[1]);break;
                case "call":Need(n==2);c.Name=Id(a[1]);Need(functions.ContainsKey(c.Name),"function");break;
                case "if":case "while":
                    Need(n==3||n==4&&c.Op=="if");c.A=Expression(a[1],0);c.Yes=Block(a[2],c.At,depth+1,handler);
                    if(n==4)c.No=Block(a[3],c.At+"e",depth+1,handler);break;
                case "frame":Need(n==1||n==2);if(n==2)c.A=Expression(a[1],0);break;
                case "pursue":
                    Need(path=="code"&&depth==0&&block.Count==1&&n==4,"route-spec");
                    PlanRoute(c,ListOf(a[1]),a[2],a[3]);break;
                case "resolve":
                    Need(n==4||n==5);c.Name=Variable(a[1]);c.Choices=ListOf(a[2]).Select(Id).ToArray();
                    Need(c.Choices.Length>=2&&c.Choices.Length<=6&&c.Choices.Distinct().Count()==c.Choices.Length,"resolve-spec");
                    foreach(var signal in c.Choices)PrepareChoice(signal);
                    c.Time=Int(a[3],1,Millis);c.MinimumFrames=n==5?Int(a[4],2,8):2;break;
                case "locate":{
                    Need(n==4||n==5);c.Name=Variable(a[1]);c.Other=Id(a[2]);
                    Need(probes.ContainsKey(c.Other),"sensor");var targetProbe=probes[c.Other];
                    Need(new[]{"track","color","find"}.Contains(targetProbe.Kind),"sensor");
                    if(targetProbe.Kind!="track"){
                        Need(targetProbe.Box.Width>=5&&targetProbe.Box.Height>=5,"focus-size");targetProbe.WatchFocus=true;
                    }
                    c.Time=Int(a[3],1,Millis);c.MinimumFrames=n==5?Int(a[4],2,8):2;break;
                }
                case "observe":
                    Need(n==4||n==5);c.Name=Variable(a[1]);c.Other=Id(a[2]);
                    Need(probes.ContainsKey(c.Other)&&!new[]{"pixel","sound","diff"}.Contains(probes[c.Other].Kind),"observe");
                    c.Time=Int(a[3],1,Millis);if(n==5)c.Hold=Int(a[4],0,c.Time);break;
                case "choose":
                    Need(n==4||n==5,"choice");c.Name=Variable(a[1]);c.Choices=ListOf(a[2]).Select(Id).ToArray();
                    Need(c.Choices.Length>=2&&c.Choices.Length<=6&&c.Choices.Distinct().Count()==c.Choices.Length&&
                        c.Choices.All(k=>probes.ContainsKey(k)&&!new[]{"sound","pixel","diff","motion"}.Contains(probes[k].Kind)),"choice");
                    c.Time=Int(a[3],1,Millis);if(n==5)c.Hold=Int(a[4],0,c.Time);
                    if(Limit>0&&c.Choices.All(k=>probes[k].Kind=="color")){
                        int intervals=Strategy=="react"?1:Strategy=="strict"?3:2;
                        Need(c.Time>Math.Max(c.Hold,Tick*intervals),"choice");
                    }
                    break;
                case "await":Need(n>=3&&n<=5);c.A=Expression(a[1],0);c.Time=Int(a[2],1,ProgramNumber);
                    if(n>=4)c.Hold=Int(a[3],0,c.Time);
                    if(n==5){Need(a[4] as string=="afterAck","wait");c.AfterAck=true;}break;
                case "ack":Need(n==4||n==5);c.Name=Id(a[1]);Need(probes.ContainsKey(c.Name),"sensor");
                    c.Expected=Int(a[2],0,1);c.Time=Int(a[3],1,ProgramNumber);if(n==5)c.Hold=Int(a[4],0,c.Time);break;
                case "send":
                    Need(n>=3&&(Gestures.Contains(a[1] as string)||Surface.ProgramPairs.Contains(a[1] as string)),"gesture");c.Name=(string)a[1];c.Other=Zone(a[2]);Targets.Add(c.Other);
                    bool pair=Surface.ProgramPairs.Contains(c.Name);Need(!pair||n==4,"pair-hold");
                    string right=(pair?"同时按 "+c.Name:c.Name=="move"?"移动（悬停）":Surface.InputLabel(c.Name))+" @ "+c.Other;
                    if(c.Name=="drag"){Need(n==4);c.Dest=Zone(a[3]);Targets.Add(c.Dest);right+=" → "+c.Dest;}
                    else if(n==4&&c.Name=="tap"&&a[3] is IList){
                        var target=ListOf(a[3]);Need(target.Length==2&&target[0] as string=="focus","focus-probe");
                        c.Focus=Id(target[1]);Need(probes.ContainsKey(c.Focus),"focus-probe");
                        var probe=probes[c.Focus];Need(probe.Kind=="find"||probe.Kind=="color","focus-probe");
                        Need(probe.Box.Width>=5&&probe.Box.Height>=5,"focus-size");probe.WatchFocus=true;
                        right+=" · 定位 "+c.Focus+" 的中心，连续两帧确认";
                    }
                    else if(n==4&&c.Name=="move"){
                        if(a[3] is IList){
                            var follow=ListOf(a[3]);Need((follow.Length==4||follow.Length==6)&&follow[0] as string=="follow","follow");
                            c.Follow=Id(follow[1]);c.MaxStep=Int(follow[2],3,300);c.MinimumFrames=Int(follow[3],2,8);
                            if(follow.Length==6){c.Relock=Int(follow[4],40,Math.Min(2000,Millis));c.RetryIf=Expression(follow[5],0);}
                        }else{c.Follow=Id(a[3]);c.MinimumFrames=2;}
                        Need(probes.ContainsKey(c.Follow)&&probes[c.Follow].Kind=="track","follow");
                        right+=" · 跟随 "+c.Follow+"，连续 "+c.MinimumFrames+" 帧"+(c.MaxStep>0?"，从区域中心或上次落点每次至多 "+c.MaxStep+" 像素":"");
                    }
                    else if(n==4){
                        Need(c.Name=="tap"||c.Name=="Space"||c.Name.StartsWith("Arrow",StringComparison.Ordinal),"gesture");
                        if(a[3] is IList){
                            var pulse=ListOf(a[3]);Need(c.Name!="tap"&&pulse.Length==4&&pulse[0] as string=="pulse","pulse");
                            c.Pulse=Expression(pulse[1],0);c.MinHold=Int(pulse[2],20,420);c.Hold=Int(pulse[3],c.MinHold,420);
                            right+=" · 动态按住 "+c.MinHold+"–"+c.Hold+" 毫秒";
                        }else{c.Hold=Int(a[3],20,pair?600:1500);right+=" · 按住 "+c.Hold+" 毫秒";}
                        Need(c.Hold+(pair?(c.Name.Split('+').Length==3?240:160):50)<Gap,"hold-gap");
                    }
                    else if(n==5){Need(c.Name=="tap"||c.Name=="move","gesture");c.A=Expression(a[3],0);c.B=Expression(a[4],0);right+=" (范围内动态)";}
                    else Need(n==3);
                    if(c.Relock>0)right+=" · 未发送且目标移动时可在 "+c.Relock+" 毫秒内重看一次";
                    if(!Rights.Contains(right))Rights.Add(right);break;
                case "emit":case "point":case "halt":case "yield":Need(n==2);c.Name=Id(a[1]);break;
                default:throw new Fault("instruction");
            }
        }
        for(int i=0;i<block.Count;i++){
            if(block[i].Op=="send"){
                Need(i+1<block.Count&&block[i+1].Op=="ack","ack-required");
                // Drag has its own 1400 ms path limit and 200 ms release.
                long dispatch=block[i].Name=="drag"?1600L:900L+block[i].Hold;
                actionReserve=Math.Max(actionReserve,dispatch+block[i+1].Time);
            }
            if(block[i].Op=="ack")Need(i>0&&block[i-1].Op=="send"&&probes[block[i].Name].Kind!="pixel","ack-required");
        }
        return block.ToArray();
    }
    double Value(string k){double v;Need(values.TryGetValue(k,out v),"undefined");return v;}
    List<double> ArrayValue(string k){List<double> l;Need(lists.TryGetValue(k,out l),"undefined-array");return l;}
    static int Index(double x,int size){Need(x>=0&&x<size&&x==(int)x,"index");return (int)x;}
    Func<double> Expression(object raw,int level){
        Need(++terms<=1024&&level<=12,"expression");
        if(raw is string){var s=(string)raw;var f=s.Split('.');
            Need(f.Length==1||f.Length==2&&probes.ContainsKey(f[0])&&Fields.Contains(f[1]),"field");Id(f[0]);
            if(s=="coincide"||s=="skew")Need(PairWindow>0,"sync");
            if(f.Length==2&&f[1]=="settled"){var p=probes[f[0]];Need((p.Kind=="color"||p.Kind=="find")&&p.Box.Width>=5&&p.Box.Height>=5,"field");p.WatchFocus=true;}
            if(f.Length==2&&f[1]=="streak")Need(probes[f[0]].Kind=="track","field");
            if(f.Length==2&&f[1]=="still"){var p=probes[f[0]];Need(p.Kind=="color"||p.Kind=="find","field");p.WatchStill=true;}
            return ()=>Value(s);}
        if(!(raw is IList)){double literal=Num(raw);return ()=>literal;}
        var a=ListOf(raw);Need(a.Length>=2&&a[0] is string);string op=(string)a[0];
        if(op=="distance"||op=="closing"||op=="joint"){Need(a.Length==3,"relation");return RelationValue(op,Id(a[1]),Id(a[2]));}
        if(op=="len"){Need(a.Length==2);string k=Variable(a[1]);return ()=>ArrayValue(k).Count;}
        if(op=="at"){Need(a.Length==3);string k=Variable(a[1]);var i=Expression(a[2],level+1);return ()=>{var list=ArrayValue(k);return list[Index(i(),list.Count)];};}
        var x=Expression(a[1],level+1);
        if(a.Length==2){switch(op){case "!":return ()=>x()==0?1:0;case "abs":return ()=>Math.Abs(x());case "round":return ()=>Math.Round(x());case "floor":return ()=>Math.Floor(x());default:throw new Fault("operator");}}
        Need(a.Length==3,"operator");var y=Expression(a[2],level+1);
        switch(op){
            case "+":return ()=>Finite(x()+y());case "-":return ()=>Finite(x()-y());case "*":return ()=>Finite(x()*y());
            case "/":return ()=>Finite(x()/y());case "%":return ()=>Finite(x()%y());case "min":return ()=>Math.Min(x(),y());case "max":return ()=>Math.Max(x(),y());
            case "==":return ()=>x()==y()?1:0;case "!=":return ()=>x()!=y()?1:0;case "<":return ()=>x()<y()?1:0;
            case "<=":return ()=>x()<=y()?1:0;case ">":return ()=>x()>y()?1:0;case ">=":return ()=>x()>=y()?1:0;
            case "&&":return ()=>x()!=0&&y()!=0?1:0;case "||":return ()=>x()!=0||y()!=0?1:0;
            default:throw new Fault("operator");
        }
    }
}
