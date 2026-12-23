using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;

// The optional detail contains two colour differences and scan-line crossing counts, never RGB pixels.
internal sealed class Exemplar {
    const int Side=16,Count=Side*Side;
    static int Luma(int r,int g,int b){return (77*r+150*g+29*b)>>8;}
    static void Profile(int[] rgb,int[] transitions,int[] chroma){
        int lo=255,hi=0;
        for(int k=0;k<rgb.Length;k+=3){
            int level=Luma(rgb[k],rgb[k+1],rgb[k+2]);lo=Math.Min(lo,level);hi=Math.Max(hi,level);
        }
        Array.Clear(transitions,0,64);int red=0,blue=0,count=0,previous=0;
        for(int y=0;y<32;y++){
            int row=0;
            for(int x=0;x<32;x++){
                int k=(32*y+x)*3;
                if(2*Luma(rgb[k],rgb[k+1],rgb[k+2])>=lo+hi){
                    row|=1<<x;red+=rgb[k]-rgb[k+1];blue+=rgb[k+2]-rgb[k+1];count++;
                }
                if(x!=0&&(((row>>x)^(row>>(x-1)))&1)!=0)transitions[y]++;
                if(y!=0&&((row^previous)&(1<<x))!=0)transitions[x+32]++;
            }
            previous=row;
        }
        chroma[0]=red/Math.Max(1,count);chroma[1]=blue/Math.Max(1,count);
    }
    internal static object Describe(int[] rgb,int[] box,int width,int height,int[] dense=null){
        int[] values=new int[Count];int lo=255,hi=0;
        for(int i=0;i<Count;i++){
            int v=Luma(rgb[3*i],rgb[3*i+1],rgb[3*i+2]);values[i]=v;
            lo=Math.Min(lo,v);hi=Math.Max(hi,v);
        }
        if(hi-lo<48)return null;
        var hex=new char[Count/4];int light=0,edges=0;
        for(int i=0;i<Count;i+=4){
            int nibble=0;
            for(int j=i;j<i+4;j++){
                bool bit=values[j]*2>=hi+lo;
                if(bit){light++;nibble|=1<<(j-i);}
                if(j%Side>0&&bit!=(values[j-1]*2>=hi+lo))edges++;
                if(j>=Side&&bit!=(values[j-Side]*2>=hi+lo))edges++;
            }
            hex[i/4]="0123456789abcdef"[nibble];
        }
        if(light<20||light>Count-20||edges<16)return null;
        int aspect=(int)Math.Round(width*10000.0/height);string bits=new string(hex);
        if(dense==null)return new{box,aspect,bits};
        int[] transitions=new int[64],chroma=new int[2];Profile(dense,transitions,chroma);
        return new{box,aspect,bits,detail=new{transitions,chroma}};
    }
    sealed class Patch {
        readonly int[] region,offsets=new int[Count],lum=new int[Count];
        readonly bool[] bright=new bool[Count];
        readonly int aspect,radius,limit;
        int stride;
        readonly int[] detailOffsets,colors,counts,dense,measured,tint;
        readonly bool checkColor,checkEdge;
        internal string Reject {get;private set;}
        internal string Grade {get;private set;}
        internal int HitX,HitY;internal bool Textured;
        readonly bool graded;readonly bool[] priorPartial;
        int priorX,priorY;bool continuing;int distance,colorError;
        internal Patch(Dictionary<string,object> data,int r,string evidence,bool grade){
            graded=grade;if(grade)priorPartial=new bool[Count];
            if(evidence!=null){
                checkColor=evidence=="color"||evidence=="both";checkEdge=evidence=="edge"||evidence=="both";
                var f=(Dictionary<string,object>)data["detail"];
                colors=((IEnumerable)f["chroma"]).Cast<int>().ToArray();counts=((IEnumerable)f["transitions"]).Cast<int>().ToArray();
                if(!checkColor&&!checkEdge||colors.Length!=2||counts.Length!=64||colors.Any(x=>x< -255||x>255)||counts.Any(x=>x<0||x>31))throw new ArgumentException();
                detailOffsets=new int[1024];dense=new int[3072];measured=new int[64];tint=new int[2];
            }
            radius=r;aspect=(int)data["aspect"];string bits=(string)data["bits"];
            region=((IEnumerable)data["box"]).Cast<int>().ToArray();
            if(aspect<=0||region.Length!=4||region.Any(x=>x<0||x>1000)||bits.Length!=64)throw new ArgumentException();
            int light=0;
            for(int i=0;i<Count;i++){
                int nibble="0123456789abcdef".IndexOf(bits[i/4]);if(nibble<0)throw new ArgumentException();
                if((nibble&(1<<(i%4)))!=0){bright[i]=true;light++;}
            }
            if(light<20||light>Count-20)throw new ArgumentException();
            limit=Math.Min(16,Math.Min(light,Count-light)/4);
        }
        internal int[] CurrentBox(int width,int height){
            int dx=(int)Math.Round(HitX*1000.0/width),dy=(int)Math.Round(HitY*1000.0/height);
            return new[]{region[0]+dx,region[1]+dy,region[2]+dx,region[3]+dy};
        }
        internal void Prepare(int width,int height){
            double w=(region[2]-region[0])*width/1000.0,h=(region[3]-region[1])*height/1000.0;
            if(Math.Abs(width*10000.0/height-aspect)>.03*aspect||w<19.5||h<19.5||w>251||h>251||
               region[0]*width<1000*radius||region[1]*height<1000*radius||
               (1000-region[2])*width<1000*radius||(1000-region[3])*height<1000*radius)
                throw new InvalidOperationException("sampleGeometry");
            stride=width*4;
            if(detailOffsets!=null)for(int i=0;i<1024;i++){
                int x=(int)(region[0]*width/1000.0+(i%32+.5)*w/32);
                int y=(int)(region[1]*height/1000.0+(i/32+.5)*h/32);
                detailOffsets[i]=y*stride+x*4;
            }
            for(int i=0;i<Count;i++){
                int x=(int)(region[0]*width/1000.0+(i%Side+.5)*w/Side);
                int y=(int)(region[1]*height/1000.0+(i/Side+.5)*h/Side);
                offsets[i]=y*stride+x*4;
            }
        }
        string DetailMismatch(byte[] data,int delta){
            for(int i=0;i<detailOffsets.Length;i++){
                int k=detailOffsets[i]+delta;dense[3*i]=data[k+2];dense[3*i+1]=data[k+1];dense[3*i+2]=data[k];
            }
            Profile(dense,measured,tint);
            colorError=Math.Max(Math.Abs(colors[0]-tint[0]),Math.Abs(colors[1]-tint[1]));
            bool color=checkColor&&colorError>40;
            distance=0;for(int i=0;i<64;i++)distance+=Math.Abs(measured[i]-counts[i]);
            bool edge=checkEdge&&distance>14;
            return color?(edge?"both":"color"):edge?"edge":null;
        }
        internal void Interrupt(){continuing=false;Grade="other";}
        // Keep one local binary comparison only. The host sees a grade, not the samples or displacement.
        bool Compatible(int x,int y){return !continuing||Math.Abs(x-priorX)<=4&&Math.Abs(y-priorY)<=4;}
        void Partial(byte[] data,int x,int y){
            int delta=y*stride+x*4,lo=255,hi=0;
            DetailMismatch(data,delta);
            if(colorError>40||!Compatible(x,y)){Interrupt();return;}
            for(int i=0;i<Count;i++){
                int k=offsets[i]+delta,v=Luma(data[k+2],data[k+1],data[k]);lum[i]=v;
                lo=Math.Min(lo,v);hi=Math.Max(hi,v);
            }
            int changes=0;
            for(int i=0;i<Count;i++){
                bool bit=lum[i]*2>=lo+hi;if(bit!=priorPartial[i])changes++;priorPartial[i]=bit;
            }
            if(continuing&&changes>12){Interrupt();return;}
            if(!continuing){priorX=x;priorY=y;}
            continuing=true;Grade="partial";
        }
        // Check the centre first. A local match says nothing about duplicate icons elsewhere.
        internal string State(byte[] data){
            Textured=false;
            bool near=false;Reject=null;int best=Int32.MaxValue;
            Grade="other";int partial=49,px=0,py=0;
            for(int ring=0;ring<=radius;ring++)for(int y=-ring;y<=ring;y++)for(int x=-ring;x<=ring;x++){
                if(Math.Abs(y)!=ring&&Math.Abs(x)!=ring)continue;
                int delta=y*stride+x*4,lo=255,hi=0;
                for(int i=0;i<Count;i++){
                    int k=offsets[i]+delta;
                    int v=Luma(data[k+2],data[k+1],data[k]);lum[i]=v;
                    if(v<lo)lo=v;if(v>hi)hi=v;
                }
                if(hi-lo<48)continue;
                Textured=true;
                int wrong=0,tl=0,tr=0,bl=0,br=0;
                for(int i=0;i<Count&&wrong<=48;i++){
                    if((lum[i]*2>=lo+hi)==bright[i])continue;
                    wrong++;if(i<128){if(i%16<8)tl++;else tr++;}else{if(i%16<8)bl++;else br++;}
                }
                if(wrong<=limit&&tl<=7&&tr<=7&&bl<=7&&br<=7){
                    string reason=detailOffsets==null?null:DetailMismatch(data,delta);
                    if(reason==null){
                        Reject=null;
                        if(graded&&!Compatible(x,y)){Interrupt();return "ambiguous";}
                        Grade=graded&&wrong<=4&&distance<=8&&colorError<=20?"strong":"normal";
                        HitX=x;HitY=y;
                        continuing=false;return "present";
                    }
                    // Report the closest silhouette, not the last candidate visited by the spiral.
                    int penalty=2*wrong+(reason=="both"?1:0);
                    if(penalty<best){Reject=reason;best=penalty;}
                }
                if(wrong<=48)near=true;
                if(graded&&wrong<partial){partial=wrong;px=x;py=y;}
            }
            if(graded&&Reject==null&&partial<=40)Partial(data,px,py);else Interrupt();
            return near?"ambiguous":"absent";
        }
    }
    readonly Patch[] patches;
    readonly Patch[] phases;readonly int prefixCount,hideMs;
    int anchorX,anchorY;double lastMatch;bool held,canResume,blank;string rejection;
    internal readonly bool Motion,Record;
    internal string Travel {get;private set;}
    internal int[] CurrentBox(int width,int height){return phases[Stage-1].CurrentBox(width,height);}
    internal bool Staged {get{return phases!=null;}}
    internal int Stage {get;private set;}
    internal readonly bool Graded;
    internal string Grade {get{return patches[0].Grade;}}
    internal Exemplar(Dictionary<string,object> spec){
        int radius=(int)spec["radius"];if(radius<0||radius>8)throw new ArgumentException();
        string evidence=spec.ContainsKey("evidence")?(string)spec["evidence"]:null;
        Graded=spec.ContainsKey("grade")&&(bool)spec["grade"];
        Motion=spec.ContainsKey("motion")&&(bool)spec["motion"];Record=spec.ContainsKey("record")&&(bool)spec["record"];
        if((Record&&!Motion)||(Motion&&!spec.ContainsKey("stages")))throw new ArgumentException();
        patches=((IEnumerable)spec["patches"]).Cast<Dictionary<string,object>>().Select((p,i)=>new Patch(p,radius,i==0?evidence:null,i==0&&Graded)).ToArray();
        if(Graded&&(patches.Length!=3||evidence!="both"))throw new ArgumentException();
        if(patches.Length<1||patches.Length>3)throw new ArgumentException();
        if(spec.ContainsKey("stages")){
            if(Graded||patches.Length!=3||evidence!="both")throw new ArgumentException();
            var stages=(Dictionary<string,object>)spec["stages"];hideMs=(int)stages["hideMs"];
            var before=((IEnumerable)stages["samples"]).Cast<Dictionary<string,object>>().ToArray();
            var more=((IEnumerable)stages["alternatives"]).Cast<Dictionary<string,object>>().ToArray();
            if(before.Length<1||before.Length>3||more.Length>2||hideMs<0||hideMs>48)throw new ArgumentException();
            prefixCount=before.Length;phases=before.Select(v=>new Patch(v,radius,"both",false)).Concat(new[]{patches[0]})
                .Concat(more.Select(v=>new Patch(v,radius,"both",false))).ToArray();
        }
    }
    internal void Prepare(int w,int h){
        foreach(var p in patches)p.Prepare(w,h);
        if(Staged)foreach(var p in phases)if(p!=patches[0])p.Prepare(w,h);
    }
    internal int FailedReferences {get;private set;}
    internal string CheckReferences(byte[] pixels){
        if(patches.Length==1)return null;
        FailedReferences=0;
        for(int i=1;i<patches.Length;i++)if(patches[i].State(pixels)!="present")FailedReferences|=1<<(i-1);
        if(FailedReferences!=0){patches[0].Interrupt();held=false;blank=false;Stage=0;rejection=null;}
        return FailedReferences==0?"ok":"changed";
    }
    internal string RejectedBy {get{return Staged?rejection:patches[0].Reject;}}
    internal string Match(byte[] pixels,double stamp=0){
        if(!Staged)return patches[0].State(pixels);
        Travel="none";
        Stage=0;rejection=null;int found=-1;bool textured=false;
        // Classification never depends on which sample happened to be tested first.
        for(int i=0;i<phases.Length;i++){
            var q=phases[i];string state=q.State(pixels);textured|=q.Textured;
            if(state=="present"){
                if(found>=0){held=false;rejection=null;return "ambiguous";}
                found=i;
            }else if(q.Reject!=null)rejection=q.Reject;
        }
        if(found<0){
            if(textured||!canResume||stamp-lastMatch>hideMs)held=false;
            blank=held;
            return textured?"ambiguous":"absent";
        }
        rejection=null;var hit=phases[found];
        // A terminal cannot bridge a disappearance. Check expiry again on the returning frame.
        if(blank&&stamp-lastMatch>hideMs)held=false;
        blank=false;canResume=found<prefixCount;
        if(Motion){
            if(held&&(stamp<=lastMatch||stamp-lastMatch>48||Math.Abs(anchorX-hit.HitX)>5||Math.Abs(anchorY-hit.HitY)>5)){
                held=false;Travel="jump";return "ambiguous";
            }
            Travel=!held?"start":anchorX==hit.HitX&&anchorY==hit.HitY?"hold":"move";
            anchorX=hit.HitX;anchorY=hit.HitY;held=true;
        }else if(held&&(Math.Abs(anchorX-hit.HitX)>4||Math.Abs(anchorY-hit.HitY)>4)){held=false;return "ambiguous";}
        if(!held){anchorX=hit.HitX;anchorY=hit.HitY;held=true;}
        lastMatch=stamp;Stage=found+1;return found<prefixCount?"ambiguous":"present";
    }
}

sealed partial class Studio {
    void LearnSelection(Dictionary<string,object> packet,string source){
        string why="selection";object patch=null;
        try{
            if(!learnEnabled||!useClock||alarm==null||!previewAllowed||win==null||last==null||follow!=null||flash!=null||flashDraining||
               mic.Checked||waiting||applying||reading||pending!=null||identityPreview.Checked||story!=null||storyWorking)why="unavailable";
            else if(localSelection!=null&&pickedPatch!=null&&pickId==(int)packet["pickId"]&&ClockMs()<pickUntil){
                int[] ignored;var pin=new Surface.FollowPin{processBirth=(string)packet["birth"]};
                if(win.FollowIdentity(pin,out ignored)!="visual")why="binding";
                else{
                    bool view=packet.ContainsKey("view")&&true.Equals(packet["view"]);
                    patch=view?pickedPatch.View(localSelection):pickedPatch.Describe(localSelection,packet.ContainsKey("detail")&&true.Equals(packet["detail"]));
                    why=patch==null?"sampleWeak":null;
                    ForgetSelection();info.Text=patch==null?"选区纹理不足，请重新拖框。":view?"已提取量化外观。保存结果请看 DSH。":"已提取框内明暗轮廓。保存结果请看 DSH。";
                }
            }
        }catch{why="selection";patch=null;}
        Send(new{kind="follow-learned",id,source,reason=why,patch});
    }
}
