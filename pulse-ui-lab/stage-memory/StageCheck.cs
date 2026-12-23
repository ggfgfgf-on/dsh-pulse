using System;
using System.Collections.Generic;
using System.Web.Script.Serialization;

class StageCheck {
    const int W=640,H=360;
    static readonly int[][] glyphs={
        new[]{0,0x3c,0x7e,0x72,0x66,0x3c,0x18,0},new[]{0,0x3c,0x7e,0x72,0,0,0,0},
        new[]{0,0x3c,0x7e,0x72,0x66,0,0,0},new[]{0,0x78,0x7c,0x4e,0x6e,0x38,0x08,0}};
    static bool Bright(int variant,int x,int y){return (glyphs[variant][y/8]&(128>>(x/8)))!=0;}
    static int[] Sample(int variant,int side){
        var result=new int[3*side*side];
        for(int y=0;y<side;y++)for(int x=0;x<side;x++){
            bool on=Bright(variant,(2*x+1)*32/side,(2*y+1)*32/side);int pos=(x+y*side)*3;
            result[pos]=on?244:21;result[pos+1]=on?190:30;result[pos+2]=on?65:43;
        }return result;
    }
    static object Patch(int variant){return Exemplar.Describe(Sample(variant,16),new[]{150,125,250,303},W,H,Sample(variant,32));}
    static Exemplar Setup(bool twin=false){
        var js=new JavaScriptSerializer();
        var native=js.Deserialize<Dictionary<string,object>>(js.Serialize(new{radius=6,evidence="both",patches=new[]{Patch(0),Patch(1),Patch(2)},
            stages=new{samples=new[]{Patch(1),Patch(2)},alternatives=new[]{Patch(twin?0:3)},hideMs=48}}));
        var ex=new Exemplar(native);ex.Prepare(W,H);return ex;
    }
    static void Expect(Exemplar e,int glyph,int dx,int dy,double t,int want,string state){
        byte[] pixels=new byte[W*H*4];
        for(int y=0;y<64&&glyph>=0;y++)for(int x=0;x<64;x++){
            int k=4*((45+y+dy)*W+96+dx+x);bool on=Bright(glyph,x,y);
            pixels[k]=(byte)(on?65:43);pixels[k+1]=(byte)(on?190:30);pixels[k+2]=(byte)(on?244:21);
        }
        string got=e.Match(pixels,t);if(e.Stage!=want||got!=state){Console.Error.WriteLine(t+": "+e.Stage+" "+got+" wanted "+want+" "+state);Environment.Exit(2);}
    }
    static void Main(){
        var e=Setup();Expect(e,3,-6,-6,0,4,"present");
        foreach(var t in new[]{8.333,16.666,29.167,41.667})Expect(e,-1,0,0,t,0,"absent");
        Expect(e,1,2,2,54.167,1,"ambiguous");Expect(e,2,2,2,68,2,"ambiguous");Expect(e,0,2,2,90,3,"present");
        Expect(e,-1,0,0,100,0,"absent");Expect(e,1,-6,-6,108,1,"ambiguous");
        Expect(e,2,6,6,123,0,"ambiguous");
        e=Setup();Expect(e,2,-6,0,0,2,"ambiguous");Expect(e,-1,0,0,10,0,"absent");Expect(e,2,6,0,47,0,"ambiguous");
        e=Setup();Expect(e,2,-6,0,0,2,"ambiguous");Expect(e,-1,0,0,10,0,"absent");Expect(e,2,6,0,49,2,"ambiguous");
        Expect(Setup(true),0,0,0,10,0,"ambiguous");Console.WriteLine("passed: next-round, same-round, short-blank, expired-blank, collision");
    }
}
