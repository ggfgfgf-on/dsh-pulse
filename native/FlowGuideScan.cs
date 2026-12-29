using System;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;

sealed partial class FlowDesk {
    bool GuideQuery(string words){
        if(words=="上一步"||words=="再看一次"||words=="回到第一步"){
            if(!CanStart()||mode.SelectedIndex!=1||plan==null||plan.Expired||HasWords){notice.Text="请先预演并选引导模式。";return true;}
            int first=plan.Index;
            guided=words=="回到第一步"?first:Math.Max(first,guided-(words=="上一步"?2:1));
            ShowGuide();return true;
        }
        bool aloud=words=="播报核对结果"||words=="说说哪里不对";
        bool advance=words=="核对并看下一步"||words=="核对后看下一步";
        if(!aloud&&!advance&&words!="核对这一页"&&words!="核对这步"&&words!="检查这一页"&&words!="哪里没填"&&words!="这步对了吗"&&words!="这一步填对了吗")return false;
        ReviewGuide(aloud,advance);return true;
    }
    async void ReviewGuide(bool aloud,bool advance=false){
        if(!CanStart()||plan==null||mode.SelectedIndex!=1||pointer==null||pointer.IsDisposed||guided<=0||HasWords||held){
            notice.Text="请先用引导标出当前步骤，再核对本页。";return;
        }
        var p=plan;var current=pointer;int at=guided-1,rev=revision;
        var body=p.Steps.TakeWhile(CanRoute).ToArray();bool showNext=false;
        if(p.Expired||!CanReviewGuide(p)||p.Steps.Select(s=>s.Dest).Distinct().Count()!=p.Steps.Count){
            notice.Text="请先预演普通表单，每个目标只写一次。表格、网页或提交动作需单独核对。";return;
        }
        if(at>=body.Length){notice.Text="这是换页动作，请先核对当前页。引导不会替你切页或滚动。";return;}
        building=true;Buttons();var watch=System.Diagnostics.Stopwatch.StartNew();
        Func<bool> live=()=>Current(rev)&&!p.Expired&&watch.ElapsedMilliseconds<3200;
        try{
            var keys=p.Expected.Keys.ToArray();
            var a=await Task.Run(()=>ReadGuide(p,live));
            await Task.Delay(130);if(!live())throw new OperationCanceledException();
            var b=await Task.Run(()=>ReadGuide(p,live));
            if(!live()||plan!=p||pointer!=current||current.IsDisposed||guided!=at+1)throw new OperationCanceledException();
            if(!Comparison.Equal(a,b))throw new InvalidOperationException("字段读数仍在变化，暂不判断。请等页面稳定后再核对。");
            var destinations=body.Select(s=>s.Dest).ToArray();
            var source=keys.FirstOrDefault(f=>!destinations.Contains(f)&&b[f]!=p.Expected[f]);
            if(source!=null)throw new InvalidOperationException("来源 "+source.Key+" 已变化，请重新预演。没有沿用旧结果。");
            var checks=body.Select(s=>b[s.Dest]==s.After?"现值相符":b[s.Dest]==s.Before?"尚未改变":"与预期不同").ToArray();
            for(int i=0;i<checks.Length&&i<list.Items.Count;i++)list.Items[i].SubItems[3].Text=checks[i];
            int first=Array.FindIndex(checks,x=>x!="现值相符");
            string summary="引导第 "+(at+1)+" 步"+(p.DisplayNumbers!=null&&p.DisplayNumbers[at]!=at+1?"，原第 "+p.DisplayNumbers[at]+" 步":"")+"，"+p.Steps[at].Dest.Key+checks[at]+"。本页 "+checks.Count(x=>x=="现值相符")+" / "+checks.Length+" 项相符。"+
                (first<0?"仅核对现值，未判断业务结果。":"第一处待核对是第 "+(first+1)+" 步，"+p.Steps[first].Dest.Key+"。");
            if(body.Length<p.Steps.Count)summary+=" 末尾换页动作需单独确认。";
            if(advance){
                showNext=(first<0||first>at)&&at+1<p.Steps.Count;
                if(!showNext)summary+=first>=0&&first<=at?" 请先检查这一步或更早的差异。":" 已到本页最后一步。";
            }
            notice.Text=summary;stage.Text=first<0?summary:p.Steps[first].Preview;
            current.Text="只读核对 · "+(at+1)+" / "+p.Steps.Count+" · "+checks[at];
            if(aloud&&SpeakProgress!=null&&micLease!=null&&micLease.Pair!=null&&micLease.Pair.Paired&&live())SpeakProgress(summary);
            else if(aloud)notice.Text+=" 语音播报须先启用降回声。";
        }catch(Exception ex){
            if(Current(rev)){notice.Text=watch.ElapsedMilliseconds>=3200?"本页核对未及时完成，未使用迟到读数。":Reason(ex);
                if(current==pointer&&!current.IsDisposed)current.Text="引导 · 本次无法确认，请重读";
                if(p==plan)for(int i=p.Index;i<list.Items.Count;i++)list.Items[i].SubItems[3].Text="待重读";
            }
        }finally{building=false;if(!ended)Buttons();}
        if(showNext&&live()&&plan==p&&current==pointer&&!current.IsDisposed&&guided==at+1&&!HasWords)ShowGuide();
    }
}
