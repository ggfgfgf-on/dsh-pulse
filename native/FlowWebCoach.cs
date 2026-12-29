using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using System.Windows.Forms;

sealed partial class FlowDesk {
    sealed partial class WebChooser {
        readonly Button teach=new Button(),coach=new Button(),keep=new Button(),discard=new Button(),suggest=new Button();
        readonly CheckBox remember=new CheckBox{Text="随技能保存网页提示",AutoSize=false,Width=183,Height=34};
        readonly CheckBox includePath=new CheckBox{Text="保留导航",Width=102,Height=34,AutoSize=false};
        readonly Label lessonNote=new Label{UseMnemonic=false,TextAlign=ContentAlignment.MiddleLeft,Height=34,AutoEllipsis=true};
        readonly List<FlowStore.RouteStep> route=new List<FlowStore.RouteStep>();
        FlowStore.WebLesson learned,session;
        bool guiding;
        PendingRoute offered;bool routeExpired;
        internal string scope;string tracePage,traceMove,layout;
        internal FlowStore.WebLesson Result;
        internal string LastMove;

        void SetupLesson(TableLayoutPanel grid){
            if(Locked)return;
            learned=owner.BoundLesson(steps);
            if(learned!=null)Text+=" · "+owner.webBinding.Name+" 第 "+owner.webBinding.Version+" 版";
            var bar=Bar();
            if(browse){
                bar.Controls.Add(MakeButton(teach,"示范路线",108,Teach));
                bar.Controls.Add(MakeButton(coach,"技能引导",100,Guide));
                bar.Controls.Add(MakeButton(keep,"带回路线",103,KeepRoute));
                bar.Controls.Add(MakeButton(discard,"放弃路线",101,Discard));
            }else{
                bar.Controls.Add(MakeButton(suggest,"按技能找来源",138,SuggestRows));
                bar.Controls.Add(remember);bar.Controls.Add(includePath);
                remember.CheckedChanged+=(s,e)=>{if(!remember.Checked)includePath.Checked=false;if(Fresh)UpdateLesson();};
                includePath.CheckedChanged+=(s,e)=>{if(Fresh)UpdateLesson();};
            }
            bar.Controls.Add(lessonNote);bar.Resize+=(s,e)=>lessonNote.Width=Math.Max(130,bar.ClientSize.Width-(browse?449:452));
            grid.Controls.Add(bar,0,5);
        }
        void CheckRouteAge(){
            if(offered==null||HasRoute)return;
            offered=null;routeExpired=true;remember.Checked=false;includePath.Checked=false;
            hint.Text="暂存路线已到 2 分钟，已取消保存提示。可重新示范，或重新勾选只保存本页配对。";
        }
        bool HasRoute {get{return owner.pendingRoute!=null&&owner.clock.ElapsedMilliseconds<owner.pendingRoute.Until;}}
        PendingRoute Brought {get{return HasRoute&&owner.pendingRoute.Layout==layout?owner.pendingRoute:null;}}
        bool CanSuggest {get{return learned!=null&&scope!=null&&learned.Screen(scope)==learned.Arrival;}}
        FlowStore.RouteStep Expected {get{return guiding&&route.Count<learned.Moves.Length?learned.Moves[route.Count]:null;}}
        bool Complete {get{return guiding&&Expected==null;}}
        bool CanTrace {get{return Fresh&&browse&&!clipped&&!owner.held&&!owner.HasWords&&(departure==null?
            !owner.hasTail&&owner.remainder==null:owner.WaitingWebPage&&departure.Prior.Gather.Matches(Segment));}}
        bool Fits(WebChoice item,string op){
            if(session==null)return true;
            if(item==null||item.Anchor==null||route.Count>=FlowStore.WebLesson.Limit||Complete||tracePage!=layout)return false;
            if(!guiding)return true;
            var step=Expected;
            return step.Op==op&&step.Kind==item.Kind&&step.From==session.Screen(scope)&&step.Anchor==session.Pick(item.Anchor)&&
                (op=="open"||step.Offset==session.Offset(item.Top));
        }
        void UpdateLesson(){
            if(Locked)return;
            if(browse){
                teach.Text=guiding?"改为示范":"示范路线";
                teach.Enabled=CanTrace&&!HasRoute&&(session==null||guiding);
                coach.Enabled=CanTrace&&!HasRoute&&session==null&&learned!=null&&learned.Moves.Length>0;
                keep.Enabled=CanTrace&&session!=null&&route.Count>0&&(!guiding||Complete)&&command==null&&tracePage==layout;
                discard.Enabled=!querying&&(session!=null||HasRoute);
                lessonNote.Text=session==null?(HasRoute?"暂存剩 "+Math.Max(1,(owner.pendingRoute.Until-owner.clock.ElapsedMilliseconds+999)/1000)+" 秒":"仅本次浏览"):guiding?
                    "引导 · 已核对 "+route.Count+" / "+learned.Moves.Length:"示范 · 已核对 "+route.Count+" / "+FlowStore.WebLesson.Limit;
                return;
            }
            suggest.Enabled=Fresh&&!clipped&&!TooFew&&CanSuggest&&Picks.All(x=>x==null)&&learned.Sources.Any(x=>x!=null);
            remember.Enabled=Fresh&&!clipped&&!TooFew;
            includePath.Enabled=remember.Enabled&&remember.Checked&&PairRoute()!=null;
            int known=Picks.Count(x=>x!=null&&x.Anchor!=null);
            var path=PairRoute();
            lessonNote.Text=!remember.Checked?"本次不保存网页提示":(!includePath.Checked||path==null?"配对":path.Moves.Length+"步导航")+" · "+known+"/"+steps.Length+(offered==null?"":" · "+Math.Max(1,(offered.Until-owner.clock.ElapsedMilliseconds+999)/1000)+"秒");
        }
        void ResetTrace(){
            session=null;guiding=false;route.Clear();tracePage=traceMove=null;ResetMove();
        }
        void Discard(){
            if(!discard.Enabled||querying)return;
            ResetTrace();owner.pendingRoute=null;UpdateChoices();
            hint.Text="已放弃暂存路线。已进行的导航不会撤回，原技能未变。";
        }
        void Teach(){
            if(!CanTrace||!teach.Enabled)return;
            if(session==null){session=FlowStore.WebLesson.Start();tracePage=layout;}
            owner.pendingRoute=null;guiding=false;ResetMove();UpdateChoices();
            hint.Text=route.Count==0?"示范中：选择目标和方向，逐步确认。完成后点「带回路线」，关闭会放弃。":
                "保留刚核对的 "+route.Count+" 步。请示范新的后续操作，或带回现有路线。";
        }
        void Guide(){
            if(!CanTrace||!coach.Enabled)return;
            if(HasRoute){hint.Text="已有暂存路线，请先点「放弃路线」或关闭后预演。";return;}
            ResetTrace();session=learned;guiding=true;tracePage=layout;PromptNext();
        }
        string GuideText(WebChoice item){
            if(Complete)return "已核对全部导航。点「带回路线」后在清单预演中配对。";
            var step=Expected;
            if(step.From!=session.Screen(scope))return "当前页面或工作区与示范不符。请回到起点，或改为示范新路线。";
            if(!Fits(item,step.Op))return "未匹配「"+step.Caption+"」。请核对标记和滚动起点，或改为示范。";
            if(!item.CanMove||step.Op=="next"&&item.Top>=item.Max||step.Op=="prev"&&item.Top<=0)
                return "当前位置无法继续「"+step.Caption+"」。请核对边界，或点「改为示范」。";
            return "下一步："+step.Caption+"。请核对上方内容，再选操作并单独确认。";
        }
        void PromptNext(){
            if(guiding){
                var step=Expected;
                candidates.SelectedIndices.Clear();
                if(step!=null){
                    var found=candidates.Items.Cast<ListViewItem>().Where(x=>Fits((WebChoice)x.Tag,step.Op)).Take(2).ToArray();
                    if(found.Length==1){found[0].Selected=true;found[0].EnsureVisible();}
                }
                hint.Text=GuideText(Selected);
            }else if(session!=null)hint.Text=route.Count==FlowStore.WebLesson.Limit?"已满 8 步，请点「带回路线」或放弃。":"落点已双读。可继续示范，或点「带回路线」后在清单中预演。";
            UpdateChoices();
        }
        void KeepRoute(){
            if(!CanTrace||!keep.Enabled||tracePage!=layout||route.Count==0||command!=null||guiding&&!Complete)return;
            var lesson=new FlowStore.WebLesson{Seed=session.Seed,Arrival=session.Screen(scope),Moves=route.ToArray()};
            owner.pendingRoute=new PendingRoute{Lesson=lesson,Layout=layout,Move=traceMove,Until=owner.clock.ElapsedMilliseconds+120000};
            DialogResult=DialogResult.OK;
        }
        // Commit a prefix only once the existing operation journal has accepted
        // the two-read landing for this very move. A refresh is never a move.
        void StepLanded(string op,WebChoice selected,string from,string prior,FlowStore.Ticket move){
            if(session==null)return;
            var hop=new FlowStore.RouteStep{Op=op,Kind=selected.Kind,From=session.Screen(from),To=session.Screen(scope),
                Anchor=session.Pick(selected.Anchor),Offset=op=="open"?null:session.Offset(selected.Top)};
            if(clipped||hop.Anchor==null||tracePage!=prior||route.Count>=FlowStore.WebLesson.Limit||
               (hop.From==hop.To)!=(op!="open")||guiding&&(Expected==null||Expected.To!=hop.To)){
                ResetTrace();hint.Text="本次导航已读回，但落点与路线不符或列表未完整显示。已停止示范，请人工核对。";return;
            }
            route.Add(hop);tracePage=layout;traceMove=move.Run;PromptNext();
        }
        void ReadLesson(){
            if(Locked||clipped)return;
            if(browse){
                if(session!=null){
                    if(tracePage!=layout){ResetTrace();hint.Text="重读发现页面变化，已放弃本段。请从当前位置重新示范。";}
                    else PromptNext();
                }else if(HasRoute)hint.Text="路线已暂存，请关闭后预演配对。另一次导航会清除暂存路线。";
                else if(learned!=null&&learned.Moves.Length>0)hint.Text="已载入技能，可点「技能引导」查找下一步。这里只提示，仍需逐次确认。";
                return;
            }
            var previous=offered;offered=Brought;
            if(offered!=null){
                if(previous!=offered){remember.Checked=true;includePath.Checked=true;}
                hint.Text="已带回 "+offered.Lesson.Moves.Length+" 步。只保存配对可取消「保留导航」。请核对后预演再保存。";
            }else if(HasRoute||previous!=null){
                remember.Checked=false;hint.Text="与暂存的落点不同，本次不带入路线。可手工配对，或返回重新示范。";
            }else if(learned!=null){
                if(PairRoute()==null)includePath.Checked=false;
                hint.Text=!CanSuggest?"工作区或页面不同，未采用旧配对。请返回核对，或手工示范新配对。":
                    !learned.Sources.Any(x=>x!=null)?"此技能只保存了路线，请逐项手工选择来源。":
                    Picks.Any(x=>x!=null)?"已按本次未变的快照重新配对。要按技能找来源，请先清配对。":"点「按技能找来源」后核对当前值。可手工改绑，再勾选保存提示。";
            }
        }
        bool TooFew {get{return !browse&&!Locked&&candidates.Items.Count<steps.Length;}}
        FlowStore.WebLesson PairRoute(){
            if(offered!=null&&offered.Layout==layout&&HasRoute)return offered.Lesson;
            if(!routeExpired&&offered==null&&!HasRoute&&CanSuggest&&learned.Moves.Length>0)return learned;
            return null;
        }
        void SuggestRows(){
            if(browse||Locked||!Fresh||!suggest.Enabled||!CanSuggest||Picks.Any(x=>x!=null))return;
            var rows=candidates.Items.Cast<ListViewItem>().Select(x=>(WebChoice)x.Tag).ToArray();
            for(int i=0;i<steps.Length;i++){
                var key=learned.Sources[i];if(key==null)continue;
                var hits=rows.Where(r=>r.Available&&r.Anchor!=null&&learned.Pick(r.Anchor)==key).Take(2).ToArray();
                if(hits.Length==1&&!Picks.Contains(hits[0]))SetPick(i,hits[0]);
            }
            int missing=Array.IndexOf(Picks,null),count=Picks.Count(x=>x!=null);
            destinations.Items[Math.Max(0,missing)].Selected=true;destinations.Items[Math.Max(0,missing)].EnsureVisible();
            ShowPair();UpdateChoices();
            hint.Text="已建议 "+count+" / "+steps.Length+" 项。"+(missing>=0?"缺失或不唯一的来源请手选。":"请逐项核对当前内容和目标。")+"改绑后可勾选保存提示。";
        }
        bool PrepareLesson(){
            Result=null;LastMove=null;
            if(Locked)return true;
            if(offered!=null&&!HasRoute){CheckRouteAge();return false;}
            if(offered!=null)LastMove=offered.Move;
            if(!remember.Checked)return true;
            var path=includePath.Checked?PairRoute():null;
            if(path==null){path=FlowStore.WebLesson.Start();path.Arrival=path.Screen(scope);}
            if(path.Moves.Length==0&&Picks.All(x=>x.Anchor==null)){
                hint.Text="所选行没有独立且唯一的标记。可取消「随技能保存网页提示」，下次重新配对。";return false;
            }
            Result=path.Bind(Picks.Select(x=>x.Anchor));return true;
        }
    }
}
