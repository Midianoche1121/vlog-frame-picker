import {surface} from "./scan-surfaces.mjs?edition=109";
import {loadTravelDescriptor} from "./travel-descriptor.mjs?edition=109";
import {loadTravelAesthetic} from "./travel-aesthetic.mjs?edition=110";
import {detector} from "./model.mjs?edition=109";
import {extractPhotos} from "./photo-analysis.mjs?edition=109";
import {acquireVideo,seekVideo} from "./video-io.mjs?edition=109";
import {cropId} from "./preference-decks.mjs?edition=110";
import {packFeatures} from "./preference-rank.mjs?edition=110";
import {focusReader,regionFocus,publishable} from "./photo-quality.mjs?edition=109";
import {cropReviewer} from "./photo-admission.mjs?edition=109";
import {clothingPatches,subjectDistance} from "./photo-subject.mjs";

const caches=new WeakMap();
async function model() {
  const [encode,score]=await Promise.all([loadTravelDescriptor(),loadTravelAesthetic()]);
  return async image=>{
    const images=[image],context=await encode(images);
    const [rating]=await score(images,context);
    return packFeatures(context.descriptor,rating);
  };
}
function canvas(w,h){
  const el=surface();el.width=w;el.height=h;
  const ctx=el.getContext("2d",{alpha:false,willReadFrequently:true});
  ctx.imageSmoothingQuality="high";return ctx;
}
async function peopleView(image,ctx,objects){
  const w=ctx.canvas.width,h=ctx.canvas.height;
  ctx.drawImage(image,0,0,w,h);
  const {data}=ctx.getImageData(0,0,w,h),hist=new Float32Array(64);
  let n=0;
  for(let y=2;y<h;y+=6)for(let x=2;x<w;x+=6){
    const i=(y*w+x)*4;hist[(data[i]>>6)*16+(data[i+1]>>6)*4+(data[i+2]>>6)]++;n++;
  }
  for(let i=0;i<hist.length;i++)hist[i]/=n;
  const grid={width:w,height:h,data};
  const boxes=(await objects.detect(ctx.canvas,12,.42)).filter(b=>b.class==="person").map(({bbox:[x,y,bw,bh]})=>{
    const box={x:x/w,y:y/h,w:bw/w,h:bh/h};
    return {...box,color:clothingPatches(grid,box)};
  });
  return {boxes,hist};
}
function mainPerson(view,p,asset){
  const c=p.crop;
  return view?.boxes.filter(b=>{
    const x=(b.x+b.w/2)*asset.width,y=(b.y+b.h/2)*asset.height;
    return x>=c.x && x<=c.x+c.w && y>=c.y && y<=c.y+c.h && b.h*asset.height/c.h>.23;
  })
    .sort((a,b)=>b.h*b.w-a.h*a.w)[0];
}
export function consistentPerson(center,around,body){
  if(!around||!body)return false;
  let difference=0;
  for(let i=0;i<center.hist.length;i++)difference+=Math.abs(center.hist[i]-around.hist[i]);
  if(difference>=.78)return false;
  const matches=around.boxes.map(b=>subjectDistance(body,b)).filter(d=>d<.88).sort((a,b)=>a-b);
  return matches.length>0&&(matches.length===1||matches[1]-matches[0]>=.12);
}

function forAsset(asset){
  if(!caches.has(asset))caches.set(asset,{features:new Map(),views:new Map()});
  return caches.get(asset);
}
async function readCrops(asset,rows,signal,callback,maxEdge){
  const results=new Map();
  for(const exact of [false,true]){
    const group=rows.filter(p=>!!p.exact===exact);
    if(!group.length)continue;
    const blobs=await extractPhotos(asset,group,signal,maxEdge,callback);
    group.forEach((p,i)=>results.set(cropId(p),blobs[i]));
  }
  return results;
}
export function preferencePictures(asset,picks,signal){
  return readCrops(asset,picks,signal,undefined,900);
}
export function checkedPictures(asset,picks,signal){
  const measure=focusReader(),reviewCrop=cropReviewer();
  return readCrops(asset,picks,signal,(image,p)=>publishable(p,regionFocus(measure(image,p.crop)))&&!reviewCrop(image,asset,p),900);
}
export async function preferenceFeatures(asset,picks,signal,progress=()=>{}){
  const cache=forAsset(asset);
  const missing=[...new Map(picks.map(p=>[cropId(p),p])).values()].filter(p=>!cache.features.has(cropId(p)));
  if(!missing.length)return cache.features;
  if(asset.compute){
    // Send crop coordinates only. Yield the worker to pending interactive
    // tasks between groups, keeping identical ordering and feature keys.
    const size=8;
    for(let i=0;i<missing.length;i+=size){
      signal.throwIfAborted();
      const group=missing.slice(i,i+size);
      const crops=group.map(({time,seek,exact,crop:{x,y,w,h}})=>({time,seek,exact,crop:{x,y,w,h}}));
      const report=n=>progress(i*2+n,missing.length*2);
      const local=()=>preferenceFeatures(asset,group,signal,report);
      const measured=asset.compute?await asset.compute("features",crops,signal,report,local):await local();
      if(measured!==cache.features)for(const [id,value] of measured)cache.features.set(id,value);
    }
    return cache.features;
  }
  const [network,objects]=await Promise.all([model(),detector().catch(()=>null)]);
  signal.throwIfAborted();
  const crop=canvas(224,224),wide=canvas(288,Math.max(40,Math.round(288*asset.height/asset.width)));
  const measured=new Map(),measure=focusReader();
  let nearVideo,done=0;
  try{
    await readCrops(asset,missing,signal,async(image,p)=>{
      const {x,y,w,h}=p.crop,key=cropId(p);
      crop.drawImage(image,x,y,w,h,0,0,224,224);
      const sample=await network(crop.canvas);
      sample.focus=regionFocus(measure(image,p.crop));
      let center=null;
      if(objects){
        const t=Math.round(p.time*1000);
        center=cache.views.get(t);
        if(!center){center=await peopleView(image,wide,objects);cache.views.set(t,center);}
      }
      measured.set(key,{p,sample,center,body:mainPerson(center,p,asset)});
      signal.throwIfAborted();progress(++done,missing.length*2);
      return false;
    });
    for(const [key,{p,sample,center,body}] of measured){
      signal.throwIfAborted();
      if(body){
        nearVideo??=await acquireVideo(asset,signal);
        const nearby=[p.time-.8,p.time+.8].filter(t=>t>=0 && t<asset.duration-.025);
        let stable=0;
        for(const t of nearby){
          const anchor=Math.round(t*1000);
          let other=cache.views.get(anchor);
          if(!other){
            await seekVideo(nearVideo.video,t,signal);signal.throwIfAborted();
            other=await peopleView(nearVideo.video,wide,objects);cache.views.set(anchor,other);
          }
          if(consistentPerson(center,other,body))stable++;
        }
        sample.track=[Math.min(1,body.h*asset.height/p.crop.h),nearby.length?stable/nearby.length:0];
      }
      cache.features.set(key,sample);progress(++done,missing.length*2);
    }
    return cache.features;
  }finally{
    nearVideo?.release();
    crop.canvas.width=wide.canvas.width=1;
  }
}
