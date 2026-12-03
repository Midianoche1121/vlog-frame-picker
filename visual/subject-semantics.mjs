// Match fine-grained subjects in the same SigLIP2 space already used by selection.
// Similarities are cosine scores, not calibrated probabilities.
const groups=["landscape","architecture","monument","sculpture","artifact","livingPerson","humanScene","food","animal","plant","ordinaryObject"];
export function semanticScorer(model){
 const context=["museumDisplay","historicEnvironment","competingTourists","incidentalVisitors"].filter(k=>model.groups?.[k]);
 const available=[...groups,...context];
 if(model.width!==768||available.some(k=>!(model.groups?.[k]?.length>=2)||model.groups[k].some(r=>r.length!==768||r.some(v=>!Number.isFinite(v)))))
  throw Error("照片题材模型不完整");
 const vectors=Object.fromEntries(available.map(k=>[k,model.groups[k].map(r=>Float32Array.from(r))]));
 return x=>Object.fromEntries(available.map(k=>{
  let first=-Infinity,second=-Infinity;
  for(const row of vectors[k]){
   let value=0;for(let j=0;j<768;j++)value+=row[j]*x[j];
   if(value>first){second=first;first=value;}else if(value>second)second=value;
  }
  return [k,(first+second)/2];
 }));
}
function evidence(s,wanted,against,margin){
 if(!s||groups.some(k=>!Number.isFinite(s[k])))return false;
 const score=Math.max(...wanted.map(k=>s[k]));
 return score>=Math.max(...groups.map(k=>s[k]))-.008&&score-Math.max(...against.map(k=>s[k]))>=margin;
}
export function semanticGenre(s,previous,margin=.025){
 if(!s)return previous;
 if(s.museumDisplay-s.historicEnvironment>=.04&&
    evidence(s,["sculpture","artifact"],["architecture","monument","landscape","livingPerson","humanScene","food","animal"],margin))return "detail";
 const inanimate=["monument","sculpture","artifact"];
 if(["portrait","documentary","food","other","detail"].includes(previous)&&
    evidence(s,inanimate,["livingPerson","humanScene","food","animal"],margin)){
  return s.monument>Math.max(s.sculpture,s.artifact)?"city":"detail";
 }
 if(["landscape","other"].includes(previous)&&
    evidence(s,["architecture","monument"],["landscape","livingPerson","humanScene","food","animal"],margin))return "city";
 return previous;
}
export function confirmedSemanticGenre(crop,source,previous){
 // Both the complete frame and the proposed crop must support an override.
 const a=semanticGenre(crop,previous),b=semanticGenre(source,previous);
 if(a!==previous&&a===b)return a;
 // Face/body detectors also fire on statues. Both views must independently
 // support the same object category; their mean must meet the full margin.
 if(crop&&source&&["portrait","documentary","detail"].includes(previous)){
  const close=semanticGenre(crop,previous,.015),context=semanticGenre(source,previous,.015);
  const mean=Object.fromEntries(groups.map(k=>[k,(crop[k]+source[k])/2]));
  if(close!==previous&&close===context&&semanticGenre(mean,previous)===close)return close;
 }
 return previous;
}
export function correctSourceSubject(original,review){
 const genre=semanticGenre(review?.semantics,original.genre,.035);
 return genre===original.genre?original:{genre,confidence:original.confidence,people:[],
  evidence:genre==="city"?"建筑、古迹与城市空间":"器物与雕塑细节",semanticSubject:true};
}

// The default travel collection excludes isolated display-case objects. Require
// agreement from the full frame and its crop; a temple, grotto or outdoor
// monument is judged as an environment, even when it contains ancient objects.
export function isolatedMuseumDisplay(p){
 if(!p)return false;
 const evidence=s=>s&&Number.isFinite(s.museumDisplay)&&Number.isFinite(s.historicEnvironment)&&
   s.museumDisplay-s.historicEnvironment>=.04&&
   Math.max(s.museumDisplay,s.sculpture,s.artifact)>=Math.max(s.architecture,s.monument,s.food,s.livingPerson,s.animal)+.025;
 return !!(evidence(p.editorial?.review?.semantics)&&evidence(p.sourceEditorial?.review?.semantics));
}
