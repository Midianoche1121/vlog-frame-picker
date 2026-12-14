import {surface} from "./scan-surfaces.mjs?edition=109";
import {yieldProcessing} from "./scan-scheduling.mjs?edition=108";
import {detector,neuralFaceDetector} from "./model.mjs?edition=109";
import {loadPhotoSemantics} from "./photo-semantic.mjs?edition=109";
import {loadFaceDetector} from "./photo-face.mjs";
import {describePeople,portraitScene,landscapeMotion} from "./photo-composition.mjs?edition=101";
import {normalizeDetection,visibleFraction} from "./geometry.mjs";
import {walkingDirection,peripheralPeople} from "./photo-scene-rules.mjs?edition=101";
import {observeSubject} from "./photo-subject.mjs";
import {acquireVideo, seekVideo} from "./video-io.mjs?edition=109";
import {photoRatios,rangeTimes,refinements,inspectPixels,frameOptions,rankPhotos,cropSignature,visualDistance,foodSubject,foodCrop,foodContainer} from "./photo-rank.mjs?edition=101";

function canvas(width,height,read=false) {
  const c=surface(); c.width=width; c.height=height;
  return c.getContext("2d",{alpha:false,willReadFrequently:read});
}

async function openFrames(blob,url,size,signal) {
  let input;
  try {
    if (typeof VideoDecoder !== "undefined") {
      const {Input,ALL_FORMATS,BlobSource,UrlSource,CanvasSink}=await import("./vendor/mediabunny-1.66.2.mjs");
      input=new Input({formats:ALL_FORMATS,source:blob?new BlobSource(blob):new UrlSource(url)});
      const track=await input.getPrimaryVideoTrack();
      if (track && await track.canDecode()) {
        const sink=new CanvasSink(track,{poolSize:1});
        const first=await track.getFirstTimestamp();
        const offset=first<0 || first>=size.duration ? first : 0;
        return {
          precise:true,
          async *read(times) {
            let i=0;
            for await (const frame of sink.canvasesAtTimestamps(times.map(t=>Math.max(first,t+offset)))) {
              const seek=times[i++];
              if (frame) yield {image:frame.canvas,time:Math.max(0,frame.timestamp-offset),exact:true,seek};
            }
          },
          close:()=>input.dispose()
        };
      }
    }
  } catch { /* Native playback can decode some files that WebCodecs cannot. */ }
  input?.dispose();
  return nativeFrames(size,signal);
}

async function nativeFrames(asset,signal) {
  const {video,release}=await acquireVideo(asset,signal);
  return {
    async *read(times) {
      for (const seek of times) {
        await seekVideo(video,seek,signal);
        yield {image:video,time:video.currentTime,exact:false,seek:video.currentTime};
      }
    },
    close:release
  };
}

function jpg(ctx) {
  if(ctx.canvas.convertToBlob)return ctx.canvas.convertToBlob({type:"image/jpeg",quality:.94});
  return new Promise((resolve,reject)=>ctx.canvas.toBlob(blob=>blob ? resolve(blob) : reject(Error("浏览器未生成原色图。")),"image/jpeg",.94));
}

const activeGear=new Set(["boat","surfboard","skateboard","snowboard","skis","bicycle","tennis racket","sports ball","baseball bat","umbrella","suitcase"]);
const animalLabels=new Set(["cow","horse","sheep","dog","cat","elephant","giraffe","zebra","bear"]);
const stillLifeLabels=new Set(["cup","wine glass","bottle","bowl","sandwich","pizza","cake","donut","banana","apple","orange","hot dog","laptop","tv","cell phone","book","keyboard","refrigerator","microwave","oven","toaster"]);

export function facesWithoutBodies(people,faces) {
  return faces.filter(f=>f.w>.045 && f.h>.072 && !people.some(p=>{
    const x=f.x+f.w/2,y=f.y+f.h/2;
    return x>=p.x-.025 && x<=p.x+p.w+.025 && y>=p.y-.025 && y<=p.y+p.h;
  })).map(f=>{
    const x=Math.max(0,f.x-f.w*.45),y=Math.max(0,f.y-f.h*.17);
    return {x,y,w:Math.min(1-x,f.w*1.9),h:Math.min(1-y,f.h*3.4),score:.66,inferred:true};
  });
}

function portraitFaces(ctx,turned,read,people,image,detail) {
  const source=ctx.canvas,straight=read(source);
  // The whole-frame resize can discard the face of an environmental portrait.
  const large=people.filter(b=>!b.inferred && b.h>=.16 && b.w>=.04).sort((a,b)=>b.w*b.h-a.w*a.h);
  const sourceW=image.videoWidth||image.width,sourceH=image.videoHeight||image.height;
  for(const b of large.slice(0,4)){
    const contains=f=>f.x+f.w*.5>b.x && f.x+f.w*.5<b.x+b.w && f.y+f.h*.5>b.y-.035 && f.y+f.h*.5<b.y+b.h*.48;
    if(straight.some(contains))continue;
    const x=Math.max(0,b.x+b.w*.015),y=Math.max(0,b.y-b.h*.055);
    const w=Math.min(1-x,b.w*.97),h=Math.min(1-y,b.h*.60);
    const scale=Math.min(2.5,210/Math.max(w*sourceW,h*sourceH));
    detail.canvas.width=Math.max(1,Math.round(w*sourceW*scale));detail.canvas.height=Math.max(1,Math.round(h*sourceH*scale));
    detail.drawImage(image,x*sourceW,y*sourceH,w*sourceW,h*sourceH,0,0,detail.canvas.width,detail.canvas.height);
    const close=read(detail.canvas).map(f=>({...f,x:x+f.x*w,y:y+f.y*h,w:f.w*w,h:f.h*h}))
      .filter(f=>contains(f) && f.w>=b.w*.13 && f.w<=b.w*.93 && f.h<b.h*.52 && f.confidence>=.67)
      .sort((a,b)=>b.confidence-a.confidence)[0];
    if(close&&!straight.some(f=>Math.hypot(f.x+f.w/2-close.x-close.w/2,f.y+f.h/2-close.y-close.h/2)<Math.min(close.h,f.h)*.38))straight.push(close);
  }
  if(straight.length || !people.some(p=>p.w>.24 && p.h>.42))return straight;
  const w=source.width,h=source.height;
  for(const angle of [-.29,.29]){
    const cos=Math.cos(angle),sin=Math.sin(angle);
    turned.setTransform(1,0,0,1,0,0);turned.fillStyle="#777";turned.fillRect(0,0,w,h);
    turned.translate(w/2,h/2);turned.rotate(angle);turned.drawImage(source,-w/2,-h/2);
    const found=read(turned.canvas).filter(f=>f.confidence>.66).map(f=>{
      const x=(f.x+f.w/2-.5)*w,y=(f.y+f.h/2-.5)*h;
      return {...f,x:.5+(cos*x+sin*y)/w-f.w/2,y:.5+(-sin*x+cos*y)/h-f.h/2};
    }).filter(f=>f.x>=0 && f.y>=0 && f.x+f.w<=1 && f.y+f.h<=1);
    if(found.length)return found;
  }
  return [];
}

export function mergeFaces(detections,faces,w,h){
  const found=[];
  for(const v of detections){
    const x=Math.max(0,v.topLeft[0]/w),y=Math.max(0,v.topLeft[1]/h);
    const width=Math.min(1,v.bottomRight[0]/w)-x,height=Math.min(1,v.bottomRight[1]/h)-y;
    if(width<=0 || height<=0)continue;
    const marks=v.landmarks;
    let pose=null;
    if(marks?.length>=4){
      const [left,right,nose,mouth]=marks,ex=(left[0]+right[0])/2,ey=(left[1]+right[1])/2;
      const scale=Math.max(8,h*height);
      pose=[(nose[0]-ex)/scale,(nose[1]-ey)/scale,(mouth[0]-ex)/scale,(mouth[1]-ey)/scale];
    }
    found.push({x,y,w:width,h:height,pose,confidence:v.probability?.[0]??.82});
  }
  return found.concat(faces.filter(f=>!found.some(g=>Math.abs(f.x+f.w/2-g.x-g.w/2)<.47*Math.max(f.w,g.w) &&
    Math.abs(f.y+f.h/2-g.y-g.h/2)<.47*Math.max(f.h,g.h))));
}

async function selectWith(reader,model,faceDetector,neuralFace,semantics,size,range,signal,progress,mode) {
  const factor=Math.min(1,600/Math.max(size.width,size.height));
  const detect=canvas(Math.max(1,Math.round(size.width*factor)),Math.max(1,Math.round(size.height*factor)));
  const turned=canvas(detect.canvas.width,detect.canvas.height);
  const faceDetail=canvas(210,210);
  const gridCanvas=canvas(Math.max(32,Math.round(440*size.width/Math.max(size.width,size.height))),
    Math.max(32,Math.round(440*size.height/Math.max(size.width,size.height))),true);
  const frames=new Map(),sceneSamples=[];
  // Keep sampling the middle and end of longer clips. Each window contributes
  // candidates; a five-minute vlog should not share a short clip's 60-frame budget.
  const length=range.end-range.start;
  const windows=Math.max(1,Math.ceil(length/18));
  const count=Math.min(720,Math.max(48,Math.ceil(length*1.65)));
  const coarse=windows===1?rangeTimes(range.start,range.end):Array.from({length:count},(_,i)=>range.start+(i+.5)*length/count);
  const target=mode==="portrait"?range.target:null;
  if(target&&!coarse.includes(target.time)){coarse.push(target.time);coarse.sort((a,b)=>a-b);}
  const anchors=[],step=(range.end-range.start)/coarse.length;
  async function measure(times,phase,fine=false) {
    let done=0;
    for await (const {image,time,exact,seek} of reader.read(times)) {
      signal.throwIfAborted();
      done++; progress(phase+" "+done+" / "+times.length);
      const key=Math.round(time*1000000);
      if (frames.has(key) || time<range.start-.00001 || time>=range.end+.000001) continue;
      const {width:w,height:h}=gridCanvas.canvas;
      gridCanvas.drawImage(image,0,0,w,h);
      const grid=inspectPixels(gridCanvas.getImageData(0,0,w,h));
      const near=anchors.filter(a=>Math.abs(a.time-time)>=Math.min(.17,step*.50) && Math.abs(a.time-time)<=Math.min(1.6,step*1.85))
        .sort((a,b)=>Math.abs(a.time-time)-Math.abs(b.time-time))[0];
      if(near)grid.motion=landscapeMotion(grid.cells.map((_,i)=>({mean:near.values[i*3],rg:near.values[i*3+1],by:near.values[i*3+2]})),grid.cells);
      const view=cropSignature(grid,{x:0,y:0,w:size.width,h:size.height},size);
      const palette=new Float32Array(216);let pixels=0;
      for(let y=2;y<h;y+=5)for(let x=2;x<w;x+=5){
        const offset=(y*w+x)*4;
        const bin=Math.floor(grid.data[offset]/48)*36+Math.floor(grid.data[offset+1]/48)*6+Math.floor(grid.data[offset+2]/48);
        palette[bin]++;pixels++;
      }
      for(let i=0;i<palette.length;i++)palette[i]/=pixels;
      const tones=grid.cells.map(c=>c.mean).sort((a,b)=>a-b);
      const spread=tones[Math.floor(tones.length*.96)]-tones[Math.floor(tones.length*.04)];
      const blank=spread<11 && grid.cells.reduce((sum,c)=>sum+c.edge,0)/grid.cells.length<1.7
        && Math.max(...tones)-Math.min(...tones)<44;
      if(blank){frames.set(key,{time,seek,exact,fine,blank,view});continue;}
      const c=detect.canvas;
      detect.drawImage(image,0,0,c.width,c.height);
      let people=[],gear=[],faces=[],animals=[],sceneObjects=[],stillLife=false,food=null,foodCrops=null,sceneClass="other";
      if (model) {
        let boxes;
        try { boxes=await model.detect(c,15,.40); }
        catch (cause) { throw Object.assign(new Error("人物检测暂时不可用",{cause}),{code:"PHOTO_MODEL"}); }
        signal.throwIfAborted();
        sceneObjects=boxes.map(b=>normalizeDetection(b,c.width,c.height));
        people=sceneObjects.filter(b=>b.label==="person"&&b.w*b.h>.0014&&b.h>.035);
        gear=sceneObjects.filter(b=>activeGear.has(b.label));
        animals=sceneObjects.filter(b=>animalLabels.has(b.label)&&b.score>=.48);
        stillLife=boxes.some(b=>stillLifeLabels.has(b.class) && b.score>=.55 && b.bbox[2]*b.bbox[3]>.042*c.width*c.height);
        stillLife ||= boxes.some(b=>b.class==="dining table" && b.score>=.56 && b.bbox[2]*b.bbox[3]>.25*c.width*c.height);
        food=foodSubject(sceneObjects);
      }
      if(semantics && mode!=="portrait"){
        const nearScene=sceneSamples.findLast(s=>Math.abs(s.time-time)<.8 && visualDistance(s.view,view)<.07);
        const result=nearScene?.result||await semantics.inspect(c,{regions:true,bounds:grid.bounds,objects:sceneObjects});
        signal.throwIfAborted();
        if(!nearScene)sceneSamples.push({time,view,result});
        food??=result?.food;
        sceneClass=result?.city?"city":result?.nature?"landscape":"other";
      }
      if(food)food=foodContainer(food,sceneObjects);
      if(food)foodCrops=Object.fromEntries(photoRatios.map(r=>[r.key,foodCrop(grid,size,r,food)]));
      if(faceDetector){
        try{faces=portraitFaces(detect,turned,faceDetector,people,image,faceDetail);}catch{faceDetector=null;}
      }
      if(neuralFace){
        try{faces=mergeFaces(await neuralFace.estimateFaces(c,false,false,true),faces,c.width,c.height);}
        catch{neuralFace=null;}
      }
      people.push(...facesWithoutBodies(people,faces));
      const observed=describePeople(grid,people,faces,gear);
      // A figure in a wide view gives scale even when no portrait is confirmed.
      const leadBody=people.slice().sort((a,b)=>b.w*b.h-a.w*a.h)[0];
      if(mode==="auto"&&leadBody&&leadBody.h>=.10&&leadBody.h<.72&&leadBody.w*leadBody.h<=.105&&
        leadBody.x+leadBody.w/2>.15&&leadBody.x+leadBody.w/2<.85&&people.every(b=>b===leadBody||b.w*b.h<.32*leadBody.w*leadBody.h))grid.figure=leadBody;
      const figureView=grid.figure&&leadBody.h>.28?cropSignature(grid,{x:leadBody.x*size.width,y:leadBody.y*size.height,w:leadBody.w*size.width,h:leadBody.h*.70*size.height},size):null;
      const evidence=observed.map(s=>{
        const observation=observeSubject(grid,s),b=s.body;
        if(b.h>=.22 && b.w>=.045)observation.upperView=cropSignature(grid,{
          x:b.x*size.width,y:b.y*size.height,w:b.w*size.width,h:b.h*.58*size.height},size);
        return observation;
      });
      let subjects=people.length?portraitScene(observed):null;
      const landmarkFirst=mode==="auto" && peripheralPeople(subjects,grid.structure);
      grid.landmarkFirst=landmarkFirst;
      if(subjects && mode==="auto"){
        const {body,head}=subjects.main;
        if(landmarkFirst || (!head.measured && body.h<.16 && body.w*body.h<.018))subjects=null;
      }
      if(subjects)subjects.heading=walkingDirection(subjects.main.body,time,anchors,grid.cells,32);
      if(!fine)anchors.push({time,bodies:people,values:Float32Array.from(grid.cells.flatMap(c=>[c.mean,c.rg,c.by]))});
      const byRatio={},scenery={},personCrops=target?new Map():null;
      if(target){
        for(const [i,s] of observed.entries()){
          if(s.body.h<.12)continue;
          const own=portraitScene([s]);own.secondary=observed.filter(v=>v!==s && v.body.h>s.body.h*.34);
          const crops={};
          for(const r of photoRatios){
            const q=frameOptions(grid,[s.body],size,r,own);q.signature=cropSignature(grid,q.crop,size);q.sceneObjects=sceneObjects;crops[r.key]=q;
          }
          personCrops.set(evidence[i],crops);
        }
      }
      for (const ratio of photoRatios){
        scenery[ratio.key]=frameOptions(grid,[],size,ratio,null);
        scenery[ratio.key].genre=sceneClass;
        const q=scenery[ratio.key],crop=q.crop;
        const box={x:crop.x/size.width,y:crop.y/size.height,w:crop.w/size.width,h:crop.h/size.height};
        q.clippedAnimal=animals.some(b=>{
          const retained=visibleFraction(b,box);
          return b.h>.17 && retained>.10 && (retained<.88 || b.y+b.h>.985);
        });
        if(landmarkFirst && scenery[ratio.key].rules.some(r=>["crest","opening","axis"].includes(r)))scenery[ratio.key].rules.unshift("landmark-first");
        scenery[ratio.key].signature=cropSignature(grid,scenery[ratio.key].crop,size);
        if(figureView)scenery[ratio.key].figureView=figureView;
        byRatio[ratio.key]=subjects?frameOptions(grid,people,size,ratio,subjects):scenery[ratio.key];
        if(subjects)byRatio[ratio.key].signature=cropSignature(grid,byRatio[ratio.key].crop,size);
        for(const pick of [byRatio[ratio.key],scenery[ratio.key],foodCrops?.[ratio.key]])
          if(pick)pick.sceneObjects=sceneObjects;
      }
      frames.set(key,{time,exact,seek,byRatio,scenery,personCrops,subjects:evidence,food,foodCrops,stillLife,fine,view,palette,landmarkFirst,bandLuma:Uint8Array.from(grid.cells,c=>Math.round(c.mean)),sourceWidth:size.width});
      await yieldProcessing();
    }
  }
  await measure(coarse,"比较各画幅的候选时刻");
  if (!frames.size) throw Object.assign(new Error("这个区间里没有可用的独立视频帧，请稍微延长片段。"),{code:"PHOTO_RANGE"});
  if(step>1.35 && mode!=="landscape"){
    const possible=[...frames.values()].filter(f=>f.food || (f.subjects?.some(p=>p.h>.20&&p.w*p.h>.019) &&
      f.subjects.filter(p=>p.w*p.h>.045).length<=4));
    // Sample uniformly across the film, then inspect contiguous source time at
    // each anchor. Widely spaced lone detections cannot establish a portrait.
    const limit=Math.min(96,possible.length);
    const times=new Set();
    for(let i=0;i<limit;i++){
      const anchor=possible[Math.floor((i+.5)*possible.length/limit)];
      for(const offset of [-.8,-.4,.4,.8]){
        const time=anchor.time+offset;
        if(time>=range.start && time<range.end)times.add(time);
      }
    }
    await measure([...times].sort((a,b)=>a-b),"核对长片中的连续人物镜头");
  }
  const leaders=rankPhotos([...frames.values()],mode,target);
  const best=Object.values(leaders).filter(Boolean);
  const seeds=[...best,...best.flatMap(p=>p.alternatives)];
  const different=[...new Map(seeds.map(p=>[p.seek,p])).values()];
  const byScene=new Map();
  for(const p of different)if(!byScene.has(p.scene))byScene.set(p.scene,p);
  const unique=[...new Set([...byScene.values(),...different])].slice(0,Math.min(36,Math.max(8,windows*4)));
  const fine=refinements(unique,range.start,range.end,(range.end-range.start)/coarse.length);
  // A utensil passing over a dish can interrupt a detector response. Inspect
  // nearby source frames before rejecting an isolated food observation.
  const foodSeeds=[...frames.values()].filter(f=>f.food && !f.fine).sort((a,b)=>b.food.dish.score-a.food.dish.score);
  const bursts=[];
  for(const f of foodSeeds){
    if(bursts.some(t=>Math.abs(t-f.time)<.85))continue;
    bursts.push(f.time);
    if(bursts.length>=Math.min(24,Math.max(4,windows*2)))break;
  }
  for(const time of bursts)for(const offset of [-.22,.22]){
    if(time+offset>=range.start && time+offset<range.end)fine.push(time+offset);
  }
  fine.sort((a,b)=>a-b);
  await measure(fine,"细看相邻时刻",true);
  signal.throwIfAborted();
  const picks=rankPhotos([...frames.values()],mode,target);
  return {picks,samples:frames.size,withModel:!!model,withFaceModel:!!(faceDetector||neuralFace),withNeuralFace:!!neuralFace,mode};
}

export async function analyzePhotos(asset,range,{signal,progress,mode="auto"}) {
  if(asset.compute){
    const {start,end,target}=range;
    return asset.compute("analyze",{range:{start,end,target},mode},signal,progress,
      ()=>analyzePhotos(asset,range,{signal,progress,mode}));
  }
  progress("辨认画面中的人物与环境…");
  let [model,faceDetector,neuralFace,semantics]=await Promise.all([
    detector().catch(()=>null),loadFaceDetector().catch(()=>null),neuralFaceDetector().catch(()=>null),loadPhotoSemantics().catch(()=>null)]);
  signal.throwIfAborted();
  let reader=await openFrames(asset.blob,asset.url,asset,signal);
  try {
    if(!model)throw Error("画面识别模型未载入，请重新选片。");
    for (;;) {
      try { return await selectWith(reader,model,faceDetector,neuralFace,semantics,asset,range,signal,progress,mode); }
      catch (error) {
        signal.throwIfAborted();
        if (error.code==="PHOTO_MODEL") throw error;
        if (error.code==="PHOTO_RANGE") throw error;
        if (!reader.precise) throw error;
        reader.close();reader=await nativeFrames(asset,signal);
      }
    }
  } finally { reader.close(); }
}

// Decode each selected source time only once, even when multiple crops use it.
export async function encodeCrop(image,pick,maxEdge=Infinity){
  const {x,y,w,h}=pick.crop,factor=Math.min(1,maxEdge/Math.max(w,h));
  const ctx=canvas(Math.max(1,Math.round(w*factor)),Math.max(1,Math.round(h*factor)));
  if(factor<1)ctx.imageSmoothingQuality="high";
  try {ctx.drawImage(image,x,y,w,h,0,0,ctx.canvas.width,ctx.canvas.height);return await jpg(ctx);}
  finally {ctx.canvas.width=ctx.canvas.height=1;}
}

export async function extractPhotos(asset,picks,signal,maxEdge=Infinity,inspectCrop=null){
  if(!picks.length)return [];
  signal.throwIfAborted();
  const jobs=new Map();
  picks.forEach((pick,i)=>{
    const group=jobs.get(pick.seek)||[];
    group.push({pick,i});jobs.set(pick.seek,group);
  });
  const times=[...jobs.keys()].sort((a,b)=>a-b);
  const reader=picks[0].exact?await openFrames(asset.blob,asset.url,asset,signal):await nativeFrames(asset,signal);
  const photos=new Array(picks.length).fill(undefined);
  try{
    for await(const {image,time,seek} of reader.read(times)){
      signal.throwIfAborted();
      const matches=jobs.get(seek)||jobs.get(times.find(t=>Math.abs(t-seek)<.00001))||[];
      for(const {pick,i} of matches){
        if(Math.abs(time-pick.time)>.001)throw Error("取图的时间与所选帧不符，请重试。");
        // An explicit rejection needs no gallery JPEG. Undefined still means
        // the decoder never returned the requested frame.
        if(inspectCrop && await inspectCrop(image,pick,i)===false){photos[i]=null;continue;}
        photos[i]=await encodeCrop(image,pick,maxEdge);
      }
    }
    signal.throwIfAborted();
    if(photos.includes(undefined))throw Error("未能读出这个候选的源帧，请重试。");
    return photos;
  }finally{reader.close();}
}

export async function findPhotos(asset,range,options){
  const result=await analyzePhotos(asset,range,options);
  const formats=photoRatios.filter(r=>result.picks[r.key]);
  const blobs=await extractPhotos(asset,formats.map(r=>result.picks[r.key]),options.signal);
  return {...result,photos:Object.fromEntries(formats.map((r,i)=>[r.key,blobs[i]]))};
}

export async function originalFrame(asset,pick,signal) {
  const reader=pick.exact ? await openFrames(asset.blob,asset.url,asset,signal) : await nativeFrames(asset,signal);
  try {
    for await (const {image} of reader.read([pick.seek])) {
      signal.throwIfAborted();
      const k=Math.min(1,1280/Math.max(asset.width,asset.height));
      const ctx=canvas(Math.round(asset.width*k),Math.round(asset.height*k));
      ctx.drawImage(image,0,0,ctx.canvas.width,ctx.canvas.height);
      return ctx.canvas;
    }
    throw Error("暂时无法读取这张原帧。");
  } finally {reader.close();}
}

