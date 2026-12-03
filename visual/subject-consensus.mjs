let parameters;
export function loadSubjectConsensus(){
  parameters??=fetch(new URL("./subject-consensus.json",import.meta.url)).then(async response=>{
    if(!response.ok)throw Error("人物与美食评分参数未载入");
    const p=await response.json();
    for(const genre of ["food","portrait"]){
      if(p[genre]?.length<2||!p[genre]?.every(h=>h.w.length===768&&Number.isFinite(h.b)))
        throw Error("人物与美食评分参数不完整");
    }
    return p;
  }).catch(e=>{parameters=null;throw e;});
  return parameters;
}

// Each support projection was fitted after excluding another entire source video.
// The crop keeps the original score whenever any source-withdrawal fit is inconclusive.
export function supportedSubjectScore(spec,vector,original,corrected){
  if((original!=="food"&&original!=="portrait")||(corrected&&corrected!==original)||vector?.length!==768)return null;
  let sum=0;
  for(const x of vector)sum+=x*x;
  if(!Number.isFinite(sum)||sum<=0)return null;
  const length=Math.sqrt(sum);
  let score=null;
  for(const h of spec[original]){
    let dot=0;
    for(let i=0;i<vector.length;i++)dot+=h.w[i]*vector[i];
    const margin=h.b+dot/length;
    if(!(margin>0))return null;
    if(score===null)score=margin;
  }
  return score;
}

export function subjectCompetition(p,prior){
  const confidence=p.editorial?.finalSubjectScore;
  if(!Number.isFinite(confidence)||confidence<=0||p.editorial?.finalCategoryOriginal!==p.genre)return prior;
  if(p.genre==="food"){
    if(p.editorial.finalFoodRejected||!(p.foodFit>=.86&&p.foodFill>=.06&&p.foodFill<=1.15))return prior;
  }else if(p.genre==="portrait"){
    const proof=p.portraitProof;
    if(!proof?.accepted||!proof.stable||proof.closed||proof.damaged||proof.incidental)return prior;
  }else return prior;
  return Math.max(prior,.97+.14*Math.min(1,confidence));
}
