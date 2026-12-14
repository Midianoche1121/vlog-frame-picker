import {surface} from "./scan-surfaces.mjs?edition=109";
import {visibleTimeout,yieldProcessing} from "./scan-scheduling.mjs?edition=108";
import {foodFingerprint} from "./meal-novelty.mjs?edition=102";
import {loadSubjectConsensus,supportedSubjectScore} from "./subject-consensus.mjs?edition=102";
import {reviewSubjectBlocks} from "./subject-diagram.mjs?edition=109";
import {reviewFinalCategories} from "./final-category-review.mjs?edition=109";
import {runFinalQueue,queueVersion,cropKey as key,pickKey} from "./progressive-final.mjs?edition=109";
import {reviewFinalFood} from "./final-food-review.mjs?edition=109";
import {overviewAlbum} from "./photo-overview.mjs?edition=110";
import {extractPhotos} from "./photo-analysis.mjs?edition=109";
import {groupedMoments} from "./photo-library.mjs?edition=108";
import {fullFilmPicks} from "./preference-rank.mjs?edition=110";
import {loadTravelAesthetic} from "./travel-aesthetic.mjs?edition=110";

import {finalModelVersion} from "./display-subject.mjs?edition=102";
export {finalModelVersion};
const modelVersion=finalModelVersion;
export const finalQueueVersion=queueVersion(modelVersion);
let albumPromise;
function albumHead(){
  albumPromise??=fetch(new URL("./travel-head.json",import.meta.url)).then(async r=>{
    if(!r.ok)throw Error("相册排序参数未能加载");
    const {album}=await r.json();
    return album;
  }).catch(e=>{albumPromise=null;throw e;});
  return albumPromise;
}
export function updateAlbumScores(editorial,rating,album){
  const updated={...editorial,rating,finalModel:modelVersion};
  for(const [field,head] of [["albumKeep",album.keep],["albumReject",album.reject]]){
    const logit=album.keys.reduce((sum,k,j)=>sum+updated[k]*head.w[j],head.b);
    if(!Number.isFinite(logit))throw Error("缺少成片排序特征");
    updated[field]=1/(1+Math.exp(-logit));
  }
  return updated;
}
function bounded(job,signal,ms){
  return new Promise((ok,no)=>{
    const cleanup=()=>{cancelTimeout();signal.removeEventListener("abort",abort);};
    const abort=()=>{cleanup();no(signal.reason||new DOMException("Aborted","AbortError"));};
    const cancelTimeout=visibleTimeout(()=>{cleanup();no(Error("照片精评超时"));},ms);
    signal.addEventListener("abort",abort,{once:true});
    if(signal.aborted)abort();
    Promise.resolve(job).then(value=>{cleanup();ok(value);},error=>{cleanup();no(error);});
  });
}
export async function refineFinalAlbum(asset,format,signal,stillCurrent,progress,commit=()=>{}){
  const check=()=>{signal.throwIfAborted();if(!stillCurrent())throw new DOMException("画幅已切换","AbortError");};
  check();
  if(asset.finalAssessment?.version===finalQueueVersion&&asset.finalAssessment.scope===format.scope&&asset.finalAssessment.phase==="complete")return asset.finalAssessment;
  const options=overviewAlbum(asset,format.ratio,"auto",{upright:format.upright,formats:format.formats});
  const all=overviewAlbum(asset,format.ratio,"auto",{upright:format.upright,formats:format.formats,includeNearby:true});
  function resolveKeys(keys,all){
    const found=new Map(all.map(p=>[pickKey(p),p]));
    if(keys.some(k=>!found.has(k))){
      for(const ratio of format.formats||[format.ratio]){
        for(const p of overviewAlbum(asset,ratio,"auto",{includeNearby:true}))found.set(pickKey(p),p);
      }
    }
    return keys.every(k=>found.has(k))?found:null;
  }
  return runFinalQueue({asset,format,model:modelVersion,primaryOptions:options,allOptions:all,resolveKeys,
    primaryFrom:opts=>fullFilmPicks(groupedMoments(opts),opts,64).map(g=>opts[g[0]]).filter(p=>p.editorial&&p.crop),
    scoreBatch:(picks,extra,report)=>scoreRequested(asset,picks,extra,signal,check,report),
    check,progress,commit,yieldTurn:yieldProcessing});
}
async function scoreRequested(asset,shortlist,extra,signal,check,progress){
  const requested=new Map(shortlist.filter(p=>p.editorial&&p.crop).map(p=>[key(p.time,p.crop),p]));
  const memo=asset.finalScoreCache??=new Map();
  for(const p of requested.values())if(p.editorial.finalModel===modelVersion&&typeof p.editorial.finalSubjectBlocked==="boolean")memo.set(key(p.time,p.crop),{rating:p.editorial.rating,publication:p.editorial.finalPublishScore,foodRejected:!!p.editorial.finalFoodRejected,subjectBlocked:p.editorial.finalSubjectBlocked,category:p.editorial.finalCategory??null,displayGenre:p.editorial.finalDisplayGenre,foodPrint:p.editorial.finalFoodPrint??null,subjectScore:p.editorial.finalSubjectScore??null,original:p.editorial.finalCategoryOriginal??p.genre});
  const missing=[...requested].filter(([id])=>typeof memo.get(id)?.subjectBlocked!=="boolean").map(([,p])=>p);
  let count=requested.size-missing.length;
  progress(count,requested.size);
  if(!requested.size)return;
  const album=await bounded(albumHead(),signal,90000);
  if(missing.length){
    const report=n=>progress(count+n,requested.size);
    const local=()=>measureFinal(asset,missing,signal,report,check);
    const scores=asset.compute
      ?await asset.compute("score",missing.map(({time,seek,exact,crop,genre,detectedGenre})=>({time,seek,exact,crop,genre,detectedGenre})),signal,report,local)
      :await local();
    check();
    for(const [id,value] of scores)memo.set(id,value);
  }
  check();
  const changes=[];
  for(const part of asset.parts)for(const item of part.overview||[])for(const framing of Object.values(item.ratios||{})){
    const id=key(item.time,framing.crop);
    if(requested.has(id)&&framing.editorial){
      const value=memo.get(id);
      const updated=updateAlbumScores(framing.editorial,value.rating,album);
      updated.finalPublishScore=value.publication;
      updated.finalSubjectScore=value.subjectScore??null;
      updated.finalFoodPrint=value.foodPrint??null;
      updated.finalFoodRejected=value.foodRejected===true;
      updated.finalSubjectBlocked=value.subjectBlocked===true;
      updated.finalCategory=value.category??null;
      updated.finalCategoryOriginal=value.original;
      updated.finalDisplayGenre=value.displayGenre??null;
      updated.finalCategoryVersion="37d24d430084";
      changes.push([framing,updated]);
    }
  }
  // Several ratios can share a source rectangle and the source's editorial object.
  // Commit crop-only copies after every requested result is available.
  for(const [framing,result] of changes){
    if(extra)framing.expandedFinal=result;
    else framing.editorial=result;
  }
}

// Only plain scores cross the worker boundary. The original scope and
// selection must still match at commit time on the main thread.
export async function measureFinal(asset,missing,signal,progress,check=()=>signal.throwIfAborted()){
  const score=await bounded(loadTravelAesthetic(),signal,90000);
  const memo=new Map();
  let count=0;
  for(const precise of [true,false]){
    const picks=missing.filter(p=>Boolean(p.exact)===precise);
    if(!picks.length)continue;
    let batch=[];
    async function flush(){
      if(!batch.length)return;
      check();const current=batch;batch=[];
      const images=current.map(row=>row.image);
      const [categories,subjectSpec]=await bounded(Promise.all([reviewFinalCategories(current),loadSubjectConsensus()]),signal,90000);
      const subjectBlocked=await bounded(reviewSubjectBlocks(current),signal,90000);
      const foodRejected=await bounded(reviewFinalFood(current.map((row,i)=>categories[i]==="food"?{...row,genre:"food"}:row)),signal,90000);
      const publication=[];
      const pending=score(images,{precision:"final",onPublication:v=>publication.push(v)}).finally(()=>{for(const im of images)im.width=im.height=1;});
      const ratings=await bounded(pending,signal,90000);
      check();
      if(publication.length!==current.length||publication.some(x=>!Number.isFinite(x))||ratings.length!==current.length||ratings.some(x=>!Number.isFinite(x)))throw Error("未能取得裁图评分");
      current.forEach((row,i)=>memo.set(row.id,{rating:ratings[i],publication:publication[i],foodRejected:foodRejected[i],subjectBlocked:subjectBlocked[i],foodPrint:foodFingerprint(row.categoryEmbedding,categories[i]??row.genre),subjectScore:supportedSubjectScore(subjectSpec,row.categoryEmbedding,row.genre,categories[i]),category:categories[i],displayGenre:row.displayGenre,original:row.genre}));
      count+=current.length;progress(count,missing.length);
    }
    try{
      await extractPhotos(asset,picks,signal,Infinity,async(image,pick)=>{
        check();
        const {x,y,w,h}=pick.crop;
        const factor=Math.min(1,640/Math.max(w,h));
        const canvas=surface();
        canvas.width=Math.max(1,Math.round(w*factor));canvas.height=Math.max(1,Math.round(h*factor));
        const ctx=canvas.getContext("2d",{alpha:false});ctx.imageSmoothingQuality="high";
        ctx.drawImage(image,x,y,w,h,0,0,canvas.width,canvas.height);
        batch.push({id:key(pick.time,pick.crop),image:canvas,genre:pick.detectedGenre??pick.genre});
        if(batch.length>=3)await flush();
        return false;
      });
      await flush();
    }finally{for(const row of batch)row.image.width=row.image.height=1;}
  }
  check();
  return memo;
}
