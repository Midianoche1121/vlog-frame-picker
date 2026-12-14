import {surface} from "./scan-surfaces.mjs?edition=109";
import {yieldProcessing} from "./scan-scheduling.mjs?edition=108";
import {loadTravelAesthetic} from "./travel-aesthetic.mjs?edition=110";
import {loadPhotoSemantics} from "./photo-semantic.mjs?edition=109";
import {visibleFraction} from "./geometry.mjs";
import {extractPhotos} from "./photo-analysis.mjs?edition=109";
import {eligibleCandidate,focusReader,regionFocus} from "./photo-quality.mjs?edition=109";
import {cropReviewer} from "./photo-admission.mjs?edition=109";
import {loadPersonMask,personMask,foregroundObstructs} from "./person-mask.mjs?edition=109";

// Aesthetic ratings concern the finished crop. A horizon, the presence of a
// subject or a different scene cannot qualify a crop by itself.
export function qualifiesForAlbum(pick, rating, light) {
  if(!Number.isFinite(rating))return false;
  if(pick.genre==="food")return pick.foodFit>=.945 && pick.detail>=3 && pick.clipped<.42 && rating>=4.25;
  if(pick.genre==="portrait"){
    if(pick.headFit<.90 || (pick.hasFace && pick.headEdge<-.018))return false;
    const threshold=pick.hasFace?3.85:pick.subjectKind==="held"?4.30:4.60;
    return rating>=threshold;
  }
  if(!["landscape","city","other"].includes(pick.genre) || pick.clippedAnimal)return false;
  // Muted scenes can work when the centre still has a legible silhouette or
  // texture. The two tests spare intentional negative space surrounding it.
  const indistinct=light.quiet>.40 && light.coreTexture<.30 ||
    light.chroma<25 && light.coreTexture<.50 && light.quiet>.20;
  return !indistinct && rating>=(pick.genre==="other"?4.85:4.55);
}

function percentile(values,fraction){
  return values.sort((a,b)=>a-b)[Math.floor((values.length-1)*fraction)];
}

function lightOfCrop(context){
  const {data}=context.getImageData(0,0,224,224),chroma=[];
  let quiet=0,core=0;
  for(let row=0;row<7;row++)for(let col=0;col<7;col++){
    const tones=[];
    for(let y=row*32;y<(row+1)*32;y+=4)for(let x=col*32;x<(col+1)*32;x+=4){
      const i=(y*224+x)*4,r=data[i],g=data[i+1],b=data[i+2];
      tones.push(.299*r+.587*g+.114*b);
      chroma.push(Math.max(r,g,b)-Math.min(r,g,b));
    }
    const spread=percentile(tones,.85)-percentile(tones,.15);
    if(spread<12)quiet++;
    if(row>=2 && row<=4 && col>=2 && col<=4 && spread>40)core++;
  }
  return {quiet:quiet/49,coreTexture:core/9,chroma:percentile(chroma,.80)};
}

export async function aestheticRating(score,image,context){
  const [rating]=await score([image],context);
  return rating;
}

export async function reviewMissing(asset,options,signal,progress,cache){
  const [model,maskModel,semantics]=await Promise.all([loadTravelAesthetic(),loadPersonMask().catch(()=>null),
    options.some(p=>p.genre==="landscape")?loadPhotoSemantics().catch(()=>null):null]);
  const canvas=surface();canvas.width=canvas.height=224;
  const context=canvas.getContext("2d",{willReadFrequently:true});
  context.imageSmoothingQuality="high";
  const source=surface(),scale=Math.min(1,384/Math.max(asset.width,asset.height));
  source.width=Math.max(1,Math.round(asset.width*scale));source.height=Math.max(1,Math.round(asset.height*scale));
  const sourceContext=source.getContext("2d"),measure=focusReader(),reviewCrop=cropReviewer(),ratings=new Map();
  let done=0,maskTime,mask;
  const blobs=await extractPhotos(asset,options,signal,640,async(image,pick,i)=>{
    signal.throwIfAborted();progress(++done,options.length);
    const {x,y,w,h}=pick.crop;
    const focus=regionFocus(measure(image,pick.crop));
    if(!eligibleCandidate(pick,focus)||reviewCrop(image,asset,pick))return false;
    context.drawImage(image,x,y,w,h,0,0,224,224);
    const cropCanvas=surface(),scale=Math.min(1,640/Math.max(w,h));
    cropCanvas.width=Math.max(1,Math.round(w*scale));cropCanvas.height=Math.max(1,Math.round(h*scale));
    cropCanvas.getContext("2d").drawImage(image,x,y,w,h,0,0,cropCanvas.width,cropCanvas.height);
    let rating;
    try{rating=await aestheticRating(model,cropCanvas,{precision:"final"});}finally{cropCanvas.width=cropCanvas.height=1;}
    const rect={x:x/asset.width,y:y/asset.height,w:w/asset.width,h:h/asset.height};
    let reviewed=pick,dish;
    if(pick.genre==="landscape"){
      if(!semantics||rating<4.25)return false;
      const [decision]=await semantics.reviewLandscapeCrops(image,asset,[pick.crop],pick.sceneObjects);
      signal.throwIfAborted();
      if(!decision)return false;
      reviewed={...pick,genre:decision.genre,confidence:decision.confidence};
      dish=decision.dish;
      if(dish)Object.assign(reviewed,{cropFood:true,foodFit:visibleFraction(dish,rect),
        foodX:dish.x+dish.w/2,foodY:dish.y+dish.h/2,foodFill:dish.w*dish.h/(rect.w*rect.h)});
    }
    const accepted=qualifiesForAlbum(reviewed,rating,lightOfCrop(context));
    if(accepted&&maskModel&&["landscape","city","food"].includes(reviewed.genre)){
      if(maskTime!==pick.time){
        sourceContext.drawImage(image,0,0,source.width,source.height);
        mask=await personMask(source,maskModel).catch(()=>null);maskTime=pick.time;
      }
      if(foregroundObstructs(reviewed.genre,mask,rect,dish))return false;
    }
    if(accepted)ratings.set(i,{rating,focus,pick:reviewed});
    if(done%4===0)await yieldProcessing();
    return accepted;
  });
  signal.throwIfAborted();
  options.forEach((pick,i)=>{
    const kept=ratings.get(i);
    cache.set(pick,kept?{pick:{...kept.pick,aesthetic:kept.rating,focus:kept.focus},blob:blobs[i],merit:kept.rating+.28*pick.score}:null);
  });
}

export async function assessCrops(asset,options,signal,progress,cache,mode="auto"){
  const missing=[];
  for(const pick of options){
    for(const frame of [pick,...(pick.nearby||[])]){
      frame.scene=pick.scene;
      if(!cache.has(frame))missing.push(frame);
      const other=frame.otherFraming;
      if(other && !cache.has(other)){
        Object.assign(other,{time:frame.time,exact:frame.exact,seek:frame.seek,scene:pick.scene,subjectKind:frame.subjectKind,sceneObjects:frame.sceneObjects});
        missing.push(other);
      }
    }
  }
  if(missing.length){
    const local=()=>reviewMissing(asset,missing,signal,progress,cache);
    if(asset.compute){
      const rows=await asset.compute("review",missing,signal,progress,local);
      rows?.forEach((row,i)=>cache.set(missing[i],row));
    }else await local();
  }
  signal.throwIfAborted();
  const moments=[],alternates=[];
  for(const pick of options){
    const pairs=[pick,...(pick.nearby||[])].map(frame=>[cache.get(frame),cache.get(frame.otherFraming)]
      .filter(row=>row&&(mode==="auto"||row.pick.genre===mode)).sort((a,b)=>b.merit-a.merit)).filter(pair=>pair.length)
      .sort((a,b)=>b[0].merit-a[0].merit);
    if(!pairs.length)continue;
    const pair=pairs[0];
    const comparison={comparedTimes:1+(pick.nearby?.length||0),pairedCrop:pair.length===2};
    moments.push({...pair[0],pick:{...pair[0].pick,...comparison,
      framing:pair.length===2?(pair[0].pick.crop.h>pair[1].pick.crop.h?"环境更宽":"人物更近"):undefined}});
    if(pair.length===2){
      const other=pair[1],wider=other.pick.crop.h>pair[0].pick.crop.h;
      alternates.push({...other,pick:{...other.pick,...comparison,framing:wider?"环境更宽":"人物更近",sameMoment:true}});
    }
  }
  moments.sort((a,b)=>b.merit-a.merit||a.pick.time-b.pick.time);
  const represented=new Set(),recommended=[],poseOptions=[];
  for(const row of moments){
    const p=row.pick;
    if(p.genre==="portrait" && !p.hasFace && p.subjectKind!=="action" && represented.has(p.scene)){
      poseOptions.push({...row,pick:{...p,poseOption:true}});
    }else{
      recommended.push(row);
      if(p.genre==="portrait")represented.add(p.scene);
    }
  }
  return [...recommended,...poseOptions,...alternates.sort((a,b)=>b.merit-a.merit)];
}
