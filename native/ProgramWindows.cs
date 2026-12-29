using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;
using Map = System.Collections.Generic.Dictionary<string,object>;

sealed partial class FlowDesk {
    sealed class ProgramWindow {
        internal string Slot,Tag,Offered;internal Surface App;internal CanvasPixels Last;
    }
    ProgramWindow ProgramView(CanvasState canvas,string slot){
        if(canvas.SystemMode||canvas.Timeline||canvas.Other!=null)return null;
        if(canvas.Pool!=null){ProgramWindow v;return canvas.Pool.TryGetValue(slot,out v)?v:null;}
        if(slot!="A"||canvas.LastOther)return null;
        return new ProgramWindow{Slot="A",App=canvas.App,Last=canvas.Last,Offered=canvas.OfferedFrame,Tag=WindowTag(canvas.App)};
    }
    // A model may suggest a match. Only this local form discloses selected titles
    // and grants images. No match count or candidate names leave before consent.
    internal void RequestWindows(string query,string accessId=null){
        Action<string> reply=state=>{if(accessId!=null)emit(new{kind="flow-access",request=accessId,state});};
        if(!linked||!CanStart(false)||detail!=null||sharedScene!=null||HasWords||plan!=null||remainder!=null||columnQueue!=null||nextTicket!=null||token!=null||!String.IsNullOrWhiteSpace(editor.Text)||selectedPage!=null){reply("busy");return;}
        int rev=revision;var working=Screen.FromControl(this).WorkingArea;
        int w=Math.Min(780,working.Width-50),h=Math.Min(624,working.Height-65);
        if(w<550||h<445){reply("small-screen");notice.Text="请扩大可用区域后再接入。";return;}
        try{
            var available=Surface.List();
            var pinned=new List<Surface>();
            foreach(var a in available){try{a.Pin();if(a.EnabledNow)pinned.Add(a);}catch(Exception){}}
            if(pinned.Count==0){reply("unavailable");notice.Text="未发现可共享的窗口。请恢复窗口后重新接入。";return;}
            using(var dlg=new SceneDialog{Text="Pulse · 授权程序窗口组",Font=Font,StartPosition=FormStartPosition.CenterParent,ClientSize=new Size(w,h),FormBorderStyle=FormBorderStyle.FixedDialog,MinimizeBox=false,MaximizeBox=false}){
                var info=new Label{UseMnemonic=false,Text="选择 1–6 个窗口。仅将勾选窗口的标题和按需取得的完整画面发给当前模型，图片留在会话。10 分钟内共 24 张，可随时结束。运行程序另行核对。"};
                info.SetBounds(18,14,w-36,76);
                var list=new CheckedListBox{CheckOnClick=true,HorizontalScrollbar=true,IntegralHeight=false,AccessibleName="勾选要授权的窗口，按列表顺序分配 A 到 F"};
                list.SetBounds(18,93,w-36,h-301);
                var matches=String.IsNullOrWhiteSpace(query)?new Surface[0]:pinned.Where(a=>a.SafeCaption.IndexOf(query,StringComparison.OrdinalIgnoreCase)>=0).ToArray();
                if(matches.Length==1){pinned.Remove(matches[0]);pinned.Insert(0,matches[0]);}
                foreach(var a in pinned){
                    bool candidate=matches.Length==1&&a==matches[0];
                    list.Items.Add((candidate?"[建议] ":"")+a.RelationLabel(),candidate);
                }
                var count=new Label{UseMnemonic=false};count.SetBounds(18,h-201,w-36,29);
                var wake=new CheckBox{Text="共享就绪、提问、改口或程序结束可唤醒模型（共 3 次，可能计费）",UseMnemonic=false};wake.SetBounds(18,h-172,w-36,43);
                var voice=new CheckBox{Text="确认后可提问、追问或改口。朗读需先选「降回声」再开中文语音",UseMnemonic=false};voice.SetBounds(18,h-128,w-36,43);
                var back=new Button{DialogResult=DialogResult.Cancel,Text="返回"};back.SetBounds(18,h-64,110,43);
                var ok=new Button{DialogResult=DialogResult.OK,Text="仅共享勾选窗口",BackColor=green,ForeColor=Color.White,FlatStyle=FlatStyle.Flat};ok.SetBounds(w-238,h-64,220,43);
                Action<int> show=n=>{ok.Enabled=n>0&&n<=6;count.Text=n==0?"请勾选窗口。列表只在本机显示。":n>6?"请减少到 6 个窗口以内。":"已选 "+n+" 个，按列表顺序分配字母。共享不允许直接输入。";};
                list.ItemCheck+=(s,e)=>show(list.CheckedItems.Count+(e.NewValue==CheckState.Checked?1:-1));show(list.CheckedItems.Count);
                dlg.Controls.AddRange(new Control[]{info,list,count,wake,voice,back,ok});dlg.CancelButton=back;dlg.ActiveControl=back;detail=dlg;
                dlg.Shown+=(s,e)=>reply("selecting");
                try{if(dlg.ShowDialog(this)!=DialogResult.OK||!Current(rev)||sharedScene!=null||HasWords||list.CheckedItems.Count<1||list.CheckedItems.Count>6){reply("cancelled");return;}}finally{FinishDialog(dlg);}
                var pool=new Dictionary<string,ProgramWindow>();
                foreach(int i in list.CheckedIndices){var app=pinned[i];app.Check();app.Tie();string slot=Letter(pool.Count);
                    pool[slot]=new ProgramWindow{App=app,Slot=slot,Tag=WindowTag(app)};
                }
                if(!Current(rev)||!CanStart(false)){reply("busy");return;}InvalidatePlan("");
                var canvas=new CanvasState{App=pool["A"].App,Pool=pool,ImageLimit=24,Wake=wake.Checked,VoiceUpdates=voice.Checked};
                var scope=new SharedScene{Canvas=canvas,Until=clock.ElapsedMilliseconds+600000};
                sharedScene=scope;share.Text="结束画面";share.BackColor=green;share.ForeColor=Color.White;
                emit(new{kind="flow-scene-open",lease=scope.Id,canvas=true,handoff=pool["A"].Tag,wake=canvas.Wake,voice=canvas.VoiceUpdates,
                    views=pool.Values.Select(v=>new{slot=v.Slot,tag=v.Tag,title=v.App.SafeCaption}).ToArray()});
                reply("granted");UpdateGrantBar();State("ready","已共享 "+pool.Count+" 个窗口。"+(canvas.Wake?"已通知会话，等待模型取图。":"如会话已空闲，发送「继续」即可沿用原目标。")+" 按 Esc 可结束共享。");
            }
        }catch(Exception e){reply("unavailable");notice.Text=Reason(e)+" 请重新核对窗口。";}
    }
    async Task ProgramPicture(SharedScene scope,Map packet,string request,Func<bool> live){
        var canvas=scope.Canvas;string lease=scope.Id;
        Action<string> reject=why=>emit(new{kind="flow-scene-reply",lease,id=request,status="blocked",reason=why});
        var view=ProgramView(canvas,SceneText(packet,"view")??"A");
        if(view==null||view.Tag!=SceneText(packet,"tag")){reject("scope");return;}
        if(canvas.Images>=canvas.ImageLimit){reject("image-budget");return;}
        string prior=SceneText(packet,"priorFrame");var old=view.Last;
        if(prior!=null&&(old==null||old.Id!=prior||old.Age>=60000)){reject("stale");return;}
        object flag,zone;bool outlines=packet.TryGetValue("outlines",out flag)&&true.Equals(flag);
        var image=await Task.Run(()=>view.App.CanvasRead());if(!live())throw new OperationCanceledException();
        bool resized=prior!=null&&!old.SameSize(image);
        object delta=null,relocate=null;
        if(prior!=null&&!resized){
            delta=await Task.Run(()=>CanvasRegions.Difference(old,image,live));
            if(packet.TryGetValue("oldRegion",out zone))relocate=await Task.Run(()=>CanvasRegions.Relocate(old,image,old.Area(zone,true),live));
        }
        var regions=outlines?await Task.Run(()=>CanvasRegions.Describe(image,live)):null;
        string jpeg=await Task.Run(()=>image.Jpeg());
        if(!live()||image.Age>=1800||WindowTag(view.App)!=view.Tag)throw new OperationCanceledException();
        view.Last=image;canvas.Images++;if(canvas.Pool==null){canvas.Last=image;canvas.LastOther=false;}
        emit(new{kind="flow-scene-reply",lease,id=request,status="ok",picture=new{frame=image.Id,width=image.Width,height=image.Height,jpeg,regions,delta,relocate,resized,slot=view.Slot,remaining=canvas.ImageLimit-canvas.Images}});
        notice.Text="已向当前模型提供窗口 "+view.Slot+" 的画面，余 "+(canvas.ImageLimit-canvas.Images)+" 张。";
    }
}
