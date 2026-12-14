import {surface,posterURL} from "./scan-surfaces.mjs?edition=109";
import {acquireVideo,seekVideo} from "./video-io.mjs?edition=109";
import {clothingPatches,subjectDistance} from "./photo-subject.mjs";
import {boxedOverlay,focusMap,regionFocus} from "./photo-quality.mjs?edition=109";
import {eyeState} from "./portrait-eyes.mjs?edition=109";
import {hasHeadParts} from "./person-mask.mjs?edition=109";

const area=b=>b.w*b.h;
const cx=b=>b.x+b.w/2;
const clamp=n=>Math.max(0,Math.min(1,n));
function overlap(a,b){
  const w=Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x)),h=Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
  return w*h/Math.max(.00001,Math.min(area(a),area(b)));
}
function contextGrid(pixels){
  const {width,height,data}=pixels,colors=new Float32Array(64);let count=0;
  for(let y=3;y<height;y+=8)for(let x=3;x<width;x+=8){
    const i=(y*width+x)*4;colors[(data[i]>>6)*16+(data[i+1]>>6)*4+(data[i+2]>>6)]++;count++;
  }
  return colors.map(v=>v/count);
}
function matches(a,b){
  if(!a?.body||!b?.body||subjectDistance(a.body,b.body)>.88)return false;
  return a.colors.reduce((sum,v,i)=>sum+Math.abs(v-b.colors[i]),0)<.83;
}
function faceInBody(detection,b,w,h){
  const [x,y]=detection.topLeft,[r,d]=detection.bottomRight;
  const box={x:x/w,y:y/h,w:(r-x)/w,h:(d-y)/h};
  return overlap(box,b)>.65&&cx(box)>b.x-.025&&cx(box)<b.x+b.w+.025&&box.y+box.h*.5<b.y+b.h*.56?box:null;
}
function shadowedFace(pixels,box){
  const {width,height,data}=pixels,values=[];
  for(let y=Math.max(0,Math.floor((box.y+.12*box.h)*height));y<Math.min(height,(box.y+.83*box.h)*height);y+=2)
    for(let x=Math.max(0,Math.floor((box.x+.14*box.w)*width));x<Math.min(width,(box.x+.86*box.w)*width);x+=2){
      const k=4*(y*width+x);values.push(.21*data[k]+.72*data[k+1]+.07*data[k+2]);
    }
  if(values.length<6)return false;
  values.sort((a,b)=>a-b);
  return values[Math.floor(.72*values.length)]<45&&values[Math.floor(.2*values.length)]<20;
}
async function observation(video,time,hint,models,ctx,signal){
  await seekVideo(video,time,signal);signal.throwIfAborted();
  const {width:w,height:h}=ctx.canvas;ctx.drawImage(video,0,0,w,h);
  const pixels=ctx.getImageData(0,0,w,h),tiles=focusMap(pixels);
  const detections=await models.objects.detect(ctx.canvas,16,.25);
  const bodies=detections.filter(b=>b.class==="person").map(({bbox:[x,y,width,height],score})=>
    ({x:x/w,y:y/h,w:width/w,h:height/h,score}));
  const options=bodies.map(b=>({b,fit:overlap(b,hint)-Math.abs(cx(b)-cx(hint))*.8-Math.abs(Math.log(b.h/hint.h))*.16}))
    .sort((a,b)=>b.fit-a.fit);
  const body=options[0]?.fit>.42?options[0].b:null;
  if(!body)return null;
  body.color=clothingPatches(pixels,body);
  const faces=models.neuralFace?await models.neuralFace.estimateFaces(ctx.canvas,false,false,true):[];
  let found=faces.map(d=>({d,box:faceInBody(d,body,w,h)})).filter(p=>p.box).sort((a,b)=>area(b.box)-area(a.box))[0];
  // Whole-frame face detectors downscale full-body portraits too far to inspect eyes.
  // Revisit only this person's head in the native frame, then map it back to the shot.
  if(models.neuralFace&&(!found||found.box.w*video.videoWidth<65)){
    const rx=Math.max(0,body.x-.12*body.w),ry=Math.max(0,body.y-.035*body.h);
    const rw=Math.min(1-rx,body.w*1.24),rh=Math.min(1-ry,body.h*.52);
    if(Math.min(rw*video.videoWidth,rh*video.videoHeight)>=60){
      const roi=surface(),rs=Math.min(1,384/Math.max(rw*video.videoWidth,rh*video.videoHeight));
      roi.width=Math.max(8,Math.round(rw*video.videoWidth*rs));roi.height=Math.max(8,Math.round(rh*video.videoHeight*rs));
      try{
        roi.getContext("2d").drawImage(video,rx*video.videoWidth,ry*video.videoHeight,rw*video.videoWidth,rh*video.videoHeight,0,0,roi.width,roi.height);
        const local=await models.neuralFace.estimateFaces(roi,false,false,true);signal.throwIfAborted();
        const mapped=local.filter(d=>(d.probability?.[0]??0)>=.88).map(d=>{
          const point=([x,y])=>[(rx+x/roi.width*rw)*w,(ry+y/roi.height*rh)*h];
          return {...d,topLeft:point(d.topLeft),bottomRight:point(d.bottomRight),landmarks:d.landmarks?.map(point)};
        }).map(d=>({d,box:faceInBody(d,body,w,h)})).filter(p=>p.box).sort((a,b)=>area(b.box)-area(a.box));
        if(mapped.length)found=mapped[0];
      }finally{roi.width=roi.height=1;}
    }
  }
  const head=found?.box||{x:body.x+.1*body.w,y:body.y,w:.8*body.w,h:body.h*.39};
  const eyesY=found?.d.landmarks?.slice(0,2).map(landmark=>landmark[1]/h);
  const eyes=found?await eyeState(video,found.d,w,h,models):null;
  const atUpperEdge=body.y<.095&&body.h>.66&&area(body)>.15;
  const fillsHeight=body.y<.04&&body.y+body.h>.94;
  let incomplete=false;
  if(atUpperEdge&&(fillsHeight||!eyes?.forehead)){
    incomplete=models.maskModel?!await hasHeadParts(ctx.canvas,models.maskModel,body).catch(()=>false):!eyes?.forehead;
  }
  const cutAtSource=incomplete||eyes?.forehead?.[1]<-.01||
    !!found&&head.h>.18&&(head.y<-.012||eyesY?.length===2&&Math.min(...eyesY)<.057);
  const graphic=boxedOverlay(pixels,head);
  const focus=regionFocus(tiles,head),sceneFocus=regionFocus(tiles);
  const peers=bodies.filter(b=>b!==body&&area(b)>area(body)*.30&&b.score>=.28).length;
  const vehicle=detections.some(d=>["bus","train"].includes(d.class)&&d.score>=.38&&d.bbox[2]*d.bbox[3]>.2*w*h);
  return {time,body,colors:contextGrid(pixels),focus,sceneFocus,peers,vehicle,face:!!found,eyes,
    dark:shadowedFace(pixels,head),cutAtSource,graphic,head,
    poster:await posterURL(ctx.canvas,.88)};
}

function judge(frame,sequence,scene){
  if(!frame)return {accepted:false,merit:0,reason:"主体未持续出现"};
  const neighbours=sequence.filter(p=>p!==frame&&matches(frame,p)),b=frame.body;
  const sustained=neighbours.length>=2&&Math.max(...neighbours.map(n=>Math.abs(n.time-frame.time)))>.32;
  const shift=neighbours.length?Math.max(...neighbours.map(n=>Math.abs(cx(n.body)-cx(b)))):0;
  const environmental=!!scene.nature&&b.h>=.23&&area(b)<.25&&b.x>.015&&b.x+b.w<.985;
  const station=(scene.sceneLabels||[]).reduce((s,r)=>s+(/bus_station|train_station|subway_station|airport_terminal|ticket_booth/.test(r.label)?r.score:0),0);
  const transit=!frame.face&&(station>.35||frame.vehicle||neighbours.some(n=>n.vehicle))&&
    (station>.62||frame.peers>0||neighbours.some(n=>n.peers>0));
  const competing=frame.peers>=2||transit||frame.peers>0&&(!frame.face&&!environmental||!!scene.city&&shift>Math.max(.024,.15*b.w));
  const crosses=!!scene.city&&shift>Math.max(.052,.26*b.w);
  const background=frame.focus<.29&&frame.sceneFocus-frame.focus>.24||frame.dark&&!environmental;
  const blink=frame.eyes?.closed===true;
  const blinkInBurst=frame.eyes&&neighbours.some(n=>n.eyes?.open&&
    frame.eyes.left<n.eyes.left*.81&&frame.eyes.right<n.eyes.right*.81&&
    n.eyes.left-frame.eyes.left>.05&&n.eyes.right-frame.eyes.right>.05);
  const accidental=!!blinkInBurst||blink&&(neighbours.some(n=>n.eyes?.open)||area(b)>.44&&!environmental);
  const accepted=sustained&&!competing&&!crosses&&!background&&!accidental&&!frame.cutAtSource&&!frame.graphic;
  const merit=clamp(.26+.19*frame.focus+.16*Number(sustained)+.19*Number(environmental)+
    .11*Number(frame.eyes?.open===true)+.08*Number(frame.face)-.14*frame.peers-.5*Number(accidental)-.24*Number(background));
  return {accepted,merit,environmental,head:frame.face?frame.head:null,forehead:frame.eyes?.forehead,face:frame.face,peers:frame.peers,stable:sustained,closed:blink||!!blinkInBurst,damaged:!!(frame.cutAtSource||frame.graphic),
    incidental:competing||crosses||background||frame.cutAtSource||frame.graphic,
    reason:frame.graphic?"人物头部被有边框的图形覆盖":frame.cutAtSource?"原片在额头或面部截断，当前画幅无法补全":!sustained?"人物停留较短":competing||crosses?"前景行人与拍摄主体难以区分":
      background?"人物比背景模糊":accidental?"这一瞬间眼睛闭合":environmental?"人物与周围景物关系清楚":"相邻画面中的人物稳定"};
}

// Only open a source decoder for an actual portrait. Limit the burst to this
// shot and compare the same person before borrowing a better moment.
export async function reviewPortrait(asset,part,preview,hint,scene,models,signal){
  if(!models.objects||!hint||!asset.url||!Number.isFinite(part.end))return null;
  const canvas=surface();
  const scale=Math.min(1,480/Math.max(asset.width,asset.height));
  canvas.width=Math.max(8,Math.round(asset.width*scale));canvas.height=Math.max(8,Math.round(asset.height*scale));
  const ctx=canvas.getContext("2d",{willReadFrequently:true,alpha:false});
  const {video,release}=await acquireVideo(asset,signal);
  try{
    const times=[0,-1.20,-.60,-.25,.30,.70,1.15].map(d=>preview.time+d).filter((t,i)=>!i||t>=part.start+.025&&t<part.end-.025);
    const observations=[];
    for(const t of times)observations.push(await observation(video,t,hint,models,ctx,signal));
    const center=observations[0],proof=judge(center,observations,scene);
    if(!center)return {proof};
    let best=proof,replacement=null;
    for(const candidate of observations.slice(1)){
      if(!matches(center,candidate))continue;
      const assessed=judge(candidate,observations,scene);
      if(!assessed.accepted||best.accepted&&assessed.merit<best.merit+.06)continue;
      best=assessed;replacement=candidate;
    }
    return {proof,alternate:replacement&&{time:replacement.time,seek:replacement.time,exact:false,
      poster:replacement.poster,quality:preview.quality,portraitProof:best}};
  }finally{release();canvas.width=canvas.height=1;}
}
