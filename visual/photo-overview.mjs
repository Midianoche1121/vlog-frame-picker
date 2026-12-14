import {surface,previewImage as imageOf} from "./scan-surfaces.mjs?edition=109";
import {diagnosticSubject} from "./diagnostic.mjs?edition=102";
import {scanReferenceTag,lacksNewSubjectProof} from "./scan-reference.mjs?edition=102";
import {cropKey,pickKey} from "./progressive-final.mjs?edition=109";
import {loadTravelAesthetic} from "./travel-aesthetic.mjs?edition=110";
import {firstUseQualified} from "./selection-policy.mjs?edition=102";
import {editReviewer,transitionReviewer} from "./frame-edits.mjs?edition=109";
import {photographicSubject} from "./photo-pair.mjs?edition=101";
import {correctSourceSubject} from "./subject-semantics.mjs?edition=101";
import {detector,neuralFaceDetector} from "./model.mjs?edition=109";
import {loadFaceDetector} from "./photo-face.mjs";
import {mergeFaces,facesWithoutBodies} from "./photo-analysis.mjs?edition=109";
import {aestheticRating} from "./photo-aesthetic.mjs?edition=110";
import {loadPhotoSemantics} from "./photo-semantic.mjs?edition=109";
import {photoRatios,inspectPixels,frameOptions,foodSubject,foodCrop,foodContainer,cropSignature,visualDistance} from "./photo-rank.mjs?edition=101";
import {describePeople,portraitScene} from "./photo-composition.mjs?edition=101";
import {reviewPortrait} from "./portrait-moment.mjs?edition=109";
import {focusMap,cropFocus,visibleCoverage,eligibleCandidate,publishable,editorialMerit,nightExposure} from "./photo-quality.mjs?edition=109";
import {cropReviewer} from "./photo-admission.mjs?edition=109";
import {correctedPhoto,includeGenreEdits} from "./photo-edits.mjs?edition=108";
import {loadPersonMask,personMask,foregroundObstructs} from "./person-mask.mjs?edition=109";
import {travelReviewer,measureViews,travelSubject,lightingLandscape} from "./travel-editorial.mjs?edition=110";

import {finalModelVersion} from "./display-subject.mjs?edition=102";
export const subjects={auto:"全部题材",portrait:"人像",landscape:"风景",food:"美食",city:"城市与建筑",documentary:"旅途人文",detail:"旅行细节",other:"旅行记录",human_nature:"人文自然"};
export async function overviewModels(){
  const [objects,scenes,faces,neuralFace,aesthetic,maskModel,editorial,edits]=await Promise.all([detector(),loadPhotoSemantics(),loadFaceDetector(),neuralFaceDetector(),loadTravelAesthetic(),loadPersonMask(),travelReviewer(),editReviewer()].map(p=>p.catch(()=>null)));
  const missing=[];
  if(!scenes?.hasScene)missing.push("风景与建筑");
  if(!scenes?.hasFood)missing.push("美食");
  if(!objects||!neuralFace)missing.push("人物");
  if(!aesthetic)missing.push("画质评分");
  if(!maskModel)missing.push("前景遮挡");
  if(!edits)missing.push("套框与标题");
  if(aesthetic&&!editorial)missing.push("旅行选片");
  return {objects,scenes,faces,neuralFace,aesthetic,maskModel,editorial,edits,missing};
}
function canvas(w,h){
  const el=surface();el.width=w;el.height=h;
  return el.getContext("2d",{willReadFrequently:true});
}
const notes={
  food:"画面里有可辨认的食物。取景尽量保住食物主体与盘边。",
  portrait:"取景优先保住人物的头部和可见轮廓。",
  landscape:"画面与自然景观相符。取景比较了明暗层次、主体位置和两侧边界。",
  city:"场景识别给出了城市或建筑线索。取景优先保留主要结构和边缘。",
  documentary:"人物与周围的活动构成了一个完整的场景。",
  detail:"这处细节在当前画幅中有清楚的主体。",
  other:"这一画面与前后镜头有区别，保留在全部照片里，供你自行取舍。"
};
const area=box=>box.w*box.h;
const centerX=box=>box.x+box.w/2;
export function directionalBlur(grid,crop,asset){
  const {luma,width,height}=grid;
  const left=Math.max(1,Math.floor((crop.x+.07*crop.w)*width/asset.width));
  const right=Math.min(width-1,Math.ceil((crop.x+.93*crop.w)*width/asset.width));
  const top=Math.max(1,Math.floor((crop.y+.12*crop.h)*height/asset.height));
  const bottom=Math.min(height-1,Math.ceil((crop.y+.82*crop.h)*height/asset.height));
  let horizontal=0,vertical=0,detail=0,count=0;
  for(let y=top;y<bottom;y+=2)for(let x=left;x<right;x+=2){
    const i=y*width+x,v=luma[i];
    horizontal+=Math.abs(v-luma[i+1]);vertical+=Math.abs(v-luma[i+width]);
    detail+=Math.abs(4*v-luma[i+1]-luma[i-1]-luma[i+width]-luma[i-width]);count++;
  }
  // A soft sky alone is insufficient. Look for smearing in one direction and loss of fine edges together.
  const imbalance=Math.max(horizontal,vertical)/Math.max(count,Math.min(horizontal,vertical));
  const unit=n=>Math.max(0,Math.min(1,n));
  return count?unit((imbalance-1.48)/.62)*unit((17-detail/count)/8):0;
}
function faceAtHead(face,body){
  const x=centerX(face),y=face.y+face.h/2;
  return face.confidence>=.64&&face.y>.006&&face.y+face.h<.997&&face.w<=body.w*1.04&&face.h<=body.h*.85&&
    x>=body.x-.025&&x<=body.x+body.w+.025&&y>=body.y-.035&&y<=body.y+body.h*.57;
}
export function overviewSubject(boxes,faces,semantic={}){
  const bodies=boxes.filter(b=>b.label==="person").sort((a,b)=>area(b)-area(a));
  const independent=faces.filter(f=>f.corroborated&&f.confidence>=.91&&f.h>=.12&&f.x>.008&&f.x+f.w<.992&&f.y>.007);
  const people=[...bodies,...facesWithoutBodies(bodies,independent)].sort((a,b)=>area(b)-area(a));
  const lead=people[0],cx=lead?centerX(lead):0;
  const crowd=lead&&people.filter(b=>area(b)>area(lead)*.34).length>2;
  const central=lead&&cx>.12&&cx<.88;
  const head=central&&faces.find(f=>faceAtHead(f,lead));
  const figure=central&&!lead.inferred&&lead.y>.038&&lead.h<.91&&lead.w<.48&&lead.h>lead.w*.98&&lead.x>.012&&lead.x+lead.w<.988;
  const measured=head&&(head.h>=.09||lead.h>.35);
  const portrait=!crowd&&(measured||figure&&lead.h>=.24&&area(lead)>=.024);
  const dish=foodSubject(boxes)||semantic.food;
  if(dish&&!(measured&&head.h>.16&&area(dish.dish)<.10))
    return {genre:"food",dish,people:[],confidence:dish.dish.score};
  if(portrait){
    const transit=semantic.sceneLabels?.slice(0,3).some(r=>/bus_station|train_station|subway_station|airport_terminal|ticket_booth/.test(r.label));
    const subjectFit=measured ? .96 : figure&&!transit&&lead.h>=.31 ? .78 : .42;
    return {genre:"portrait",people:people.filter(b=>area(b)>=area(lead)*.28),confidence:head?.confidence??lead.score,subjectFit};
  }
  // A large cut-off body blocks the setting; a distant walker at the edge still leaves it visible.
  if(!crowd&&lead&&area(lead)>.22)return {genre:"other",people:[],confidence:0};
  const place=semantic.city||semantic.nature;
  return {genre:semantic.city?"city":semantic.nature?"landscape":"other",people:[],confidence:place?.score||0,evidence:place?.evidence};
}
export async function inspectPart(asset,part,models,signal,{supplemental=false,onReview,onStage}={}){
  const previews=part.previews?.length?[...part.previews]:[{time:part.coverTime,poster:part.poster,quality:part.quality}];
  const options=[],reviewCrop=cropReviewer();
  const motion=transitionReviewer(asset,signal);
  try{
  for(const preview of previews){
    signal.throwIfAborted();if(!preview.poster)continue;
    const image=await imageOf(preview.poster),scale=Math.min(1,400/Math.max(image.width,image.height));
    onStage?.(1);
    const edit=models.edits&&await models.edits(image);
    if(edit==="inset"){onReview?.({time:preview.time,reason:"inset"});continue;}
    // Confirm obstruction in the actual crop below. A title-head response
    // alone can be caused by a platform watermark or ordinary subtitles.
    const ctx=canvas(Math.max(2,Math.round(image.width*scale)),Math.max(2,Math.round(image.height*scale)));
    ctx.drawImage(image,0,0,ctx.canvas.width,ctx.canvas.height);
    const {width:w,height:h}=ctx.canvas;
    const pixels=ctx.getImageData(0,0,w,h),grid=inspectPixels(pixels);
    const bounds=grid.bounds,embedded=bounds.w<.86||bounds.h<.86;
    const ox=embedded?Math.round(bounds.x*w):0,oy=embedded?Math.round(bounds.y*h):0;
    const ow=embedded?Math.round(bounds.w*w):w,oh=embedded?Math.round(bounds.h*h):h;
    const visible=embedded?canvas(ow,oh):ctx;
    if(embedded)visible.drawImage(ctx.canvas,ox,oy,ow,oh,0,0,ow,oh);
    const objects=models.objects?await models.objects.detect(visible.canvas,16,.42):[];
    const boxes=objects.map(b=>({label:b.class,score:b.score,x:(ox+b.bbox[0])/w,y:(oy+b.bbox[1])/h,w:b.bbox[2]/w,h:b.bbox[3]/h}));
    if(embedded)visible.canvas.width=visible.canvas.height=1;
    const semantic=models.scenes?await models.scenes.inspect(ctx.canvas,{regions:true,bounds:grid.bounds,objects:boxes}):{};
    signal.throwIfAborted();
    let faces=models.faces?.(ctx.canvas)||[];
    let lead=boxes.filter(b=>b.label==="person").sort((a,b)=>area(b)-area(a))[0];
    if(models.neuralFace&&(lead?!faces.some(f=>faceAtHead(f,lead)):!semantic.city&&!semantic.nature&&!semantic.food)){
      const detections=await models.neuralFace.estimateFaces(ctx.canvas,false,false,true);
      const cascade=faces;
      faces=mergeFaces(detections,faces,w,h).map(f=>({...f,corroborated:!!f.pose&&cascade.some(c=>
        Math.abs(centerX(f)-centerX(c))<.38*f.w&&Math.abs(f.y+f.h/2-c.y-c.h/2)<.38*f.h)}));
    }
    let original=overviewSubject(boxes,faces,semantic);
    const whole=embedded?{x:Math.round(bounds.x*asset.width),y:Math.round(bounds.y*asset.height),
      w:Math.round(bounds.w*asset.width),h:Math.round(bounds.h*asset.height)}:{x:0,y:0,w:asset.width,h:asset.height};
    onStage?.(2);
    const source=models.editorial?(await measureViews(models.editorial,image,asset,[whole]))[0]:null;
    // A dominant person can be missed by the first object pass (e.g. swimming).
    // Recheck physical evidence before assigning a portrait or admitting it as a detail.
    original=correctSourceSubject(original,source?.review);
    const primaryPerson=!original.semanticSubject&&original.genre!=="portrait"&&original.genre!=="food"&&
      source?.review?.portrait>.90&&source.review.food<.35&&source.review.landscape<.50;
    let unverifiedPrimaryPerson=false;
    if(primaryPerson&&models.objects&&models.neuralFace){
      const [again,detectedFaces]=await Promise.all([
        models.objects.detect(ctx.canvas,16,.25),models.neuralFace.estimateFaces(ctx.canvas,false,false,true)
      ]);
      signal.throwIfAborted();
      const bodies=again.filter(b=>b.class==="person"&&b.score>=.30).map(b=>({
        label:"person",score:b.score,x:b.bbox[0]/w,y:b.bbox[1]/h,w:b.bbox[2]/w,h:b.bbox[3]/h}));
      if(bodies.length)boxes.splice(0,boxes.length,...boxes.filter(b=>b.label!=="person"),...bodies);
      const cascade=faces;
      faces=mergeFaces(detectedFaces,faces,w,h).map(f=>({...f,corroborated:!!f.pose&&cascade.some(c=>
        Math.abs(centerX(f)-centerX(c))<.38*f.w&&Math.abs(f.y+f.h/2-c.y-c.h/2)<.38*f.h)}));
      lead=boxes.filter(b=>b.label==="person").sort((a,b)=>area(b)-area(a))[0];
      original=overviewSubject(boxes,faces,semantic);
      unverifiedPrimaryPerson=original.genre!=="portrait";
    }
    let portraitProof=original.semanticSubject?null:preview.portraitProof;
    if(original.genre==="portrait"&&!portraitProof){
      const review=await reviewPortrait(asset,part,preview,original.people[0],semantic,models,signal).catch(()=>{
        signal.throwIfAborted();
        return null;
      });
      portraitProof=review?.proof||{accepted:false,merit:0,reason:"可供核对的相邻人物画面不足"};
      if(review?.alternate&&!previews.some(p=>Math.abs(p.time-review.alternate.time)<.04))previews.push(review.alternate);
    }
    let identified=travelSubject(original,semantic,boxes,source,portraitProof);
    if(unverifiedPrimaryPerson&&!["portrait","documentary"].includes(identified.genre))
      identified={genre:"other",people:[],confidence:0,candidateOnly:true,evidence:"人物主体还需要确认"};
    let {dish,genre,people,confidence,evidence,subjectFit}=identified;
    if(dish)dish=foodContainer(dish,boxes);
    onReview?.({time:preview.time,reason:"subject",genre,source,quality:preview.quality,proof:portraitProof});
    if(portraitProof?.damaged||portraitProof?.closed&&genre==="portrait"||portraitProof?.incidental&&genre!=="documentary")continue;
    if(genre!=="portrait")portraitProof=null;
    if(genre==="portrait"&&portraitProof?.accepted)subjectFit=Math.max(subjectFit,.72+.26*portraitProof.merit);
    // Subject uncertainty is separate from photographic damage. Keep a
    // distinct usable frame available even when no category is confirmed.
    const scene=people.length?portraitScene(describePeople(grid,people,faces.filter(f=>people.some(body=>faceAtHead(f,body))))):null;
    const primary=people[0],head=primary&&(portraitProof?.head||faces.find(f=>faceAtHead(f,primary))||{
      x:primary.x+primary.w*.25,y:primary.y+primary.h*.025,w:primary.w*.50,h:primary.h*.22});
    let rating=source?.rating??null;
    if(rating===null&&models.aesthetic&&genre!=="other"){
      rating=await aestheticRating(models.aesthetic,ctx.canvas);
    }
    const ratios={},quality=Number(preview.quality??part.quality??.5);
    const tiles=preview.focusTiles||focusMap(pixels);
    const mask=["landscape","food","city"].includes(genre)?await personMask(ctx.canvas,models.maskModel).catch(()=>null):null;
    for(const ratio of photoRatios){
      let p=dish?foodCrop(grid,asset,ratio,dish):frameOptions(grid,people,asset,ratio,scene);
      if(dish&&ratio.key==="wide"&&p&&models.editorial){
        const wider=foodCrop(grid,asset,ratio,dish,{context:true});
        if(wider&&wider.crop.w*wider.crop.h>p.crop.w*p.crop.h*1.08){
          const compared=await measureViews(models.editorial,image,asset,[p.crop,wider.crop],source);
          const close=compared[0]?.review,context=compared[1]?.review;
          // A visible complete dish competes as a real alternative; no blind zoom bonus.
          if(context&&close&&context.admission>=.70&&context.score>=close.score-.015)p=wider;
        }
      }
      if(genre==="portrait"&&p?.crop&&visibleCoverage(head,p.crop,asset)<.91){
        const solo=portraitScene(describePeople(grid,[primary],faces.filter(f=>faceAtHead(f,primary))));
        p=frameOptions(grid,[primary],asset,ratio,solo);
        if(!p?.crop||visibleCoverage(head,p.crop,asset)<.91)continue;
      }
      const lowLightNight=preview.lowLightStructure?(semantic.night||0):0;
      const lightingVerified=source&&(preview.lowLightStructure||source.night>.75&&source.landmarkIntent>.65)&&
        Math.max(source.sunset,source.night,lowLightNight)>.40&&(genre==="landscape"||genre==="city"&&(semantic.city||source.landmarkIntent>.56));
      const nightDetail=lightingVerified&&p?.crop?nightExposure(grid,p.crop,asset):null;
      if(!p?.crop||p.clipped>.51&&!nightDetail?.readable||(genre==="portrait"&&(p.headFit<.90||p.edgeCuts))){
        onReview?.({time:preview.time,ratio:ratio.key,reason:"crop-shape",crop:p?.crop,clipped:p?.clipped});continue;}
      if(genre==="portrait"&&portraitProof?.forehead){
        const [x,y]=portraitProof.forehead,box=p.crop;
        if(x*asset.width<box.x||x*asset.width>box.x+box.w||y*asset.height<box.y-.005*asset.height||y*asset.height>box.y+box.h)continue;
      }
      if(mask&&genre!=="landscape"){
        const rect={x:p.crop.x/asset.width,y:p.crop.y/asset.height,w:p.crop.w/asset.width,h:p.crop.h/asset.height};
        if(foregroundObstructs(genre,mask,rect,dish?.dish))continue;
      }
      const focus=cropFocus(tiles,p.crop,asset),blur=directionalBlur(grid,p.crop,asset);
      if(identified.subject&&visibleCoverage(identified.subject,p.crop,asset)<.84)continue;
      const candidate={...p,genre,quality,focus,blur,subjectFit,portraitProof,lightingVerified,nightExposure:nightDetail};
      const rejection=!eligibleCandidate(candidate)?"candidate-quality":reviewCrop(image,asset,candidate,
        {head,body:lead,objects:boxes,titleSuggestion:edit==="title",street:!!semantic.city&&genre==="other"});
      if(rejection){onReview?.({time:preview.time,ratio:ratio.key,reason:rejection,focus,blur,clipped:p.clipped});continue;}
      const moment=genre==="portrait"&&portraitProof?(portraitProof.accepted ? .15+.35*portraitProof.merit : -.48):0;
      ratios[ratio.key]={crop:p.crop,score:p.score,clipped:p.clipped,detail:p.detail,focus,maskChecked:!!mask,
        blur,rules:p.rules,headFit:p.headFit,edgeCuts:p.edgeCuts,foodFit:p.foodFit,foodFill:p.foodFill,containerFit:p.containerFit,foodExtentKnown:p.foodExtentKnown,
        lightingVerified:candidate.lightingVerified,nightExposure:nightDetail,bodyFit:primary?visibleCoverage(primary,p.crop,asset):undefined,
        signature:p.signature||cropSignature(grid,p.crop,asset),merit:quality*.32+p.score*.28+(rating??4.4)*.14+.17*focus+moment};
    }
    if(source){
      onStage?.(3);
      const frames=Object.values(ratios);
      const scores=await measureViews(models.editorial,image,asset,frames.map(f=>f.crop),embedded?null:source);
      frames.forEach((frame,i)=>{frame.editorial=scores[i];});
    }
    if(genre==="landscape"){
      const entries=Object.entries(ratios),crops=entries.map(([,framing])=>framing.crop);
      const decisions=models.scenes?await models.scenes.reviewLandscapeCrops(image,asset,crops,boxes):[];
      signal.throwIfAborted();
      for(const [i,[key,framing]] of entries.entries()){
        const decision=decisions[i]||(lightingLandscape(source,framing.editorial,boxes)?{genre:"landscape",evidence,confidence:framing.editorial.landscape}:null),{x,y,w,h}=framing.crop;
        const rect={x:x/asset.width,y:y/asset.height,w:w/asset.width,h:h/asset.height};
        if(!decision||mask&&foregroundObstructs(decision.genre,mask,rect,decision.dish)){
          onReview?.({time:preview.time,ratio:key,reason:decision?"foreground-mask":"crop-topic"});
          delete ratios[key];
          continue;
        }
        Object.assign(framing,{genre:decision.genre,evidence:decision.evidence,confidence:decision.confidence});
        if(decision.dish){
          framing.foodFit=visibleCoverage(decision.dish,framing.crop,asset);
          framing.foodFill=decision.dish.w*asset.width*decision.dish.h*asset.height/(w*h);
        }
      }
    }
    const accepted=Object.keys(ratios);
    if(accepted.length&&await motion.test(image,preview.seek??preview.time)){
      onReview?.({time:preview.time,reason:"dissolve"});continue;}
    onReview?.({time:preview.time,reason:"finished",formats:accepted});
    if(accepted.length){
      const representative=ratios.wide??ratios[accepted[0]];
      options.push({time:preview.time,seek:preview.seek??preview.time,exact:!!preview.exact,poster:preview.poster,
        genre:representative.genre??genre,evidence:representative.evidence??evidence,confidence:representative.confidence??confidence,
        rating,quality,subjectFit,portraitProof,sourceEditorial:source,sourceHead:head,sceneObjects:boxes,
        sourceSignature:Array.from(cropSignature(grid,whole,asset)),action:!!identified.action,detailSubject:!!identified.subject,candidateOnly:!!identified.candidateOnly,ratios});
    }
    ctx.canvas.width=ctx.canvas.height=1;
  }
  return options;
  }finally{motion.close();}
}
function overviewPick(part,item,format,asset,keys,model){
  let framing=item.ratios[format.key];
  if(framing?.expandedFinal?.finalModel===model&&model&&keys?.has(cropKey(item.time,framing.crop))){
    framing={...framing,editorial:framing.expandedFinal};
  }
  if(!framing)return null;
  let genre=framing.genre??item.genre;
  const v=framing.editorial,c=framing.crop;
  if(genre==="landscape"&&v?.landscape<.52&&v.detail>.55&&v.placeIntent<.54)genre=item.detailSubject?"detail":"other";
  const size=asset.width*asset.height,sourceFraction=size?c.w*c.h/size:1;
  const rect=size?{x:c.x/asset.width,y:c.y/asset.height,w:c.w/asset.width,h:c.h/asset.height}:null;
  const vehicles=genre==="landscape"&&rect?(item.sceneObjects||[]).filter(b=>["car","bus","truck"].includes(b.label)&&
    b.y+b.h>rect.y+.82*rect.h&&b.x+b.w/2>rect.x&&b.x+b.w/2<rect.x+rect.w):[];
  const trafficForeground=vehicles.length>=2&&vehicles.reduce((area,b)=>area+b.w*b.h,0)>.07*sourceFraction;
  const pick={time:item.time,seek:item.seek,exact:item.exact,genre,framingRatioKey:format.key,
        crop:framing.crop,score:framing.merit,composition:framing.score,clipped:framing.clipped,detail:framing.detail,blur:framing.blur,signature:framing.signature,
        quality:item.quality,confidence:framing.confidence??item.confidence,subjectFit:item.subjectFit,portraitProof:item.portraitProof,focus:framing.focus,
        headFit:framing.headFit,edgeCuts:framing.edgeCuts,bodyFit:framing.bodyFit,foodFit:framing.foodFit,foodFill:framing.foodFill,
        editorial:framing.editorial,sourceEditorial:item.sourceEditorial,action:item.action,detailSubject:item.detailSubject,
        candidateOnly:item.candidateOnly,cropBounds:rect,sourceFraction,trafficForeground,lightingVerified:framing.lightingVerified,nightExposure:framing.nightExposure,
        maskChecked:framing.maskChecked,titleOverlay:framing.titleOverlay,sourceHead:item.sourceHead,sceneObjects:item.sceneObjects,rules:framing.rules,
        sourceRating:item.rating,sourcePoster:item.poster,sourceSignature:item.sourceSignature,overview:true,overviewReason:(genre==="portrait"&&item.portraitProof?.reason)||notes[genre],chapter:part.chapter,partName:part.name};
  const previousSubject=photographicSubject(pick);
  const subject=diagnosticSubject(pick.editorial,previousSubject);
  if(lacksNewSubjectProof(previousSubject,subject,pick))pick.earlySubjectUnverified=true;
  if(subject!==genre){pick.genre=subject;pick.overviewReason=notes[subject];}
  return pick;
}
function framingMerit(p,asset,preferred){
  const merit=editorialMerit(p);
  const context=["landscape","documentary","city"].includes(p.genre)||p.portraitProof?.environmental;
  const retained=asset.width&&asset.height?p.crop.w*p.crop.h/(asset.width*asset.height):1;
  if(Number.isFinite(p.editorial?.pairKeep))
    return (merit??(-1+p.score*.05))+(context ? .15 : .045)*retained+(preferred===p.framingRatioKey ? .009 : 0);
  return (merit??(-1+p.score*.05))+(context ? .16 : .025)*retained+
    (preferred===p.framingRatioKey ? .036 : 0);
}
export function overviewAlbum(asset,ratio,mode,{includeNearby=false,formats,upright=false,preferFinal=false,finalKeys}={}){
  const picks=[];
  const reviewed=p=>p.editorial?.finalModel===preferFinal&&(!finalKeys||finalKeys.has(pickKey(p)));
  const choices=formats?.length?formats:[ratio];
  for(const part of asset.parts){
    const members=[];
    for(const item of part.overview||[]){
      const options=choices.flatMap(format=>{
        const pick=overviewPick(part,item,format,asset,finalKeys,preferFinal);
        if(!eligibleCandidate(pick))return [];
        const e=pick.editorial;
        const reviewed=e?.finalModel===finalModelVersion&&e.finalCategoryVersion==="37d24d430084"&&e.finalCategoryOriginal===pick.genre&&notes[e.finalCategory]
          ?{...pick,genre:e.finalCategory,overviewReason:notes[e.finalCategory]}:pick;
        const corrected=correctedPhoto(asset,format,reviewed);
        return mode==="auto"||corrected.genre===mode?[corrected]:[];
      });
      if(!options.length)continue;
      const best=options.sort((a,b)=>(preferFinal?Number(reviewed(b))-Number(reviewed(a)):0)||Number(firstUseQualified(b,editorialMerit(b)))-Number(firstUseQualified(a,editorialMerit(a)))||framingMerit(b,asset,ratio.key)-framingMerit(a,asset,ratio.key))[0];
      // Apply intent before queue construction too, so the vertical crop can
      // actually receive a final assessment. Never substitute an unseen crop.
      const alternate=upright&&best.crop.w>=best.crop.h&&options.find(p=>
        p.crop.h>p.crop.w&&p.genre===best.genre&&!p.edgeCuts&&!(p.headFit<.9)&&
        !p.editorial?.finalSubjectBlocked&&(!preferFinal||!reviewed(best)||reviewed(p))&&
        firstUseQualified(p,editorialMerit(p))&&editorialMerit(p)>=editorialMerit(best)-.055);
      members.push(alternate||best);
    }
    if(includeNearby){picks.push(...members);continue;}
    const kept=[];
    for(const p of members.sort((a,b)=>(preferFinal?Number(reviewed(b))-Number(reviewed(a)):0)||Number(firstUseQualified(b,editorialMerit(b)))-Number(firstUseQualified(a,editorialMerit(a)))||Number(publishable(b))-Number(publishable(a))||
      (editorialMerit(b)??-1)-(editorialMerit(a)??-1)||b.score-a.score)){
      if((finalKeys&&reviewed(p))||!kept.some(other=>other.genre===p.genre&&Math.abs(other.time-p.time)<10&&
        (!p.signature||!other.signature||visualDistance(p.signature,other.signature)<.13)))kept.push(p);
    }
    picks.push(...kept);
  }
  let all=picks;
  for(const format of choices)all=includeGenreEdits(asset,format,mode,all,asset.partScope);
  return all.sort((a,b)=>(b.score??0)-(a.score??0)||a.time-b.time);
}
export function photoThumbnail(img,pick,asset){
  img.src=pick.sourcePoster;img.style.width=100*asset.width/pick.crop.w+"%";
  img.style.height=100*asset.height/pick.crop.h+"%";img.style.maxWidth="none";img.style.aspectRatio="auto";
  img.style.position="absolute";img.style.left=-100*pick.crop.x/pick.crop.w+"%";img.style.top=-100*pick.crop.y/pick.crop.h+"%";
}
