// A single model set per tab. A new file replaces the reader, never the weights.
import {tensorRuntime,graphicsLost} from "./model.mjs?edition=109";
import {indexedPlayer,scanPlayer} from "./video-io.mjs?edition=109";
import {loadTravelVision} from "./travel-vision.mjs?edition=109";
import {prepareTOPIQWeights} from "./topiq-weights.mjs?edition=109";
import {modelDownloadProgress,observeModelDownloads} from "./model-download.mjs?edition=109";
import {overviewModels,inspectPart} from "./photo-overview.mjs?edition=110";
import {measureFinal} from "./photo-final-aesthetic.mjs?edition=110";
import {reviewMissing} from "./photo-aesthetic.mjs?edition=110";
import {analyzePhotos} from "./photo-analysis.mjs?edition=109";
import {cropId} from "./preference-decks.mjs?edition=110";
import {preferenceFeatures} from "./preference-photos.mjs?edition=110";

import {trimVisionCache} from "./vision-resources.mjs?edition=110";

let session, idle;
function reclaim(){
  if(jobs.size)return;
  try{trimVisionCache(self.tf);}catch{/* Optional cache policy. Never fail a scan on an unsupported backend. */}
}
const jobs=new Map();
function weights(model){
  if(session)self.postMessage({owner:session.owner,weights:modelDownloadProgress(),model});
}
observeModelDownloads(weights);
graphicsLost.addEventListener("abort",()=>self.postMessage({lost:true}));
function release(){
  if(!session)return;
  for(const job of jobs.values())job.abort();
  session.controller.abort();
  session=null;
}
async function run({type,payload,owner},signal,progress){
  if(type==="open"){
    release();
    const controller=new AbortController();
    const current=session={owner,controller};
    const [tf,player]=await Promise.all([tensorRuntime(),indexedPlayer(payload.blob,controller.signal)]);
    if(tf.getBackend()!=="webgl"||player.videoWidth!==payload.width||player.videoHeight!==payload.height)
      throw Error("使用兼容模式读取原片");
    controller.signal.throwIfAborted();
    current.asset={...payload,url:"local",scanPlayer:scanPlayer(player)};
    weights(null);
    return true;
  }
  if(owner!==session?.owner)throw new DOMException("影片已更换","AbortError");
  const current=session,{asset}=current;
  switch(type){
    case "prepare":{
      const [models]=await Promise.all([overviewModels(),loadTravelVision(),prepareTOPIQWeights()]);
      signal.throwIfAborted();
      current.models=models;
      return {missing:models.missing};
    }
    case "inspect":return inspectPart(asset,payload.part,current.models,signal,{supplemental:payload.supplemental,onStage:payload.report?progress:null});
    case "score":return measureFinal(asset,payload,signal,progress);
    case "analyze":return analyzePhotos(asset,payload.range,{mode:payload.mode,signal,progress});
    case "features":{
      const features=await preferenceFeatures(asset,payload,signal,progress);
      const rows=new Map();
      for(const pick of payload){
        const key=cropId(pick);
        if(features.has(key))rows.set(key,features.get(key));
      }
      return rows;
    }
    case "review":{
      const results=new Map();
      await reviewMissing(asset,payload,signal,progress,results);
      return payload.map(p=>results.get(p));
    }
    default:throw Error("无法识别的选片任务");
  }
}
self.onmessage=async({data})=>{
  const {type,id,owner}=data;
  if(type==="release"){if(session?.owner===owner)release();return;}
  if(type==="cancel"){jobs.get(id)?.abort();return;}
  clearTimeout(idle);
  // The final pass uses larger crops. Drop idle scan buffers just once,
  // not between nearby crops that reuse the same working space.
  if(type==="score"&&session?.owner===owner&&!session.scoring){
    session.scoring=true;
    reclaim();
  }
  const control=new AbortController();
  // open releases the preceding session before registering itself.
  const progress=(...args)=>{if(!control.signal.aborted)self.postMessage({id,progress:args});};
  try{
    const pending=run(data,control.signal,progress);
    jobs.set(id,control);
    const result=await pending;
    if(!control.signal.aborted)self.postMessage({id,result});
  }catch(e){
    if(!control.signal.aborted)self.postMessage({id,error:e.message||"选片任务中断",code:e.code});
  }finally{
    jobs.delete(id);
    if(!jobs.size)idle=setTimeout(reclaim,type==="score"?1800:12000);
  }
};
