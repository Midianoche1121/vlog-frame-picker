// Presentation only. Do not write this return value back to genre or selection scores.
const family=new Set(["city","landscape","documentary"]);
export const displaySubjectVersion="display-v1";
export const finalModelVersion="travel-final-223ccea-a34fac8c994d-topic-442e68e72b42-categories-37d24d430084-subject-faf6f417713955a5-display-v1";
export const neutralSubject="human_nature";

// Manual corrections take precedence over the exact-crop review.
export function shownSubject(pick){
  if(pick.detectedGenre!=null)return pick.genre;
  const evidence=pick.editorial;
  if(evidence?.finalModel===finalModelVersion&&evidence.finalDisplayGenre&&
    (evidence.finalCategoryOriginal===pick.genre||evidence.finalCategory===pick.genre))return evidence.finalDisplayGenre;
  return pick.genre;
}

export function filterSubjectGroups(groups,picks,topic){
  if(!topic||topic==="auto")return groups;
  // The leading photo determines whether its group is shown. Alternate crops
  // with a different subject are still available in the unfiltered album.
  return groups.filter(group=>shownSubject(picks[group[0]])===topic)
    .map(group=>group.filter(i=>shownSubject(picks[i])===topic));
}

export function displaySubjectProbabilities(classes,probabilities,current,mode="unrestricted"){
  const unchanged=reason=>({shown:current,reason});
  if(!Array.isArray(classes)||!probabilities||probabilities.length!==classes.length||
      !Array.from(probabilities).every(p=>Number.isFinite(p)&&p>=0&&p<=1))return unchanged("missing-evidence");
  const index=classes.indexOf(current);
  if(index<0||classes.length<2)return unchanged("unmodeled-label");
  let alternative=index===0?1:0;
  for(let i=0;i<classes.length;i++)if(i!==index&&probabilities[i]>probabilities[alternative])alternative=i;
  const incumbent=probabilities[index],rival=probabilities[alternative];
  if(incumbent>=.65||incumbent-rival>=.10)return unchanged("specific-evidence");
  if(mode==="unrestricted")return {shown:"human_nature",reason:"low-specific-evidence"};
  if(mode!=="family-evidence")return unchanged("unknown-mode");
  if(current==="food"||current==="portrait")return unchanged("protected-subject");
  if(!family.has(classes[alternative]))return unchanged("alternative-outside-family");
  let outside=0;
  for(let i=0;i<classes.length;i++)if(!family.has(classes[i]))outside=Math.max(outside,probabilities[i]);
  if(rival<.50||rival-outside<.12)return unchanged("insufficient-family-support");
  return {shown:"human_nature",reason:"low-specific-with-family-support"};
}

export function displaySubject(spec,vector,current,mode="unrestricted"){
  if(!Array.isArray(spec?.models)||!Array.isArray(spec?.classes)||spec.classes.length!==spec.models.length||
      !vector?.length||spec.models.some(h=>h.w?.length!==vector.length))return {shown:current,reason:"missing-evidence"};
  let square=0;
  for(const v of vector)square+=v*v;
  const norm=Math.sqrt(square);
  if(!(norm>0&&Number.isFinite(norm)))return {shown:current,reason:"invalid-vector"};
  const p=spec.models.map(({w,b})=>{
    let sum=0;for(let i=0;i<w.length;i++)sum+=w[i]*vector[i];
    return 1/(1+Math.exp(-b-sum/norm));
  });
  return displaySubjectProbabilities(spec.classes,p,current,mode);
}
