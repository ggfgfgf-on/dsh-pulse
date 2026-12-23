// Causal 16 kHz mono reference, already aligned by a trusted producer. No
// device or speech permissions. Only a small residual summary is published.
export class EchoReducer {
  #history=new Float64Array(256);#w=new Float64Array(256);#ptr=0;#energy=0
  #before=0;#after=0;#ref=0;#samples=0;#blocks=0;#overlap=0;#run=0;#maxRun=0
  #inSum=0;#outSum=0;#refSum=0;#cross=0;#fit=0;#frozen=false
  step(sample,reference){
    const ring=this.#history,w=this.#w,at=(this.#ptr+1)&255
    this.#ptr=at;this.#energy=Math.max(0,this.#energy+reference**2-ring[at]**2);ring[at]=reference
    let estimate=0
    for(let k=0;k<w.length;k++)estimate+=w[k]*ring[(at-k)&255]
    const residual=sample-estimate
    if(!this.#frozen && this.#energy>.002){
      const update=.55*residual/(this.#energy+.001)
      for(let k=0;k<w.length;k++)w[k]+=update*ring[(at-k)&255]
    }
    this.#samples++;this.#inSum+=sample*sample;this.#outSum+=residual**2;this.#refSum+=reference**2
    this.#fit+=estimate**2;this.#cross+=estimate*sample
    if(this.#samples%256===0){
      // Skip the initial adaptation; only describe an overlap candidate after
      // multiple blocks of residual energy alongside an actual reference.
      const ready=this.#samples>=4096 && this.#refSum>.002
      const coherence=this.#cross/Math.sqrt(this.#fit*this.#inSum+1e-15)
      const strong=ready && this.#fit>.002 && this.#outSum>Math.max(.005,this.#inSum*.12) && coherence<.94
      this.#run=strong?this.#run+1:0;this.#maxRun=Math.max(this.#run,this.#maxRun)
      this.#frozen=strong && this.#run<9
      if(ready){
        this.#before+=this.#inSum;this.#after+=this.#outSum;this.#ref+=this.#refSum;this.#blocks++
        if(strong)this.#overlap++
      }
      this.#inSum=this.#outSum=this.#refSum=this.#cross=this.#fit=0
    }
    return Math.min(1,Math.max(-1,residual))
  }
  summary(){
    const ready=this.#ref>0 && this.#before>1e-6
    return {reference:"aligned-mono",analysedMs:this.#blocks*16,overlapMs:this.#overlap*16,
      residualReductionDb:ready?Math.round(100*Math.log10(this.#before/Math.max(1e-12,this.#after)))/10:null,
      overlapCandidate:ready&&this.#blocks>=3?this.#maxRun>=3:null,command:false}
  }
  close(){this.#history.fill(0);this.#w.fill(0)}
}
