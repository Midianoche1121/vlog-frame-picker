import model from './diagnostic-neighborhood.mjs?edition=102';
import {referenceInput,scanReferenceTag} from './scan-reference.mjs?edition=102';

const decode=string=>new Float32Array(Uint8Array.from(atob(string),c=>c.charCodeAt(0)).buffer);
let refs,weights;
const cache=new WeakMap();
function evidence(editorial){
  if(cache.has(editorial))return cache.get(editorial);
  const v=referenceInput(editorial);
  if(!v)return null;
  if(!refs){refs=decode(model.refs);weights=decode(model.weights);}
  const scores=Float64Array.from(model.prior),near=new Float64Array(model.count);
  for(let i=0;i<model.count;i++){
    let s=0;
    for(let j=0;j<model.dimension;j++)s+=v[j]*refs[i*model.dimension+j];
    near[i]=Math.min(1,Math.max(-1,s));const k=Math.exp(-model.h*(1-near[i]));
    for(let j=0;j<scores.length;j++)scores[j]+=k*weights[i*scores.length+j];
  }
  const r=Array.from(scores,(_,i)=>i).sort((a,b)=>scores[b]-scores[a]),winner=scores[r[0]]>=model.minimum&&scores[r[0]]-scores[r[1]]>=model.margin?r[0]:null;
  const top=model.new_indices.map((id,pos)=>({s:near[id],i:pos})).sort((a,b)=>b.s-a.s).slice(0,5),value=new Float64Array(scores.length);let scale=0;
  for(const t of top){const w=Math.exp(18*(t.s-top[0].s));scale+=w;for(let j=0;j<value.length;j++)value[j]+= w*(.75*((model.new_masks[t.i]>>j)&1)+.25*(model.new_primary[t.i]===j));}
  const out={winner,indexSimilarity:top[0].s,support:value.map(v=>v/scale)};cache.set(editorial,out);return out;
}
export function diagnosticSubject(editorial,original){
  const prior=scanReferenceTag(editorial)??original;
  if(!editorial||!model.gate)return prior;
  const data=evidence(editorial);if(!data)return prior;
  const before=model.classes.indexOf(prior),proposed=data.winner??model.classes.indexOf(original);
  return before!==proposed&&data.indexSimilarity>=model.gate[0]&&data.support[proposed]-data.support[before]>=model.gate[1]?model.classes[proposed]:prior;
}
