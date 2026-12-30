using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;

// A coarse edge map has no knowledge of controls. Never use its boxes as click coordinates.
static class CanvasRegions {
    internal sealed class Shape {
        internal Rectangle Box;internal int Score;internal int[] Signature;
    }
    static int[] Signature(CanvasPixels image,Rectangle box){
        var samples=new int[48];int n=0;
        for(int j=0;j<4;j++)for(int i=0;i<4;i++){
            int r=0,g=0,b=0,count=0;
            for(int y=box.Top+j*box.Height/4;y<box.Top+(j+1)*box.Height/4;y+=2){
                for(int x=box.Left+i*box.Width/4;x<box.Left+(i+1)*box.Width/4;x+=2){
                    int v=image.ColorData[y*image.Width+x];r+=v>>16&255;g+=v>>8&255;b+=v&255;count++;
                }
            }
            samples[n++]=r/count;samples[n++]=g/count;samples[n++]=b/count;
        }
        return samples;
    }
    static bool Similar(Shape a,Shape b){
        if(a==b||Math.Abs(a.Box.Width-b.Box.Width)>Math.Max(4,a.Box.Width/8)||
           Math.Abs(a.Box.Height-b.Box.Height)>Math.Max(4,a.Box.Height/8))return false;
        int sum=0;for(int i=0;i<a.Signature.Length;i++)sum+=Math.Abs(a.Signature[i]-b.Signature[i]);
        return sum<=14*a.Signature.Length;
    }
    static bool Overlap(Rectangle a,Rectangle b){
        var intersection=Rectangle.Intersect(a,b);int shared=intersection.Width*intersection.Height;
        return shared*4>Math.Min(a.Width*a.Height,b.Width*b.Height)*3&&shared*3>Math.Max(a.Width*a.Height,b.Width*b.Height);
    }
    // Recompute exact edge counts only where pixels or their top/left neighbors
    // changed. Flood fills and the final ambiguity test still span the whole image.
    internal sealed class SearchIndex {
        internal bool MissingOnly;
        const int Tile=30;
        int[] fine,coarse,prior;int width,height,columns,skip;
        Shape[] shapes;internal int Maps,Updates;internal long Scanned,Avoided;
        bool Same(int[] pixels,int left,int top,int right,int bottom){
            int x0=left==0?0:left-1;
            for(int y=top==0?0:top-1;y<bottom;y++){
                int offset=y*width+x0,n=right-x0;
                if(CanvasPixels.EqualPrefix(prior,offset,pixels,offset,n)!=n)return false;
            }
            return true;
        }
        internal Shape[] Read(CanvasPixels image,Func<bool> live){
            int w=image.Width,h=image.Height,wide=(w+5)/6;var pix=image.ColorData;
            if(ReferenceEquals(prior,pix)&&shapes!=null)return shapes;
            if(width!=w||height!=h){
                prior=null;width=w;height=h;columns=(w+2)/3;skip=0;
                fine=new int[columns*((h+2)/3)];coarse=new int[wide*((h+5)/6)];
            }
            bool compare=prior!=null&&skip==0;int scanned=0;
            if(skip>0)skip--;
            for(int top=0;top<h;top+=Tile){
                if(!live())throw new OperationCanceledException();
                int bottom=Math.Min(h,top+Tile);
                for(int left=0;left<w;left+=Tile){
                    int right=Math.Min(w,left+Tile);
                    if(compare&&Same(pix,left,top,right,bottom))continue;
                    scanned+=(right-left)*(bottom-top);
                    int c0=left/3,n=(right+2)/3-c0;
                    for(int j=top/3;j<(bottom+2)/3;j++)Array.Clear(fine,j*columns+c0,n);
                    for(int y=Math.Max(1,top);y<bottom;y++){
                        int row=y*w,off=y/3*columns;
                        for(int x=Math.Max(1,left);x<right;x++){
                            int p=row+x,c=pix[p],a=pix[p-1],b=pix[p-w];
                            if(c!=a&&CanvasPixels.Gap(c,a)>=32||c!=b&&CanvasPixels.Gap(c,b)>=32)fine[off+x/3]++;
                        }
                    }
                }
            }
            if(compare&&scanned*4>w*h*3)skip=3;
            Scanned+=scanned;Avoided+=w*h-scanned;prior=pix;
            if(scanned==0&&shapes!=null)return shapes;
            if(scanned<w*h)Updates++;Maps++;
            Array.Clear(coarse,0,coarse.Length);
            for(int y=0;y<(h+2)/3;y++){
                if((y&31)==0&&!live())throw new OperationCanceledException();
                int start=y*columns,dest=y/2*wide;
                for(int x=0;x<columns;x++)if(fine[start+x]!=0)coarse[dest+x/2]+=fine[start+x];
            }
            shapes=Components(w,h,3,(int[])fine.Clone(),live).Concat(Components(w,h,6,coarse,live)).ToArray();
            return shapes;
        }
    }
    static IEnumerable<Shape> Pyramids(CanvasPixels image,Func<bool> live){return new SearchIndex().Read(image,live);}

    static IEnumerable<Shape> Components(int w,int h,int size,int[] cells,Func<bool> live){
        int cols=(w+size-1)/size,rows=(h+size-1)/size;
        var queue=new int[cells.Length];
        for(int k=0;k<cells.Length;k++){
            if(cells[k]<2)continue;
            int count=1,edges=cells[k],left=cols,top=rows,right=0,bottom=0;queue[0]=k;cells[k]=0;
            for(int p=0;p<count;p++){
                if((p&1023)==0&&!live())throw new OperationCanceledException();
                int col=queue[p]%cols,line=queue[p]/cols;
                left=Math.Min(left,col);top=Math.Min(top,line);right=Math.Max(right,col+1);bottom=Math.Max(bottom,line+1);
                for(int y=Math.Max(0,line-1);y<=Math.Min(rows-1,line+1);y++)
                    for(int x=Math.Max(0,col-1);x<=Math.Min(cols-1,col+1);x++){
                        int idx=y*cols+x;if(cells[idx]<2)continue;
                        queue[count++]=idx;edges+=cells[idx];cells[idx]=0;
                    }
            }
            if(count<4||edges<18)continue;
            int pad=Math.Max(3,size/2);
            var box=Rectangle.FromLTRB(Math.Max(0,left*size-pad),Math.Max(0,top*size-pad),Math.Min(w,right*size+pad),Math.Min(h,bottom*size+pad));
            // Leave room for the outward rounding of normalized coordinates in Area().
            if(box.Width<12||box.Height<12||box.Width>294||box.Height>236||(box.Width+4)*(box.Height+4)>w*h/2)continue;
            int score=Math.Min(400,edges)*100/(box.Width+box.Height)+Math.Min(80,count);
            yield return new Shape{Box=box,Score=score};
        }
    }
    // Compare only similarly sized connected shapes. Small integer shifts account
    // for outward rounding and anti-aliased edges, not arbitrary scale changes.
    internal static object Relocate(CanvasPixels old,CanvasPixels next,Rectangle seed,Func<bool> live){
        Rectangle ignored;return Relocate(old,next,seed,live,out ignored);
    }
    internal static object Relocate(CanvasPixels old,CanvasPixels next,Rectangle seed,Func<bool> live,out Rectangle found,SearchIndex index=null,Rectangle hint=default(Rectangle)){
        found=Rectangle.Empty;if(index!=null)index.MissingOnly=false;
        if(!old.SameSize(next))throw new InvalidOperationException("窗口尺寸已变化。");
        var matches=new List<Tuple<int,Rectangle>>();int w=seed.Width,h=seed.Height;
        int stride=Math.Max(1,Math.Min(w,h)/36),effort=0,limit=9000000;
        var probes=new List<Point>();int edges=0;
        for(int j=1;j<h-1;j+=stride)for(int i=1;i<w-1;i+=stride){
            int pos=(seed.Y+j)*old.Width+seed.X+i;
            int a=old.ColorData[pos];bool edge=CanvasPixels.Gap(a,old.ColorData[pos-1])>=30||CanvasPixels.Gap(a,old.ColorData[pos-old.Width])>=30;
            if(edge)edges++;
            probes.Add(new Point(i,j));if(edge)probes.Add(new Point(i,j));
        }
        if(edges<8)return new{status="low-detail"};
        var candidates=index==null?Pyramids(next,live):index.Read(next,live);
        foreach(var shape in candidates){
            Rectangle box=shape.Box;
            if(Math.Abs(box.Width-w)>10||Math.Abs(box.Height-h)>10)continue;
            int cx=box.Left+(box.Width-w)/2,cy=box.Top+(box.Height-h)/2;
            int best=Int32.MaxValue;Rectangle bestBox=Rectangle.Empty;
            // Score the previous neighborhood first. A good local score only
            // bounds work; every other component still gets an independent test.
            if(!hint.IsEmpty&&Math.Abs(cx-hint.X)<=5&&Math.Abs(cy-hint.Y)<=5){
                int local=0;
                foreach(var pt in probes){
                    if(++effort>limit)return new{status="over-budget"};
                    int d=CanvasPixels.Gap(old.ColorData[(seed.Y+pt.Y)*old.Width+seed.X+pt.X],next.ColorData[(hint.Y+pt.Y)*next.Width+hint.X+pt.X]);
                    local+=Math.Min(80,d);if(local>18*probes.Count)break;
                }
                if(local<=18*probes.Count){best=local;bestBox=hint;}
            }
            for(int y=Math.Max(0,cy-5);y<=Math.Min(next.Height-h,cy+5);y++){
                if(!live())throw new OperationCanceledException();
                for(int x=Math.Max(0,cx-5);x<=Math.Min(next.Width-w,cx+5);x++){
                    if(bestBox.X==x&&bestBox.Y==y&&!bestBox.IsEmpty)continue;
                    bool earlier=y<bestBox.Y||y==bestBox.Y&&x<bestBox.X;
                    if(best==0&&!earlier)continue;
                    int score=0;
                    foreach(var pt in probes){
                        if(++effort>limit)return new{status="over-budget"};
                        int gap=CanvasPixels.Gap(old.ColorData[(seed.Y+pt.Y)*old.Width+seed.X+pt.X],next.ColorData[(y+pt.Y)*next.Width+x+pt.X]);
                        score+=Math.Min(80,gap);if(score>best||score==best&&!earlier||score>18*probes.Count)break;
                    }
                    if((score<best||score==best&&earlier)&&score<=18*probes.Count){best=score;bestBox=new Rectangle(x,y,w,h);}
                }
            }
            if(bestBox.IsEmpty)continue;
            int total=0;
            for(int y=0;y<h;y++)for(int x=0;x<w;x++){
                if(++effort>limit)return new{status="over-budget"};
                total+=CanvasPixels.Gap(old.ColorData[(seed.Y+y)*old.Width+seed.X+x],next.ColorData[(bestBox.Y+y)*next.Width+bestBox.X+x]);
            }
            if(total<=13*w*h)matches.Add(Tuple.Create(total,bestBox));
        }
        if(matches.Count==0){if(index!=null)index.MissingOnly=true;return new{status="missing"};}
        var top=matches.OrderBy(x=>x.Item1).First();
        if(matches.Any(v=>Math.Abs(v.Item2.X-top.Item2.X)>3||Math.Abs(v.Item2.Y-top.Item2.Y)>3)){
            // Only the explicit two-picture inspection may surface alternatives.
            // Program searches still fail closed and never receive a winning box.
            if(index!=null)return new{status="ambiguous"};
            var distinct=new List<Rectangle>();bool more=false;
            foreach(var pair in matches.OrderBy(v=>v.Item1)){
                if(!live())throw new OperationCanceledException();
                var r=pair.Item2;
                if(distinct.Any(box=>Math.Abs(box.X-r.X)<=3&&Math.Abs(box.Y-r.Y)<=3))continue;
                if(distinct.Count==4){more=true;break;}distinct.Add(r);
            }
            return new{status="ambiguous",alternatives=distinct.OrderBy(v=>v.Y).ThenBy(v=>v.X).Select(r=>next.Box(r)).ToArray(),more};
        }
        found=top.Item2;
        return new{status="candidate",region=next.Box(top.Item2),meanGap=Math.Round((double)top.Item1/(w*h),2)};
    }
    internal static object Difference(CanvasPixels prior,CanvasPixels frame,Func<bool> live){
        if(!prior.SameSize(frame))return null;
        int width=frame.Width,height=frame.Height,total=0;
        var cells=new List<Tuple<Rectangle,int,double>>();
        for(int j=0;j<10;j++){
            if(!live())throw new OperationCanceledException();
            for(int i=0;i<12;i++){
                var box=Rectangle.FromLTRB(i*width/12,j*height/10,(i+1)*width/12,(j+1)*height/10);
                int count=0,x0=box.Right,x1=box.Left,y0=box.Bottom,y1=box.Top;
                for(int y=box.Top;y<box.Bottom;y++)for(int x=box.Left;x<box.Right;x++){
                    int p=y*width+x;if(CanvasPixels.Gap(prior.ColorData[p],frame.ColorData[p])<26)continue;
                    count++;x0=Math.Min(x0,x);x1=Math.Max(x1,x+1);y0=Math.Min(y0,y);y1=Math.Max(y1,y+1);
                }
                total+=count;
                if(count>=4)cells.Add(Tuple.Create(Rectangle.FromLTRB(x0,y0,x1,y1),count,Math.Round((double)count/(box.Width*box.Height),4)));
            }
        }
        var changed=cells.OrderByDescending(c=>c.Item2).Take(12).Select(c=>new{region=frame.Box(c.Item1),pixels=c.Item2,share=c.Item3}).ToArray();
        return new{prior=prior.Id,elapsedMs=(frame.Taken-prior.Taken)*1000/System.Diagnostics.Stopwatch.Frequency,
            ratio=Math.Round((double)total/(width*height),6),cells=changed,omitted=Math.Max(0,cells.Count-changed.Length)};
    }
    internal static object Describe(CanvasPixels image,Func<bool> live){
        var candidates=Pyramids(image,live).OrderByDescending(x=>x.Score);
        var kept=new List<Shape>();bool truncated=false;
        foreach(var x in candidates){
            if(!live())throw new OperationCanceledException();
            if(kept.Any(old=>Overlap(x.Box,old.Box)))continue;
            if(kept.Count==48){truncated=true;break;}
            x.Signature=Signature(image,x.Box);kept.Add(x);
        }
        var order=kept.OrderBy(x=>x.Box.Top/12).ThenBy(x=>x.Box.Left).ToArray();
        var proposals=order.Select((x,i)=>new{number=i+1,region=image.Box(x.Box),
            similar=order.Select((v,n)=>Similar(v,x)?n+1:0).Where(n=>n>0).Take(4).ToArray()}).ToArray();
        return new{proposals,truncated};
    }
}
