import {selectionModel as model} from "./selection-weights.mjs?edition=101";
import {selectionFeatures} from "./selection-features.mjs?edition=101";

const cache=new WeakMap();
const bounded=x=>Math.max(0,Math.min(1,Number(x)||0));
export function selectionAssessment(p){
  const review=p?.editorial?.review;
  if(review?.version==="reason-aware-9")return {genre:p.genre,good:review.admission,bad:1-review.admission,
    reserve:0,pair:review.rank,score:review.score,review};
  if(!p?.editorial?.viewprint?.length)return null;
  const hit=cache.get(p);
  if(hit&&hit.genre===p.genre)return hit;
  const score=assessSelectionFeatures(selectionFeatures(p));
  if(!score)return null;
  const result={genre:p.genre,...score};cache.set(p,result);return result;
}
export function assessSelectionFeatures(x){
  if(x.length!==model.width||x.some(v=>!Number.isFinite(v)))return null;
  const probability=[0,0,0];
  for(const tree of model.trees){
    let node=tree[0];
    while(node[0]>=0)node=tree[x[node[0]]<=node[1]?node[2]:node[3]];
    for(let i=0;i<3;i++)probability[i]+=node[i+1]/model.trees.length;
  }
  const h=model.pair;
  const logit=x.reduce((sum,n,i)=>sum+Math.max(-4,Math.min(4,(n-h.mean[i])/h.scale[i]))*h.w[i],h.b);
  const pair=1/(1+Math.exp(-logit));
  return {good:bounded(probability[2]),bad:bounded(probability[0]),reserve:bounded(probability[1]),
    pair,score:.78*probability[2]+.22*pair};
}
export function deliberatePortrait(p,q=selectionAssessment(p)){
  const m=p?.portraitProof;
  const figure=m?.merit>=.60&&p?.bodyFit>=.90&&p.headFit>=.94&&p.sourceFraction>=.65&&
    q?.good>=.65&&q.bad<=.18;
  return p?.genre==="portrait"&&!!m?.accepted&&!!m.stable&&!m.closed&&!m.damaged&&!m.incidental&&
    !!(m.face||m.environmental||figure)&&(!q||q.bad<.45);
}
export function firstUseMerit(p,prior){
  const q=selectionAssessment(p);
  if(!q)return prior;
  if(prior===null||q.bad>.45)return null;
  return q.score;
}
export function firstUseQualified(p,merit){
  if(p.editorial?.finalSubjectBlocked)return false;
  if(merit===null||p.earlySubjectUnverified)return false;
  const q=selectionAssessment(p);
  // Neither reframing nor changing the predicted genre clears strong source-view obstruction evidence.
  // Keep these alternate crops available for manual inspection, but do not
  // automatically refill the album with a different shape of the same fault.
  if(p.sourceEditorial?.review?.peopleObstructionEvidence>=.85)return false;
  // Eligibility heads are calibrated as gates; the aesthetic mixture is not.
  if(q?.review)return q.good>=q.review.threshold&&q.review.firstUse>=q.review.threshold;
  return q?merit>=model.thresholds.good&&q.bad<=model.thresholds.bad:merit>=.58;
}
