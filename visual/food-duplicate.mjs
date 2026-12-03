import {visualDistance} from "./photo-rank.mjs?edition=101";

function cosine(a,b){
  if(!a?.length||a.length!==b?.length)return null;
  let product=0,squaresA=0,squaresB=0;
  for(let i=0;i<a.length;i++){
    product+=a[i]*b[i];
    squaresA+=a[i]*a[i];
    squaresB+=b[i]*b[i];
  }
  return squaresA&&squaresB?product/Math.sqrt(squaresA*squaresB):null;
}

// The caller has already applied exact/timestamp/replay checks. Returning true
// only bypasses the food-specific three-minute rule; spatial checks still follow.
export function clearlyDifferentFood(a,b,viewSimilarity){
  if(a.genre!=="food"||b.genre!=="food"||!(viewSimilarity<.72))return false;
  const evidence=[
    cosine(a.editorial?.viewprint,b.editorial?.viewprint),
    cosine(a.sourceEditorial?.review?.contentprint,b.sourceEditorial?.review?.contentprint),
    cosine(a.editorial?.review?.contentprint,b.editorial?.review?.contentprint)
  ];
  if(evidence.some(s=>s===null||!(s<.72)))return false;
  return visualDistance(a.sourceSignature,b.sourceSignature)>.20 &&
    visualDistance(a.signature,b.signature)>.20;
}
