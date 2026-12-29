// Optional, clip-level acoustic evidence for a calibrated, ordered microphone pair.
// It identifies neither the speaker nor the words. An omitted option preserves the old path.
export class FrontEvidence {
  constructor(spacingMm,degrees){
    if(!Number.isFinite(spacingMm)||spacingMm<80||spacingMm>300||!Number.isInteger(degrees)||degrees<10||degrees>45)
      throw Error("front needs a calibrated 80–300 mm microphone pair and an integer half-angle of 10–45 degrees")
    this.degrees=degrees;this.spacing=spacingMm
    const delay=spacingMm*16000/343000
    this.limit=Math.ceil(delay);this.center=Math.floor(delay*Math.sin(degrees*Math.PI/180))
    this.reset()
  }
  reset(){
    this.active=this.central=this.side=this.uncertain=this.identical=this.run=this.longest=0
    this.left=this.right=this.moves=this.streak=0;this.region=this.confirmed=null
  }
  #direction(zone){
    if(zone===null||zone!==this.region)this.streak=0
    this.region=zone
    if(zone===null||++this.streak<2)return
    if(this.confirmed!==null&&this.confirmed!==zone)this.moves++
    this.confirmed=zone
  }
  observe(left,right){
    if(left.length!==256||right.length!==256)throw Error("Expected a full stereo block")
    let l=0,r=0,diff=0
    for(let i=0;i<256;i++){l+=left[i]*left[i];r+=right[i]*right[i];diff+=(left[i]-right[i])**2}
    if(Math.max(l,r)<.003){this.run=0;this.#direction(null);return}
    this.active++
    if(diff<1e-9){this.identical++;this.run=0;this.#direction(null);return}
    if(Math.min(l,r)<.002||Math.max(l,r)>9*Math.min(l,r)){this.uncertain++;this.run=0;this.#direction(null);return}
    // First differences reduce broad speech correlations. Compare the best in-cone
    // and out-of-cone alignments; a tie or weak correlation is not evidence.
    let inside=-1,outside=-1,shiftAt=0
    for(let shift=-this.limit;shift<=this.limit;shift++){
      let xy=0,xx=0,yy=0
      for(let i=this.limit+1;i<256-this.limit;i++){
        const x=left[i]-left[i-1],y=right[i+shift]-right[i+shift-1]
        xy+=x*y;xx+=x*x;yy+=y*y
      }
      const score=xy/Math.sqrt(xx*yy+1e-16)
      if(Math.abs(shift)<=this.center)inside=Math.max(inside,score)
      else if(score>outside){outside=score;shiftAt=shift}
    }
    if(inside>=.70&&inside-outside>=.10){this.central++;this.#direction("center");this.longest=Math.max(this.longest,++this.run);return}
    this.run=0
    if(outside>=.70&&outside-inside>=.10){
      this.side++;if(shiftAt<0)this.left++;else this.right++
      this.#direction(shiftAt<0?"negative":"positive")
    }else{this.uncertain++;this.#direction(null)}
  }
  report(quality){
    const a=this.active,f=this.central,s=this.side
    // Short alternating side bursts may never produce a stable two-block direction.
    const mixed=this.moves>0||f>=2&&s>=2||this.left>=2&&this.right>=2
    const status=quality!=="usable"||a<4?"insufficient":this.identical*2>=a?"duplicated":
      mixed?"mixed":s>=4&&s>=a*.55?"off-axis":
      !this.identical&&!s&&this.longest>=3&&f>=4&&f>=a*.65?"front":"uncertain"
    return {status,halfAngle:this.degrees,spacingMm:this.spacing,activeBlocks:a,frontBlocks:f,sideBlocks:s,
      unclearBlocks:this.uncertain,duplicatedBlocks:this.identical,longestFrontMs:this.longest*16,
      negativeLagBlocks:this.left,positiveLagBlocks:this.right,directionChanges:this.moves,
      mixedDirection:mixed,speakerCount:null,
      scope:"clip",speakerVerified:false,command:false}
  }
}

export function restrictClip(report){
  const h=report.audioHistory
  if(!h?.front)return
  if(report.status==="incomplete"||!h.current||h.coverage?.complete===false)h.front.status="insufficient"
  if(h.front.status!=="front")report.interpretationWithheld="front-"+h.front.status
}
