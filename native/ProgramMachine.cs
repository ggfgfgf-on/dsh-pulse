using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Linq;
using System.Threading;
using Map = System.Collections.Generic.Dictionary<string,object>;

sealed partial class ProgramMachine {
    internal sealed class Input {
        internal string Gesture,Zone,To,Focus;internal Rectangle Box,End,Observed;internal CanvasPixels Image;
        internal int Hold;internal Action ArmHold;internal Action<Func<bool>> WhileHeld;
        internal int? ChoiceReviewStart;
    }
    internal Func<CanvasPixels> Capture;
    internal int RequestInterval {get{return Math.Max(Tick,spacing);}}
    internal string Purpose="read";internal bool AllowAhead,CanUseAhead;
    internal bool EarlyReceipt;
    internal Func<bool> Live;
    internal Action<Input,Action> Deliver;
    internal Action<object> Progress;
    internal int EventNo;internal int LongestGap {get{return gapMax;}}
    string eventName;int eventAt=-300;
    internal Func<bool> AudioEdge;
    readonly Stopwatch clock=new Stopwatch();
    int Now {get{return (int)clock.ElapsedMilliseconds;}}
    bool closing;
    internal bool Finishing {get{return closing;}}
    internal int ActiveMillis {get{return Pending||closing?ApprovedMillis:Millis;}}
    internal bool InTime {get{return Now<ActiveMillis;}}
    bool Current(){return Live()&&InTime;}
    internal int Frames,Sent,Seen;
    internal int Elapsed {get{return Now;}}
    internal int ReadRemaining {get{return Frames==0?Gap:Math.Max(0,Gap-(Now-lastFrame));}}
    internal Map Transfer(string[] keys){
        Need(Reason=="complete"&&!Pending&&pointSeen==Seen&&memory!=null,"carry");
        var saved=new Map();foreach(var k in keys){Need(memory.ContainsKey(k),"carry");saved.Add(k,memory[k]);}return saved;
    }
    internal void Import(Map m){Need(Reason=="ready","used");LoadMemory(m);}
    internal string Reason="ready";
    internal bool Pending {get{return Seen!=Sent;}}
    internal bool HasCheckpoint {get{return memory!=null&&pointSeen==Seen&&!Pending;}}
    long instructions,evicted;int unobservedSteps;
    long requestedAt;
    int lastFrame,lastProgress=-500,step,gapMax,cost,spacing,pointAt=-1,pointSeen=-1;
    string marker,stopped;Map memory;CanvasPixels image,before,previous;
    readonly Dictionary<string,double> pre=new Dictionary<string,double>();
    readonly Queue<string> trail=new Queue<string>();
    void Test(){Need(Live(),"interrupted");Need(InTime,"deadline");}
    void BoundStep(bool bookkeeping=false){
        Need(Live(),"interrupted");
        Need(bookkeeping&&Sent>0?Now<ApprovedMillis:InTime,"deadline");
        instructions++;
        // Only a validated new observation renews this spin guard. A delay,
        // a checkpoint or a failed read does not make a busy loop productive.
        Need(++unobservedSteps<=150000,"no-progress");values["ms"]=Now;
    }
    void Wait(int n){int end=Now+n;while(Now<end){Test();Thread.Sleep(Math.Min(8,Math.Max(1,end-Now)));}Test();}
    void Report(bool force=false){if(Progress!=null&&(force||Now-lastProgress>=350)){lastProgress=Now;Progress(Status(false));}}
    internal object Status(bool final,int stage=1,int stages=1,int priorSent=0,int priorSeen=0,int priorFrames=0,int priorMs=0,int priorGap=0,object[] history=null){
        bool saved=final&&HasCheckpoint;
        return new{reason=Reason,where=Location,stage,stages,history,frames=priorFrames+Frames,sent=priorSent+Sent,seen=priorSeen+Seen,
            pending=Pending,elapsedMs=priorMs+Now,profile=Profile,eventNo=EventNo,@event=eventName,
            stageBudget=new{ms=ApprovedMillis,triggerMs=Millis,limit=Limit,remainingMs=Math.Max(0,ActiveMillis-Now),
                triggerRemainingMs=Math.Max(0,Millis-Now),remainingInputs=Math.Max(0,Limit-Sent),unobservedSteps,evicted},
            maxGapMs=Math.Max(priorGap,gapMax),sampleMs=cost,intervalMs=spacing,steps=instructions,marker,stopped,
            point=saved?new{label=marker,ms=pointAt,seen=pointSeen,memory}:null,
            environment=final?EnvironmentReport():null,outcome=final?Outcome():null,timeline=final?TimeEvidence():null,tail=final?trail.ToArray():null,failure=final?ExplainFailure():null,metrics=final?Metrics():null,
            framing=final?FramingReport():null,signals=final?probes.ToDictionary(p=>p.Key,p=>p.Value.Summary()):null};
    }
    void Point(string name){
        Need(!Pending,"pending");marker=name;pointAt=Now;pointSeen=Seen;memory=new Map();
        foreach(string k in names){if(lists.ContainsKey(k))memory[k]=lists[k].ToArray();else if(values.ContainsKey(k))memory[k]=values[k];}
        Report();
    }
    internal void CheckImage(CanvasPixels next){
        Need(next!=null&&Seed.SameSize(next),"resize");
        if(Anchor!=null)Need(Seed.Change(next,Zones[Anchor])<=.015,"anchor-changed");
    }
    void Sample(int delay,bool dispatchEvents=true,string purpose="read"){
        ScheduleNext(delay,dispatchEvents,purpose);
        Test();
        // A correlated application event may wake one read. The original
        // pixel predicate, stability time and final proof are still mandatory.
        bool wake=EarlyReceipt&&purpose=="ack"&&Pending;EarlyReceipt=false;
        int start=Frames==0||wake?Now:step+spacing;
        Wait(Math.Max(delay,start-Now));step=Now;requestedAt=Stopwatch.GetTimestamp();
        var next=Capture();Test();
        if(localHitsNow==null)CheckImage(next);
        else Need(followProbe!=null&&Limit==0&&next.Width==windowWidth&&next.Height==windowHeight,"follow-frame");
        int read=Now;acquire.Note(read-step);
        int gap=Frames==0?0:read-lastFrame;NoteInterval(gap,read);gapMax=Math.Max(gapMax,gap);
        Need(gap<=Gap,"gap");lastFrame=read;previous=image;image=next;Frames++;
        long decisionAt=clock.ElapsedTicks;values["frames"]=Frames;values["gap"]=gap;
        if(previous!=null&&ReferenceEquals(previous.ColorData,image.ColorData))repeatedFrames++;
        StartAssociations(read);CheckAssociations();
        foreach(var pair in probes){Test();Measure(pair.Key,pair.Value,read);RecordEdge(pair.Key,pair.Value,read);}
        if(Sent>0&&goals.Count>0)NoteGoalBaseline();
        if(recovering&&localHitsNow==null&&followProbe.Miss==0&&Locked(followProbe)){recovering=false;foundAgain++;}
        Align(read);CheckRules();UpdateEnvironment();unobservedSteps=0;
        cost=Now-step;values["cost"]=cost;decision.Note(Now-read);
        decisionUs.Note((int)Math.Min(Int32.MaxValue,(clock.ElapsedTicks-decisionAt)*1000000.0/Stopwatch.Frequency));
        ObserveCost(read-step,Now-read,gap);
        if((Frames&31)==0){NoteLoad();Pressure();}
        Pace();
        string at=Location;
        if(dispatchEvents)foreach(var e in events)if(Value(e.Key)!=0)Execute(e.Value,1);
        Location=at;Report();Test();
    }
    void Poll(Node n,bool receipt){
        Need(receipt==Pending,receipt?"no-input":"pending");int end=Now+n.Time,from=-1;
        // A fresh receipt can start one explicitly linked wait. It cannot
        // finish a positive hold by itself, dispatch events again or prove a goal.
        if(!receipt&&n.AfterAck&&receiptFrame==Frames){
            receiptFrame=-1;Test();CheckRules();
            if(Now-step<=Math.Min(100,Gap)&&image.Age<=100&&n.A()!=0){
                reusedReceipts++;
                if(n.Hold==0)return;
                from=Now;
            }
        }
        if(receipt){failedProbe=n.Name;var p=probes[n.Name];Need(p.Kind=="diff"?n.Expected==1:pre[n.Name]!=n.Expected,"no-transition");}
        do{
            Sample(0,n!=entryCheck,n==entryCheck||n==endCheck?"read":receipt?"ack":"wait");if(Now>end)break;values["ms"]=Now;
            bool ok=receipt?Value(n.Name)==n.Expected:n.A()!=0;
            if(receipt&&n.Expected==0&&probes[n.Name].Why!=null)ok=false;
            if(!ok)from=-1;else{
                if(from<0)from=Now;
                if(Now-from>=n.Hold){
                    if(receipt){
                        var p=probes[n.Name];
                        lastLocalReceipt=n.Expected==0||p.Kind=="diff"||p.Kind=="motion"||p.Kind=="change"?p:null;
                        values["seen"]=++Seen;receiptFrame=Frames;before=null;NoteFeedback(from,n.Hold);failedProbe=null;
                    }
                    return;
                }
            }
        }while(Now<end);
        throw new Fault(receipt?"feedback-timeout":n==endCheck?"finish-timeout":n==entryCheck?"entry-timeout":"wait-timeout");
    }
    int choices,timedOutChoices,lastChoice,debouncedChoices,choiceResets;
    int choiceFast,choiceNormal,choiceCautious,choiceLate,choiceUnstable,choiceLocalChecks;
    Probe lastLocalReceipt;
    readonly Durations choiceSpan=new Durations(),choiceReads=new Durations();
    // Frame intervals are only a continuity ceiling, never a required sleep.
    int ChoiceContinuity(){
        int typical=Math.Max(Tick,(int)Math.Ceiling(captureAverage+judgeAverage));
        return Math.Min(Gap,Math.Max(Tick+Math.Max(8,Tick/2),Math.Min(160,3*typical)));
    }
    int ChoiceEvidence(Node n,int winner,bool repeat,double previousRatio){
        var p=probes[n.Choices[winner]];double threshold=p.Threshold*10;
        bool strong=p.Ratio>=Math.Max(700,threshold+(1000-threshold)*.4);
        bool weak=p.Ratio-threshold<Math.Min(30,(1000-threshold)*.2);
        for(int j=0;j<n.Choices.Length;j++)if(j!=winner){
            var other=probes[n.Choices[j]];double fraction=other.Ratio/(10*other.Threshold);
            if(fraction>.25)strong=false;
            if(fraction>.75||other.Why!=null)weak=true;
        }
        var b=p.Box;int center=(b.Y+b.Height/2)*image.Width+b.X+b.Width/2;
        if(CanvasPixels.Gap(image.ColorData[center],p.Rgb)>p.Tolerance)strong=false;
        if(repeat){
            double delta=Math.Abs(p.Ratio-previousRatio);
            if(delta>80)weak=true;
            if(delta>30||previous==null||image.Change(previous,b)>.025)strong=false;
        }
        if(weak||Strategy=="strict"||spikeDebt>0)return 4;
        return strong&&Strategy=="react"?2:3;
    }
    internal bool ChoiceReviewEnabled,RequestChoiceReview;
    int choiceFrame=-1,choiceReviews,choiceReviewUsed,choiceRechecks;
    string[] choiceSignals;bool choiceConfirmed;
    bool ChoiceTap(Input input){
        return choiceFrame==Frames&&choiceSignals!=null&&input.Gesture=="tap"&&
            input.Zone==probes[choiceSignals[lastChoice-1]].Zone;
    }
    // The provider must have taken a separate, full confirmation after the
    // preceding live sample. Only a tap on that exact winning area can use it.
    internal bool UseChoiceReview(Input input){
        if(!choiceConfirmed||!ChoiceTap(input)||previous==null||Frames-lastActionFrame<2||
            input.Hold!=0||input.Focus!=null||input.To!=null||
            input.Box!=Zones[input.Zone]||!input.Observed.IsEmpty||
            !ReferenceEquals(image,input.Image)||Now-step>65||image.Age>65||previous.Age>130)return false;
        Test();CheckRules();CheckImage(previous);CheckImage(image);
        var prior=new Input{Gesture=input.Gesture,Image=previous,Box=input.Box};
        ReviewObserved(image,prior,System.Drawing.Point.Empty);
        // Account for the actual read even when Send has no further I/O.
        input.ChoiceReviewStart=step;
        fullChecks++;choiceReviewUsed++;choiceConfirmed=false;return true;
    }
    // A choice followed by input needs another fresh, unambiguous sample.
    // Read-only detection and explicit longer holds keep their own semantics.
    void Choose(Node n){
        Need(!Pending&&!lists.ContainsKey(n.Name),"choice");int end=Now+n.Time,from=-1,prior=-1;
        choices++;lastChoice=0;
        bool actuating=Limit>0&&n.Choices.All(k=>probes[k].Kind=="color");
        int priorAt=-1,reads=0,required=1,continuity=0;double previousRatio=0;
        bool overlap=ChoiceReviewEnabled&&actuating&&n.Hold==0&&Strategy=="react"&&fixedTargets&&
            Anchor!=null&&events.Count==0&&Decibels==0&&referencedTargets.Length==0&&routeSignal==null&&
            Guard==null&&!Veto.Any();
        // A release or local pixel change permits immediate continuation.
        // If the same regions double as feedback and as a new prompt, do
        // not let one ambiguous transition serve both steps.
        bool localEcho=actuating&&lastLocalReceipt!=null&&n.Choices.Any(k=>probes[k].Box.IntersectsWith(lastLocalReceipt.Box));
        choiceFrame=-1;choiceConfirmed=false;choiceSignals=null;
        if(actuating)debouncedChoices++;
        do{
            // A full independent read can extend the evidence or finish it.
            // Only the observed time span decides, not the prior capture cost.
            // Intermediate observations that cannot yet release a choice use
            // the normal live path. Only an eligible final frame can double
            // as the independent click review. Check actual evidence below.
            bool review=overlap&&prior>=0&&reads+1>=required;
            RequestChoiceReview=review;
            try{Sample(0,true,"choice");}finally{RequestChoiceReview=false;}
            if(review)choiceReviews++;
            if(Now>end)break;int pick=-1;
            for(int i=0;i<n.Choices.Length;i++){
                var p=probes[n.Choices[i]];if(p.State!=1||p.Why!=null||p.Kind=="track"&&!Locked(p))continue;
                Need(pick<0,"choice-conflict");pick=i;
            }
            if(pick<0){if(prior>=0)choiceResets++;prior=from=priorAt=-1;continue;}
            int at=actuating?lastFrame:Now;
            bool late=actuating&&prior>=0&&(at<=priorAt||at-priorAt>continuity);
            bool repeat=prior==pick&&!late;
            if(!repeat){
                if(prior>=0)choiceResets++;
                if(late)choiceLate++;
                prior=pick;from=at;reads=0;required=1;
                if(actuating)continuity=ChoiceContinuity();
            }
            if(actuating){
                int evidence=ChoiceEvidence(n,pick,repeat,previousRatio);
                if(repeat&&evidence>required)choiceUnstable++;
                if(localEcho&&evidence==2&&reads==0)choiceLocalChecks++;
                required=Math.Max(required,localEcho?Math.Max(3,evidence):evidence);
                previousRatio=probes[n.Choices[pick]].Ratio;
            }
            priorAt=at;reads++;
            if(reads>=required&&at-from>=n.Hold&&Now<=end){
                if(actuating){
                    choiceFrame=Frames;choiceSignals=n.Choices;choiceConfirmed=review;
                    choiceSpan.Note(at-from);choiceReads.Note(reads);
                    if(required==2)choiceFast++;else if(required==3)choiceNormal++;else choiceCautious++;
                }
                values[n.Name]=lastChoice=pick+1;return;
            }
        }while(Now<end);
        timedOutChoices++;values[n.Name]=0;lastActionFrame=Frames;
    }
    int observationWindows,observationFrames,observationHits,observationUncertain;
    void Observe(Node n){
        Need(!Pending&&!lists.ContainsKey(n.Name),"observe");
        int start=Now,since=-1,count=0;bool accepted=false;var p=probes[n.Other];
        observationWindows++;
        do{
            Sample(0,true,"observe");observationFrames++;
            bool unknown=p.Why!=null||p.Kind=="track"&&!Locked(p);
            if(unknown){observationUncertain++;since=-1;continue;}
            if(p.State!=1){since=-1;accepted=false;continue;}
            if(since<0)since=Now;
            if(!accepted&&Now-since>=n.Hold){count++;observationHits++;accepted=true;}
        }while(Now-start<n.Time);
        // A count is historical evidence, never a fresh dispatch point.
        values[n.Name]=count;receiptFrame=-1;lastActionFrame=Frames;
    }
    void Send(Node n,Node ack){
        Need(!Pending&&Sent<Limit,"input-limit");Need(ack!=null&&ack.Op=="ack","ack-required");
        Need(image!=null&&Deliver!=null&&Frames>lastActionFrame,"frame-required");CheckRules();
        foreach(var target in referencedTargets)Need(target.State==1&&target.Why==null&&target.Settled>=2&&Frames-lastActionFrame>=2,"landmark-unstable");
        Need(!probes.Values.Any(p=>p.Kind=="track"&&(p.Why=="crossing"||p.Why=="ambiguous"||p.Why=="rechecking")),"track-uncertain");
        var zone=Zones[n.Other];var box=zone;Rectangle observed=Rectangle.Empty;
        if(n.Focus!=null){box=FocusBox(n,zone);}
        else if(n.Follow!=null){
            box=FollowBox(n,zone,out observed);
        }else if(n.A!=null){
            double x=n.A(),y=n.B();Need(x>=0&&x<1000&&y>=0&&y<1000,"out-of-zone");
            box=new Rectangle((int)(x*image.Width/1000)-2,(int)(y*image.Height/1000)-2,5,5);Need(zone.Contains(box),"out-of-zone");
        }
        int hold=n.Pulse==null?n.Hold:(int)Math.Round(Math.Max(n.MinHold,Math.Min(n.Hold,Finite(n.Pulse()))));
        var input=new Input{Image=image,Focus=n.Focus,Gesture=n.Name,Zone=n.Other,To=n.Dest,Box=box,Observed=observed,Hold=hold,End=n.Dest==null?Rectangle.Empty:Zones[n.Dest]};
        if(hold>0){
            int releaseAt=-1;
            // A driver reply is evidence, not the start of the press. A chord
            // arms again at its last key, when the whole chord takes effect.
            input.ArmHold=()=>releaseAt=Now+hold;
            input.WhileHeld=valid=>{
                Need(releaseAt>=0,"not-sent");
                while(Now<releaseAt){
                    Test();Need(valid(),"hold-lost");
                    Wait(Math.Min(6,Math.Max(1,releaseAt-Now)));
                }
            };
        }
        pre.Clear();foreach(string name in probes.Keys)pre[name]=Value(name);
        Need(probes[ack.Name].Kind=="diff"?ack.Expected==1:pre[ack.Name]!=ack.Expected,"no-transition");
        Action fresh=()=>{Test();CheckLinkAge();Need(routeUntil==0||Now<routeUntil,"route-timeout");Need(recoveryUntil==0||Now<recoveryUntil,"reacquire-timeout");Need(Now-step<=Math.Min(320,Gap)&&image.Age<=320,"stale");};
        fresh();int issued=Sent,reviewAt=Now;
        Deliver(input,()=>{
            fresh();Need(Sent==issued&&Frames>lastActionFrame,"duplicate");lastActionFrame=Frames;actionAt=Now;responseReview=actionAt-(input.ChoiceReviewStart??reviewAt);verifyFrame.Note(responseReview);before=image;values["sent"]=++Sent;
            requestedPress=hold;
            if(goals.Count>0)NoteGoalBaseline(true);
            MarkRoute(input);NoteControl(n,input);
            if(trail.Count==12)trail.Dequeue();trail.Enqueue(n.Name+"@"+n.Other+":"+Now);
            if(input.ArmHold!=null)input.ArmHold();
        });
        Need(Sent==issued+1,"not-sent");responseDelivery=Now-actionAt;delivery.Note(responseDelivery);Test();
    }
    void Execute(Node[] code,int depth){
        Need(depth<=20,"call-depth");
        for(int i=0;i<code.Length;i++){
            var n=code[i];Location=n.At;
            // Local bookkeeping after the final ack must not break a valid handoff.
            BoundStep(n.Op=="point"||n.Op=="emit"||n.Op=="set"||n.Op=="push"||n.Op=="clear"||n.Op=="yield"||n.Op=="halt");
            switch(n.Op){
                case "set":Need(!lists.ContainsKey(n.Name),"type");values[n.Name]=n.A();break;
                case "push":{
                    var l=ArrayValue(n.Name);int remove=n.Keep==0?0:Math.Max(0,l.Count+1-n.Keep);
                    Need(l.Count-remove<96&&lists.Values.Sum(x=>x.Count)-remove<256,"memory");
                    double value=n.A(); // The expression can read the old list.
                    if(remove>0){l.RemoveRange(0,remove);evicted+=remove;}
                    l.Add(value);break;
                }
                case "clear":Need(!values.ContainsKey(n.Name),"type");lists[n.Name]=new List<double>();break;
                case "call":Execute(functions[n.Name],depth+1);break;
                case "if":if(n.A()!=0)Execute(n.Yes,depth+1);else if(n.No!=null)Execute(n.No,depth+1);break;
                case "while":while(n.A()!=0){BoundStep();Execute(n.Yes,depth+1);Location=n.At;}break;
                case "frame":Sample(n.A==null?0:Index(n.A(),2001),true,n.A==null?"frame":"read");break;
                case "choose":Choose(n);break;
                case "observe":Observe(n);break;
                case "locate":Locate(n);break;
                case "resolve":Resolve(n);break;
                case "pursue":Pursue(n);break;
                case "await":Poll(n,false);break;
                case "send":Dispatch(n,i+1<code.Length?code[i+1]:null);break;
                case "ack":Poll(n,true);break;
                case "emit":
                    if(Now-eventAt>=300){eventAt=Now;eventName=n.Name;EventNo++;Report(true);}break;
                case "point":Point(n.Name);break;
                case "yield":Point(n.Name);stopped=n.Name;throw new Fault("yield");
                case "halt":stopped=n.Name;throw new Fault("halt");
            }
        }
    }
    internal void Run(){
        Need(Reason=="ready","used");NoteLoad();clock.Start();Reason="running";
        try{
            if(entryCheck!=null){Location="entry";failedProbe=entryCheck.Name;Poll(entryCheck,false);failedProbe=null;}
            VerifyLink();Execute(main,0);closing=Sent>0;Test();Need(!Pending,"pending");
            if(endCheck!=null){Location="finish";Poll(endCheck,false);Test();}
            if(ProofCount>0)ConfirmOutcome();
            if(Outgoing)VerifyHandoff();
            Reason="complete";
        }
        catch(Fault e){Reason=e.Code;}
        catch(OperationCanceledException){Reason="interrupted";}
        catch(SignalIssue e){Reason=e.Code;}
        catch(Exception){Reason="io";throw;}
        finally{clock.Stop();NoteLoad();}
    }
}
