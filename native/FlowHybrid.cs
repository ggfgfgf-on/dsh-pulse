using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;

sealed partial class FlowDesk {
    sealed class WarmField {
        internal FlowField Field;internal Task Work;internal int Step;
    }
    readonly List<WarmField> prefetched=new List<WarmField>();
    string[] parsedLocal;bool comparing;
    void ResetAdvice(){prefetched.Clear();parsedLocal=null;comparing=false;}
    string[] LocalCandidate(){
        try{
            string[] later;var raw=Segments(goal.Text.Split(';','；').Select(v=>v.Trim()).ToArray(),out later);
            var visible=raw.Select(ParseLocal).ToArray();
            if(visible.Any(l=>{var s=FlowStep.Parse(l,fields);return s.Bridge!=null||s.NativeSource;})||later.Any(HasSpecialAction))return null;
            return visible.Concat(later).ToArray();
        }catch(ArgumentException){return null;}catch(InvalidOperationException){return null;}
    }
    void CheckHint(string key,int step){
        if(ended||busy||building||comparing||prefetched.Count>=4||step!=incoming.Count||prefetched.Any(x=>x.Field.Key==key))return;
        var f=fields.SingleOrDefault(x=>x.Key==key);if(f==null)return;
        int rev=revision;string owner=token;
        var prior=prefetched.LastOrDefault();
        var item=new WarmField{Field=f,Step=step};prefetched.Add(item);
        item.Work=Task.Run(async ()=>{
            if(prior!=null)await prior.Work.ConfigureAwait(false);
            if(!Current(rev)||token!=owner)throw new OperationCanceledException();
            f.Resolve();
        });
        ObserveLateFailure(item.Work);
        banner.Text="本机预读 "+prefetched.Count+" 个目标 · 等待主模型";
    }
    static string CompareLine(string value,int number,List<FlowField> fields){
        if(value==null)return number+". —";
        if(PageStart(value)||!System.Text.RegularExpressions.Regex.IsMatch(value,@"^[A-Z][1-9][0-9]?(?:=|<-|!| )"))return number+". "+value;
        var step=FlowStep.Parse(value,fields);
        return number+". "+step.Dest.Caption+" · "+step.Action+(step.From==null&&step.Op=="fill"?"："+step.Value:step.Op=="range"?"："+step.Value:"");
    }
    string[] ComparePlans(string[] local,string[] remote,int rev){
        using(var dialog=new Form{Text="本机解析与主模型建议不同",Font=Font,ClientSize=new Size(828,426),StartPosition=FormStartPosition.CenterParent,FormBorderStyle=FormBorderStyle.FixedDialog,MinimizeBox=false,MaximizeBox=false}){
            var hint=new Label{Text="请比较来源、目标、固定内容和步骤顺序。选择一整份草稿，只会重新读取原应用并预演。"};hint.SetBounds(16,12,792,51);dialog.Controls.Add(hint);
            int length=Math.Max(local.Length,remote.Length);
            for(int side=0;side<2;side++){
                var lines=side==0?local:remote;int left=16+side*405;
                var title=new Label{Text=(side==0?"本机按标签解析":"主模型建议")+" · "+lines.Length+" 步"};title.SetBounds(left,61,390,32);
                var table=new TextBox{ReadOnly=true,Multiline=true,ScrollBars=ScrollBars.Vertical,WordWrap=true,BackColor=Color.White,AccessibleName=title.Text};
                table.SetBounds(left,94,390,250);
                table.Text=String.Join(Environment.NewLine,Enumerable.Range(0,length).Select(i=>
                    (local.ElementAtOrDefault(i)==remote.ElementAtOrDefault(i)?"  ":"≠ ")+CompareLine(lines.ElementAtOrDefault(i),i+1,fields)));
                dialog.Controls.AddRange(new Control[]{title,table});
            }
            var back=new Button{Text="暂不采用",DialogResult=DialogResult.Cancel};back.SetBounds(290,369,127,37);
            var localBtn=new Button{Text="预演本机草稿",DialogResult=DialogResult.Yes};localBtn.SetBounds(432,369,173,37);
            var modelBtn=new Button{Text="预演模型草稿",DialogResult=DialogResult.No};modelBtn.SetBounds(622,369,184,37);
            dialog.Controls.AddRange(new Control[]{back,localBtn,modelBtn});dialog.CancelButton=back;dialog.ActiveControl=back;detail=dialog;
            try{var choice=dialog.ShowDialog(this);if(!Current(rev))return null;return choice==DialogResult.Yes?local:choice==DialogResult.No?remote:null;}
            finally{detail=null;}
        }
    }
    async void ReviewAdvice(){
        int rev=revision;var local=parsedLocal;var remote=incoming.ToArray();var hints=prefetched.ToArray();
        string owner=token;comparing=true;building=true;Buttons();bool handed=false;
        try{
            int matched=0;
            if(hints.Length!=0){
                var waiting=Task.WhenAll(hints.Select(h=>h.Work));ObserveLateFailure(waiting);
                if(await Task.WhenAny(waiting,Task.Delay(650))==waiting){
                    await waiting;
                    matched=hints.Count(h=>h.Step<remote.Length&&FlowStep.Parse(remote[h.Step],fields).Dest==h.Field);
                }
            }
            if(!Current(rev)||token!=owner||clock.ElapsedMilliseconds>=until||HasWords)return;
            bool different=local!=null&&!remote.SequenceEqual(local);
            var chosen=different?ComparePlans(local,remote,rev):remote;
            if(!Current(rev)||token!=owner)return;
            if(chosen==null){InvalidatePlan("未采纳建议，原草稿保留。");return;}
            var text=String.Join(Environment.NewLine,chosen);if(text.Length>editor.MaxLength)throw new InvalidOperationException();
            string origin=local==null?"仅有模型草稿":different?(chosen==local?"已选本机草稿":"已选模型草稿"):"两份草稿一致";
            InvalidatePlan("");Edit(text);mode.SelectedIndex=0;selection.Text=origin+" · 预读与模型相符 "+matched+" / "+hints.Length+" 项";
            building=false;handed=true;Preview();
        }catch(Exception){if(Current(rev))InvalidatePlan("预读时目标已变或建议无法核对。请重读后重新规划。");}
        finally{if(!handed&&!ended){building=false;comparing=false;Buttons();}}
    }
}
