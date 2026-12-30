// Check the wire representation. A property named like a keyword is legal;
// only keys at schema nodes are constrained. References shared by two paths
// are deliberately counted twice, just as the provider receives them.
const types=new Set(["object","array","string","number","integer","boolean"])
const keywords=new Set(["type","properties","required","items","additionalProperties","description",
  "enum","minItems","maxItems","minimum","maximum","minLength","maxLength","pattern"])
const object=o=>o!==null&&typeof o==="object"&&!Array.isArray(o)
const unique=a=>Array.isArray(a)&&a.length===new Set(a).size

export function inspectParameters({name,parameters}){
  const issues=[]
  const issue=(path,reason)=>issues.push({path,reason})
  let nodes=0,arrays=0,depth=0,bytes=0
  function visit(s,path,d){
    if(!object(s)){issue(path,"not-schema");return}
    nodes++;depth=Math.max(depth,d)
    for(const key of Object.keys(s))if(!keywords.has(key))issue(path+"."+key,"unsupported-keyword")
    if(!Object.keys(s).length&&d>0)return
    if(!types.has(s.type)||!d&&s.type!=="object")issue(path,"type")
    if(s.enum!==undefined&&(!unique(s.enum)||!s.enum.length||s.enum.some(v=>
      s.type==="integer"?!Number.isInteger(v):typeof v!==s.type)))issue(path+".enum","enum")
    if(s.type==="array"){
      arrays++;visit(s.items,path+"[]",d+1)
    }else if(s.items!==undefined)issue(path+".items","wrong-type")
    const props=s.properties??{}
    if(s.properties!==undefined&&(!object(s.properties)||s.type!=="object"))issue(path+".properties","wrong-type")
    if(object(props))for(const [k,v] of Object.entries(props))visit(v,path+"."+k,d+1)
    if(s.required!==undefined&&(!unique(s.required)||s.required.some(k=>typeof k!=="string"||!Object.hasOwn(props,k))))
      issue(path+".required","unknown-or-duplicate")
    if(object(s.additionalProperties))visit(s.additionalProperties,path+".*",d+1)
    else if(s.additionalProperties!==undefined&&typeof s.additionalProperties!=="boolean")issue(path,"additional-properties")
    for(const [low,high,kind] of [["minLength","maxLength","string"],["minItems","maxItems","array"],["minimum","maximum","number"]]){
      const range=kind==="number"
      for(const field of [low,high])if(s[field]!==undefined&&(
        s.type!==kind&&!(range&&s.type==="integer")||!Number.isFinite(s[field])||
        !range&&(!Number.isSafeInteger(s[field])||s[field]<0)))issue(path+"."+field,"invalid-limit")
      if(s[low]>s[high])issue(path,"inverted-limits")
    }
  }
  try{
    const json=JSON.stringify(parameters);bytes=Buffer.byteLength(json)
    visit(JSON.parse(json),name,0)
  }catch{issue(name,"not-serializable")}
  return {name,ok:issues.length===0,bytes,nodes,arrays,depth,issues}
}
