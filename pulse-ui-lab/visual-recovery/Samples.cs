using System;
using System.Diagnostics;
using System.Collections.Generic;
using System.Web.Script.Serialization;

class Samples {
    const int W=640,H=360;
    static readonly int[][] icons={
        new[]{0,24,56,126,114,48,28,0},
        new[]{0,24,36,66,66,36,24,0},
        new[]{0,66,66,90,90,126,36,0},
        new[]{0,60,66,90,82,98,60,0},
        new[]{0,64,96,112,120,124,126,0},
        new[]{0,16,56,124,16,16,124,0},
        new[]{0,126,64,88,90,2,126,0},
        new[]{0,28,36,100,124,16,56,0},
    };
    static void Glyph(byte[] data,int index,int dx,int dy,int style){
        for(int y=0;y<64;y++)for(int x=0;x<64;x++){
            int i=(96+x+dx+W*(45+y+dy))*4;
            int a=x/8,b=y/8;
            if(style==1)a=7-a;
            if(style==2)b=7-b;
            if(style==3){int tmp=a;a=b;b=7-tmp;}
            if(style==4&&x<25)continue;
            if(style==5&&x>=30&&x<33)continue;
            bool lit=(icons[index][b]&(1<<(7-a)))!=0;
            int v=lit?232:29;
            if(style==6)v-=21;
            if(style==7)v=lit?90:55;
            if(style==8)v=255-v;
            if(style==9)v+=(x*131+y*17)%31-15;
            data[i]=data[i+1]=data[i+2]=(byte)v;
            if(lit&&style==10){data[i]=35;data[i+1]=225;data[i+2]=171;}
        }
    }
    static Dictionary<string,object> Describe(int kind){
        var data=new byte[W*H*4];Glyph(data,kind,0,0,0);var rgb=new int[768];
        for(int k=0;k<256;k++){int i=4*(98+k%16*4+W*(47+k/16*4));
            for(int p=0;p<3;p++)rgb[k*3+p]=data[i+2-p];}
        var dense=new int[32*32*3];
        for(int k=0;k<1024;k++){int i=4*(97+k%32*2+W*(46+k/32*2));
            for(int p=0;p<3;p++)dense[k*3+p]=data[i+2-p];}
        var s=new JavaScriptSerializer();var result=Exemplar.Describe(rgb,new[]{150,125,250,303},W,H,dense);
        if(result==null)throw new Exception("reference missing");
        return (Dictionary<string,object>)s.DeserializeObject(s.Serialize(result));
    }
    static void Main(){
        var all=new List<object>();var data=new byte[4*W*H];
        if(Exemplar.Describe(new int[768],new[]{0,0,200,200},W,H)!=null)throw new Exception("flat");
        for(int kind=0;kind<icons.Length;kind++){
            var patch=Describe(kind);
            int radius=6;foreach(string evidence in new[]{"plain","color","edge","both"}){
                var spec=new Dictionary<string,object>{{"radius",radius},{"patches",new[]{patch}}};
                if(evidence!="plain")spec.Add("evidence",evidence);
                var matcher=new Exemplar(spec);matcher.Prepare(W,H);
                for(int style=0;style<=11;style++){
                    for(int shift=0;shift<=(style==0?12:0);shift++){
                        Array.Clear(data,0,data.Length);
                        for(int y=20;y<132;y++)for(int x=75;x<185;x++){
                            int i=4*(y*W+x);data[i]=data[i+1]=data[i+2]=29;
                        }
                        Glyph(data,style==11?(kind+1)%icons.Length:kind,shift,-shift,style);
                        string state=matcher.Match(data);
                        var clock=Stopwatch.StartNew();for(int n=0;n<12;n++)matcher.Match(data);clock.Stop();
                        all.Add(new{kind,evidence,style,shift,state,rejectedBy=matcher.RejectedBy,us=clock.Elapsed.TotalMilliseconds*1000/12});
                    }
                }
            }
        }
        Console.WriteLine(new JavaScriptSerializer{MaxJsonLength=2000000}.Serialize(new{icons,all}));
    }
}
