// Compare only the extra shareability boost. Unboosted excellent dishes keep their full score.
const decoded=new WeakMap();
export function foodFingerprint(embedding,genre){
  if(genre!=="food"||embedding?.length!==768)return null;
  const compact=[];
  for(let j=0;j<embedding.length;j+=4)compact.push(embedding[j]-embedding[j+1]+embedding[j+2]-embedding[j+3]);
  const norm=Math.hypot(...compact);
  if(!Number.isFinite(norm)||norm<=0)return null;
  const raw=Int8Array.from(compact,v=>Math.max(-127,Math.min(127,Math.round(v/norm*320))));
  return btoa(String.fromCharCode(...new Uint8Array(raw.buffer)));
}
function fingerprint(p){
  const e=p.editorial;
  if(!e||typeof e.finalFoodPrint!=="string")return null;
  if(decoded.has(e))return decoded.get(e);
  let values=null;
  try{
    const raw=Int8Array.from(atob(e.finalFoodPrint),x=>x.charCodeAt(0));
    const norm=Math.hypot(...raw);
    if(raw.length===192&&norm>0)values=Float32Array.from(raw,x=>x/norm);
  }catch{}
  decoded.set(e,values);
  return values;
}
export function mealMarginalScore(photo,original,boosted,chosen,limits){
  if(photo.genre!=="food"||!(boosted>original))return boosted;
  let factor=1;
  for(const other of chosen){
    if(other.p.genre!=="food")continue;
    const a=fingerprint(photo),b=fingerprint(other.p);
    if(!a||!b)return original;
    let cosine=0;for(let j=0;j<a.length;j++)cosine+=a[j]*b[j];
    const novelty=Math.min(1,Math.max(0,(limits[1]-cosine)/(limits[1]-limits[0])));
    factor=Math.min(factor,novelty);
    if(factor===0)break;
  }
  return original+(boosted-original)*factor;
}
