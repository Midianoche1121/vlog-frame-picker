import model from "./scan-reference-model.mjs?edition=102";

const semanticNames=["landscape","architecture","monument","sculpture","artifact","livingPerson","humanScene","food","animal","plant","ordinaryObject","museumDisplay","historicEnvironment","competingTourists","incidentalVisitors"];
const reasons=["landscape","city","portrait","documentary","detail","food"];
const cache=new WeakMap();
let references,weights;
function decode(encoded){
  return new Float32Array(Uint8Array.from(atob(encoded),character=>character.charCodeAt(0)).buffer);
}
function unit(values){
  let square=0;
  for(const x of values)square+=x*x;
  const length=Math.sqrt(square)||1;
  return Float32Array.from(values,x=>x/length);
}
export function referenceInput(editorial){
  const review=editorial?.review;
  if(review?.contentprint?.length!==192||!review.semantics)return null;
  const entries=Object.values(review.semantics);
  const mean=entries.reduce((sum,v)=>sum+v,0)/Math.max(1,entries.length);
  const cues=unit([...semanticNames.map(s=>11*((review.semantics[s]??0)-mean)),
                   ...reasons.map(s=>(review[s]??.5)-.5),
                   ...reasons.map(s=>(editorial["topic"+s[0].toUpperCase()+s.slice(1)]??.5)-.5)]);
  return unit([...unit(review.contentprint).map(v=>.88*v),...cues.map(v=>.48*v)]);
}
export function scanReferenceTag(editorial){
  if(!editorial)return null;
  if(cache.has(editorial))return cache.get(editorial);
  const input=referenceInput(editorial);
  if(!input)return null;
  if(!references){references=decode(model.refs);weights=decode(model.weights);}
  const scores=Float64Array.from(model.prior),nclass=scores.length,dimension=model.dimension;
  for(let n=0;n<model.count;n++){
    const start=n*dimension;
    let similarity=0;
    for(let j=0;j<dimension;j++)similarity+=input[j]*references[start+j];
    const kernel=Math.exp(-model.h*(1-Math.max(-1,Math.min(1,similarity))));
    for(let j=0;j<nclass;j++)scores[j]+=kernel*weights[n*nclass+j];
  }
  const order=Array.from(scores,(_,i)=>i).sort((a,b)=>scores[b]-scores[a]);
  const [a,b]=order;
  const tag=scores[a]>=model.minimum&&scores[a]-scores[b]>=model.margin?model.classes[a]:null;
  cache.set(editorial,tag);
  return tag;
}
export function lacksNewSubjectProof(previous,proposed,pick){
  if(previous===proposed)return false;
  if(proposed==="food")return !(Number.isFinite(pick.foodFit)&&pick.foodFit>=.86&&pick.foodFill>=.06&&pick.foodFill<=1.15);
  if(proposed==="portrait"){
    const proof=pick.portraitProof;
    return !(proof?.accepted&&proof.stable&&!proof.closed&&!proof.damaged&&!proof.incidental);
  }
  return false;
}
