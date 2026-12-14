import {displaySubject} from "./display-subject.mjs?edition=102";
import {loadReferences,supportedSubject,placeSubject} from "./subject-reference.mjs?edition=102";
import {loadTravelVision} from "./travel-vision.mjs?edition=109";
let weights;
function parameters(){
  weights??=fetch(new URL("./final-category-head.json",import.meta.url)).then(async response=>{
    if(!response.ok)throw Error("裁图题材参数暂未载入");
    const spec=await response.json();
    if(spec.dimension!==768||spec.models.length!==spec.classes.length||
       spec.models.some(h=>h.w.length!==spec.dimension||!Number.isFinite(h.b)))throw Error("裁图题材参数不完整");
    return spec;
  }).catch(error=>{weights=null;throw error;});
  return weights;
}
export function categoryFor(spec,embedding,previous){
  if(!spec.rule.sources.includes(previous)||embedding.length!==spec.dimension)return null;
  let norm=0;
  for(const x of embedding)norm+=x*x;
  if(!Number.isFinite(norm)||norm<=0)return null;
  const inv=1/Math.sqrt(norm);
  const probabilities=spec.models.map(({w,b})=>{
    let dot=0;
    for(let i=0;i<w.length;i++)dot+=w[i]*embedding[i];
    return 1/(1+Math.exp(-(b+dot*inv)));
  });
  const [first,second]=probabilities.map((p,i)=>({p,i})).sort((a,b)=>b.p-a.p);
  const next=spec.classes[first.i];
  if(next===previous||!spec.rule.targets.includes(next)||first.p<spec.rule.minimum||
     first.p-second.p<spec.rule.lead||first.p-probabilities[spec.classes.indexOf(previous)]<spec.rule.gap)return null;
  return next;
}
export async function reviewFinalCategories(rows){
  const result=Array(rows.length).fill(null);
  const [spec,ref]=await Promise.all([parameters(),loadReferences()]);
  const wanted=rows.flatMap((row,i)=>spec.rule.sources.includes(row.genre)?[i]:[]);
  if(!wanted.length)return result;
  const vision=await loadTravelVision();
  const vectors=await vision.encode(wanted.map(i=>rows[i].image));
  for(const [offset,i] of wanted.entries()){
    rows[i].categoryEmbedding=vectors[offset];
    const previous=rows[i].genre;
    const fine=categoryFor(spec,vectors[offset],previous)??previous;
    const subject=placeSubject(ref.place,vectors[offset],supportedSubject(ref,vectors[offset],fine));
    rows[i].displayGenre=displaySubject(ref,vectors[offset],subject).shown;
    result[i]=subject===previous?null:subject;
  }
  return result;
}
