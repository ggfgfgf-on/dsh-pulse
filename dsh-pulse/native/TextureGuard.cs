using System;
using System.Collections;
using System.Drawing;

// A guard is deliberately local: it can veto an observation, never certify the whole frame.
internal sealed class TextureGuard {
    const int Columns=24,Rows=16,Count=Columns*Rows;
    readonly int[] area=new int[4],sample=new int[Count],reference=new int[Count];
    int mean;bool pinned;
    internal TextureGuard(object rectangle){
        int i=0;foreach(var coord in (IEnumerable)rectangle){
            if(i>=4||!(coord is int)||(int)coord<0||(int)coord>1000)throw new ArgumentException();
            area[i++]=(int)coord;
        }
        if(i!=4||area[0]>=area[2]||area[1]>=area[3])throw new ArgumentException();
    }
    internal Rectangle Bounds(int width,int height){
        // Coordinates are relative to the processed crop, never to another part of the desktop.
        var b=Rectangle.FromLTRB((area[0]*width+999)/1000,(area[1]*height+999)/1000,area[2]*width/1000,area[3]*height/1000);
        if(b.Width<Columns||b.Height<Rows)throw new InvalidOperationException("anchorSize");
        return b;
    }
    internal string Check(byte[] pixels,int width,int height){
        var b=Bounds(width,height);int total=0,edges=0;
        for(int j=0;j<Rows;j++){
            int y=b.Top+(2*j+1)*b.Height/(2*Rows);
            for(int i=0;i<Columns;i++){
                int x=b.Left+(2*i+1)*b.Width/(2*Columns),offset=4*(y*width+x),k=j*Columns+i;
                int v=(29*pixels[offset]+150*pixels[offset+1]+77*pixels[offset+2])>>8;
                total+=v;sample[k]=v;
                if(i>0&&Math.Abs(v-sample[k-1])>=32)edges++;
                if(j>0&&Math.Abs(v-sample[k-Columns])>=32)edges++;
            }
        }
        if(edges<24)return "flat";
        int current=total/Count;
        if(!pinned){Array.Copy(sample,reference,Count);mean=current;pinned=true;return "ok";}
        int sum=0,large=0;
        for(int k=0;k<Count;k++){
            int err=Math.Abs((sample[k]-current)-(reference[k]-mean));sum+=err;if(err>55)large++;
        }
        return sum>Count*18||large*10>Count?"changed":"ok";
    }
}
