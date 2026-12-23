// Build a mock UI from known world-space centers, then express the geometry in
// local coordinates. The oracle comes from the scene *before* layout encoding.
export function holdout(seed) {
  let state = seed
  const draw = n => {state = (Math.imul(state,1664525)+1013904223) >>> 0; return state % n}
  const cx = 120 + draw(360), cy = 40 + draw(200)
  const color = ["green","amber","red"][draw(3)]
  const mode = seed % 6
  const group = (node,levels) => {
    for (let i=0;i<levels;i++) {
      const x=draw(50)-20, y=draw(60)-20, scale=[.5,1,2,4][draw(4)]
      const inner={...node,x:(node.x-x)/scale,y:(node.y-y)/scale}
      if (inner.shape==="group") inner.scale/=scale
      else {inner.w/=scale;inner.h/=scale}
      node={x,y,scale,shape:"group",nodes:[inner]}
    }
    return node
  }
  const rect=(shape,x,y,extra={})=>({shape,x:x-6,y:y-4,w:12,h:8,...extra})
  const nodes=[rect("lamp",cx+40,cy+12,{color:"red"}),rect("dot",cx-30,cy)]
  if(mode!==2) nodes.push(rect("pin",cx-50,cy))
  if(mode===3) nodes.push(rect("pin",cx-60,cy+18))
  if(mode!==4) nodes.push(rect("lamp",cx,cy+(mode===5?2:0),{color}))
  if(mode===1) nodes.push(rect("lamp",cx+60,cy-1,{color:"green"}))
  nodes.push({...group(rect("lamp",cx+14,cy,{color:"red"}),1),hidden:true})
  for(let j=nodes.length-1;j>0;j--){const k=draw(j+1);[nodes[j],nodes[k]]=[nodes[k],nodes[j]]}
  return {name:"case-"+seed, input:{nodes:nodes.map(n=>group(n,1+draw(3)))},
    expected:mode===0 || mode===5 ? {color,center:[cx,cy+(mode===5?2:0)]} : null}
}
