const base=new URL('./vendor/travel-aesthetic/',import.meta.url);
const pending=new Map();
const heads=new Map();
function head(name){
  if(!heads.has(name))heads.set(name,fetch(new URL(name+'.json',base)).then(r=>{
    if(!r.ok)throw Error('照片评分参数读取失败');
    return r.json();
  }).catch(err=>{heads.delete(name);throw err;}));
  return heads.get(name);
}
function linearScore(params,parts){
  let offset=0,sum=0;
  for(let k=0;k<parts.length;k++){
    const vec=parts[k],size=params.groups[k];
    if(!vec||vec.length!==size)throw Error('照片特征长度无效');
    let dot=0,norm=0;
    for(let j=0;j<size;j++){dot+=vec[j]*params.coef[offset+j];norm+=vec[j]*vec[j];}
    sum+=dot/Math.max(Math.sqrt(norm),1e-8);offset+=size;
  }
  const score=params.bias+sum/Math.sqrt(parts.length);
  if(!Number.isFinite(score))throw Error('照片评分不可用');
  return score;
}
function normalizedScore(params,parts){
  return Math.max(1,Math.min(10,linearScore(params,parts)));
}
function semanticRow(value,i){
  if(value[i]?.length===768)return value[i];
  return value.subarray(i*768,(i+1)*768);
}
function ownedContext(){
  if(!pending.has('context'))pending.set('context',Promise.all([
    import('./travel-vision.mjs?edition=109').then(m=>m.loadTravelVision()),
    import('./photo-semantic.mjs?edition=109').then(m=>m.loadPooledFoodFeatures())
  ]).catch(e=>{pending.delete('context');throw e;}));
  return pending.get('context');
}
export async function loadTravelAesthetic(){
  const fast=await head('domain-fast');
  return async function score(images,context={}){
    if(!images.length)return [];
    if(context.precision==='final'){
      const [model,params,publication]=await Promise.all([import('./topiq-tf.mjs?edition=110'),head('domain-topiq'),context.onPublication?head('publication'):null]);
      const result=[];
      for(const image of images){
        const {features}=await model.predictTOPIQ(image);
        let index=0;
        const groups=params.groups.map(size=>{const s=features.subarray(index,index+size);index+=size;return s;});
        if(publication){
          const value=(linearScore(publication,groups)-publication.low)/(publication.high-publication.low);
          context.onPublication(Math.max(0,Math.min(1,value)));
        }
        result.push(normalizedScore(params,groups));
      }
      return result;
    }
    let {semantic,pooled}=context;
    if(!semantic||!pooled){
      const [vision,mobile]=await ownedContext();
      [semantic,pooled]=await Promise.all([semantic||vision.encode(images),pooled||mobile(images)]);
    }
    return images.map((_,i)=>normalizedScore(fast,[semanticRow(semantic,i),pooled.subarray(i*960,(i+1)*960)]));
  };
}
