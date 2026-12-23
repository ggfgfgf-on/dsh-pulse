// Pure canvas pixels: no selector, application state, fixture coordinates or event input.
function locateBlue(rgba,width,height){
  const matches=new Uint8Array(width*height),queue=new Int32Array(width*height),boxes=[]
  for(let i=0;i<matches.length;i++){
    const b=4*i,r=rgba[b],g=rgba[b+1],v=rgba[b+2]
    matches[i]=v>=155&&v>r+75&&v>g+45&&g>r+25?1:0
  }
  for(let i=0;i<matches.length;i++){
    if(!matches[i])continue
    let x0=width,y0=height,x1=0,y1=0,n=1;queue[0]=i;matches[i]=0
    const put=j=>{if(matches[j]){matches[j]=0;queue[n++]=j}}
    for(let h=0;h<n;h++){
      const at=queue[h],x=at%width,y=Math.floor(at/width)
      x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y)
      if(x>0)put(at-1);if(x<width-1)put(at+1);if(y>0)put(at-width);if(y<height-1)put(at+width)
    }
    const w=x1-x0+1,h=y1-y0+1
    if(w>=14&&h>=14&&n>.9*w*h&&w/h>.81&&w/h<1.24)boxes.push([x0,y0,x1+1,y1+1])
  }
  return boxes
}
function readCanvas(el){
  const at=performance.now(),w=el.width,h=el.height,p=el.getContext("2d").getImageData(0,0,w,h).data
  const boxes=locateBlue(p,w,h);let green=0
  for(let i=0;i<p.length;i+=4)if(p[i+1]>148&&p[i]+70<p[i+1]&&p[i+2]+45<p[i+1])green++
  const bounds=el.getBoundingClientRect(),box=boxes.length===1?boxes[0]:null
  const xy=box?[bounds.left+(box[0]+box[2])*bounds.width/(2*w),bounds.top+(box[1]+box[3])*bounds.height/(2*h)]:null
  return {at,boxes,green,xy,work:performance.now()-at}
}
