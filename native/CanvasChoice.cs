using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;

// Each numbered signal has exactly one permitted outcome. Selection never
// converts a changed or ambiguous signal into a different approved action.
sealed class CanvasChoice {
    internal sealed class Option {
        internal int Number;internal string Gesture;internal CanvasPatch Mark;
        internal Rectangle Box,Effect;internal IntPtr Child;
        internal string Caption {get{return "蓝框 "+Number+" → "+(Gesture=="pause"?"停止，不发输入":
            Surface.InputLabel(Gesture)+" · "+Mark.Label);}}
    }
    readonly List<Option> list=new List<Option>();
    readonly CanvasPixels preview;
    internal Option Winner {get;private set;}
    internal int Picked {get{return Winner==null?0:Winner.Number;}}
    internal Option[] Actions {get{return list.Where(o=>o.Mark!=null).ToArray();}}
    internal string ForZone(int i){return list[i].Caption;}
    internal CanvasChoice(object input,CanvasPatch primary,CanvasPixels image,List<CanvasPatch> marks,
            Dictionary<string,Rectangle> boxes,List<CanvasZone> zones){
        preview=image;
        foreach(var data in (IEnumerable)input){
            var row=(Dictionary<string,object>)data;
            string gesture=(string)row["gesture"];var entry=new Option{Number=list.Count+1,Gesture=gesture};
            if(list.Count>=3||gesture=="drag"||gesture=="follow"||gesture=="choice")throw new ArgumentException("分支只接受单次动作。");
            if(gesture=="pause"){
                if(row.Count!=1)throw new ArgumentException("停发分支不能指定操作对象。");
            }else{
                Surface.InputLabel(gesture);object target;
                string id=row.TryGetValue("ref",out target)?target as string:primary.Id;
                var mark=marks.SingleOrDefault(m=>m.Id==id);Rectangle found;
                if(mark==null||mark.Used||!boxes.TryGetValue(id,out found))throw new SignalIssue("branch-target","分支图案已失效，请重新观察。");
                entry.Mark=mark;entry.Box=found;entry.Effect=mark.ResultArea(found);
                if(zones.Exists(z=>z.Area.IntersectsWith(found)||z.Area.IntersectsWith(entry.Effect)))
                    throw new ArgumentException("蓝色信号区需要避开所有动作图案和橙色反馈区。");
                if(list.Any(o=>o.Mark!=null&&o.Mark!=mark&&
                    (o.Box.IntersectsWith(found)||o.Box.IntersectsWith(entry.Effect)||o.Effect.IntersectsWith(found))))
                    throw new ArgumentException("每个分支的图案和结果区都要避开其他目标图案。");
            }
            list.Add(entry);
        }
        if(list.Count<2||zones.Count!=list.Count||!list.Any(x=>x.Mark==primary)||
           list.Select(x=>x.Gesture+":"+(x.Mark==null?"":x.Mark.Id)).Distinct().Count()<2)
            throw new ArgumentException("蓝框和分支必须一一对应，且含主标记和不同结果。");
    }
    internal void CheckTargets(Surface app,CanvasPixels current,Dictionary<string,Rectangle> boxes,bool bind){
        foreach(var item in list){
            if(item.Mark==null)continue;
            Rectangle r;
            if(!boxes.TryGetValue(item.Mark.Id,out r)||r!=item.Box||!current.SameSize(preview)||current.Change(preview,item.Effect)>.01)
                throw new SignalIssue("branch-target","分支位置或结果区已变化，未发送输入。");
            var child=app.SignalTarget(current,r);
            if(child==IntPtr.Zero||!bind&&item.Child!=child)throw new SignalIssue("branch-target","分支所属子窗口改变。");
            if(bind)item.Child=child;
            if(!app.HasChoiceFocus(item.Gesture,child))throw new SignalIssue("branch-focus","按键分支的标记没有键盘焦点。请先在原窗口核对焦点，再修订。");
        }
    }
    internal void Observe(int mask,bool unclear,bool verify){
        if(mask!=0&&((mask&(mask-1))!=0||unclear))
            throw new SignalIssue("branch-conflict","同时命中多个分支或另一区读数不明确，未发送输入。");
        if(mask==0){
            if(Winner!=null||verify)throw new SignalIssue("branch-switch","已选信号消失，未执行。");
            return;
        }
        var picked=list.Single(x=>(1<<(x.Number-1))==mask);
        if(Winner!=null&&Winner!=picked)throw new SignalIssue("branch-switch","已选信号发生切换，未改用另一个动作。");
        Winner=picked;
        if(picked.Gesture=="pause")throw new SignalIssue("branch-pause","命中蓝框 "+picked.Number+" 的停止分支，未执行。");
    }
    internal void Draw(Bitmap bitmap){
        using(var g=Graphics.FromImage(bitmap))using(var pen=new Pen(Color.Lime,3))using(var border=new Pen(Color.DarkOrange,3)){
            border.DashStyle=System.Drawing.Drawing2D.DashStyle.Dash;
            foreach(var item in list){
                if(item.Mark==null)continue;
                var r=item.Box;int x=r.Left+r.Width/2,y=r.Top+r.Height/2;
                g.DrawRectangle(pen,r);g.DrawLine(pen,x-7,y,x+7,y);g.DrawLine(pen,x,y-7,x,y+7);g.DrawRectangle(border,item.Effect);
            }
        }
    }
    internal int Highlight;
    internal void DrawLabels(Graphics g,Size size,List<Rectangle> occupied){
        float scale=Math.Min((float)size.Width/preview.Width,(float)size.Height/preview.Height);
        float left=(size.Width-scale*preview.Width)/2,top=(size.Height-scale*preview.Height)/2;
        using(var font=new Font(SystemFonts.DefaultFont.FontFamily,14,FontStyle.Bold,GraphicsUnit.Pixel)){
            var actions=Actions;var current=actions.FirstOrDefault(o=>o.Number==Highlight);
            if(current!=null){
                Outline(g,current.Box,scale,left,top,Color.Lime);
                Outline(g,current.Effect,scale,left,top,Color.DarkOrange);
            }
            foreach(var group in actions.GroupBy(o=>o.Box))
                Tag(g,font,occupied,size,scale,left,top,group.Key,group,false);
            foreach(var group in actions.GroupBy(o=>o.Effect))
                Tag(g,font,occupied,size,scale,left,top,group.Key,group,true);
        }
    }
    static void Outline(Graphics g,Rectangle box,float scale,float left,float top,Color color){
        using(var edge=new Pen(Color.Black,5))using(var pen=new Pen(color,3)){
            float x=left+box.Left*scale,y=top+box.Top*scale;
            g.DrawRectangle(edge,x,y,box.Width*scale,box.Height*scale);
            g.DrawRectangle(pen,x,y,box.Width*scale,box.Height*scale);
        }
    }
    void Tag(Graphics g,Font font,List<Rectangle> occupied,Size size,float scale,float left,float top,
             Rectangle region,IEnumerable<Option> group,bool feedback){
        string label=String.Join("/",group.Select(o=>o.Number.ToString()));
        int width=(int)Math.Ceiling(g.MeasureString(label,font).Width)+6;
        int x=(int)(left+(feedback?region.Right:region.Left)*scale),y=(int)(top+region.Bottom*scale);
        int start=Math.Max(0,Math.Min(size.Width-width,feedback?x-width:x));
        var tag=new Rectangle(start,Math.Max(0,Math.Min(size.Height-20,y)),width,20);
        int origin=tag.Y;
        // Pack on either side of the anchor, including when the view is short.
        for(int n=1;n<=48&&occupied.Exists(p=>p.IntersectsWith(tag));n++){
            int row=n%10,col=n/10;
            tag.Y=Math.Max(0,Math.Min(size.Height-20,origin+((row+1)/2)*23*(row%2==0?1:-1)));
            tag.X=Math.Max(0,Math.Min(size.Width-width,start+((col+1)/2)*(width+3)*(col%2==0?1:-1)));
        }
        occupied.Add(tag);
        g.DrawLine(feedback?Pens.DarkOrange:Pens.Lime,x,y,tag.Left+width/2,tag.Top+10);
        g.FillRectangle(feedback?Brushes.DarkOrange:Brushes.Lime,tag);
        g.DrawRectangle(Pens.Black,tag);
        if(group.Any(o=>o.Number==Highlight))g.DrawRectangle(Pens.White,Rectangle.Inflate(tag,1,1));
        g.DrawString(label,font,Brushes.Black,tag.Left+3,tag.Top+1);
    }
}
