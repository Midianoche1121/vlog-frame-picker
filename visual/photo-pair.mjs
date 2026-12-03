import {pairCalibration} from "./photo-pair-model.mjs?edition=101";
import {finishAssessment} from "./photo-finish.mjs?edition=101";

import {confirmedSemanticGenre} from "./subject-semantics.mjs?edition=101";

const unit=value=>Math.max(0,Math.min(1,value));
const geometricMean=(a,b)=>Math.sqrt(Math.max(0,a*b));
const area=box=>box.w*box.h;
const peopleIn=p=>(p.sceneObjects||[]).filter(box=>box.label==="person"&&area(box)>.003);
const animals=new Set(["bird","cat","dog","horse","sheep","cow","elephant","bear","zebra","giraffe"]);
const vehicles=new Set(["car","bus","truck","motorcycle","boat"]);
const topicKey={landscape:"topicLandscape",city:"topicCity",portrait:"topicPortrait",documentary:"topicDocumentary",food:"topicFood",detail:"topicDetail"};

// Keep the evidence for a real subject separate from its photographic quality.
export function confirmedMeal(p){
  const v=p.editorial;
  return !!(v&&p.genre==="food"&&p.foodFit>=.87&&p.foodFill>=.065&&p.foodFill<=1.06&&
    v.topicFood>=.72&&v.food>=.60&&v.foodCrop>=.36&&p.blur<.52);
}
export function photographicSubject(p){
  const v=p.editorial,previous=p.genre;
  const visual=v?.review,source=p.sourceEditorial?.review;
  const semantic=confirmedSemanticGenre(visual?.semantics,source?.semantics,previous);
  if(semantic!==previous)return semantic;
  const original=p.sourceEditorial;
  // People inside a built passage do not turn that passage into natural scenery.
  if(previous==="landscape"&&v?.topicCity>.70&&original?.topicCity>.65&&
    v.topicLandscape<.40&&original.topicLandscape<.40&&
    [visual,source].every(r=>r?.semantics?.architecture>r.semantics.landscape+.035&&
      r.semantics.architecture>Math.max(r.semantics.food,r.semantics.animal)+.025))return "city";
  // Stable detection of a visitor is insufficient to call a landmark photograph
  // a portrait. Preserve deliberate faces and environmental portraits.
  if(previous==="portrait"&&!p.portraitProof?.face&&!p.portraitProof?.environmental&&
    [v,original].every(r=>r?.topicCity>.80&&r.topicCity>r.topicPortrait+.50&&r.landmarkIntent>.65)&&
    [visual,source].every(r=>r?.city>.45&&r.city>3*r.portrait))return "city";
  // Strong agreement on a landmark should not be overridden by its dusk/night palette.
  if(["city","landscape"].includes(previous)&&visual?.city>.90&&source?.city>.90&&
    visual.city>visual.landscape+.25&&source.city>source.landscape+.25&&
    v.landmarkIntent>.65)return "city";
  // A stationary statue can satisfy body tracking; visual subject evidence must agree.
  if(previous==="portrait"&&!p.portraitProof?.face&&!p.portraitProof?.environmental&&
    visual?.portrait<.12&&source?.portrait<.12&&visual.detail>.75&&source.detail>.70)return "detail";
  // A masked swimmer can be a clear travel subject even when face landmarks are unavailable.
  // Keep uncertain intent in documentary, with the ordinary quality gate still required.
  if(previous==="detail"&&!p.detailSubject&&visual?.portrait>.80&&source?.portrait>.80&&
    visual.portrait>visual.detail+.20&&source.portrait>source.detail+.20&&
    Math.min(visual.documentary,source.documentary)>.35&&visual.food<.20&&source.food<.20&&
    !(p.sceneObjects||[]).some(b=>animals.has(b.label)&&area(b)>.012))return "documentary";
  // Stable body geometry alone cannot establish photographic intent. When both
  // semantic models reject a portrait or human scene in both views, retain it
  // as an unclassified candidate instead of promoting it as a rare portrait.
  if(previous==="portrait"&&!p.portraitProof?.face&&[v,original].every(r=>
    r?.topicPortrait<.15&&r.topicDocumentary<.35&&r.review?.portrait<.10&&r.review.documentary<.35))return "other";
  if(!Number.isFinite(v?.pairKeep))return previous;
  const people=peopleIn(p);
  const hasAnimal=p.sceneObjects?.some(b=>animals.has(b.label)&&area(b)>.012);
  const person=people.reduce((largest,b)=>Math.max(largest,area(b)),0);
  const livestock=p.sceneObjects?.some(b=>["cow","horse","sheep"].includes(b.label)&&area(b)>.043&&b.score>.39);
  if(livestock&&["detail","landscape"].includes(previous)&&v.topicDocumentary>.53&&v.topicFood<.25)
    return "documentary";
  if(previous==="landscape"&&v.topicDetail>.58&&v.topicDetail>v.topicLandscape+.08&&v.landmarkIntent<.34&&v.topicCity<.26)return "detail";
  if(previous==="food"&&v.topicDetail>.75&&v.topicDetail>v.topicFood&&v.detailIntent>v.foodIntent&&
    v.food<.77&&!p.sceneObjects?.some(b=>["bowl","dining table","fork","spoon","wine glass"].includes(b.label)))return "detail";
  if(previous==="city"&&v.topicLandscape>v.topicCity+.035&&v.topicLandscape>.74&&v.landmarkIntent<.59&&
    Math.max(v.sunset,v.night)>.42)return "landscape";
  if(previous==="food"&&v.topicDetail>.79&&v.topicDetail>v.topicFood+.05&&
    p.sceneObjects?.some(b=>b.label==="vase"&&area(b)>.10)&&
    !p.sceneObjects.some(b=>["bowl","plate","dining table","fork","spoon"].includes(b.label)))return "detail";
  if(previous==="portrait"&&v.topicDetail>.76&&v.topicDetail>v.topicPortrait+.20&&v.topicDocumentary<.31)return "detail";
  if(previous==="city"&&!p.lightingVerified?.label&&v.landscape>.54&&v.city<.18&&v.placeIntent>.60&&
    v.landscape-v.city>.38&&!people.length&&v.topicLandscape>.62)return "landscape";
  if(previous==="city"&&!p.lightingVerified?.label&&v.topicLandscape>.69&&v.topicLandscape>v.topicCity+.28)return "landscape";
  if(previous==="landscape"&&v.topicCity>.65&&v.topicDocumentary>.64&&people.length&&v.topicCity>v.topicLandscape)return "documentary";
  if(previous==="detail"&&!p.detailSubject&&!hasAnimal&&v.topicCity>.62&&v.city>.28&&v.topicLandscape<.20&&v.landmarkIntent>.61)return "city";
  if(previous==="food"&&v.topicFood<.26&&v.food<.21&&v.topicLandscape>.77&&v.landscape>.49)return "landscape";
  if(previous==="detail"&&!hasAnimal&&!p.detailSubject&&v.topicLandscape>.70&&
    v.topicLandscape>v.topicDetail+.08&&v.landscape>.51)return "landscape";
  if(previous==="portrait"&&p.portraitProof?.accepted&&p.portraitProof.stable&&!p.portraitProof.face&&
    v.topicDocumentary>.72&&v.topicDocumentary>v.topicPortrait+.25&&v.storyIntent>.55)return "documentary";
  if(previous==="portrait"&&p.portraitProof?.environmental&&!p.portraitProof?.face){
    if(v.topicDocumentary>.67&&v.topicDocumentary>v.topicPortrait+.12)return "documentary";
    if(v.topicLandscape>.80&&v.topicLandscape>v.topicPortrait+.33&&v.topicDocumentary<.66)return "landscape";
  }
  if(previous==="landscape"&&people.length&&v.topicDocumentary>.73&&v.topicDocumentary>v.topicLandscape+.19)return "documentary";
  if(previous==="landscape"&&hasAnimal&&v.topicDetail>.72&&v.topicDetail>v.topicLandscape+.20)return "detail";
  if(previous==="documentary"&&!p.action&&person<.14&&v.topicLandscape>.83&&v.topicDocumentary<.39)return "landscape";
  // An object detector alone can mistake textiles or shop displays for food.
  // Keep disagreement in the unclassified pool rather than assigning a new topic.
  if(previous==="other"&&v.topicCity>.78&&v.landmarkIntent>.62&&v.placeIntent>.55&&v.food<.25)return "city";
  if(previous==="other"&&v.topicLandscape>.73&&v.placeIntent>.56&&v.food<.20&&v.topicFood<.35&&!people.length)return "landscape";
  if(previous==="food"&&v.food<.17&&v.topicFood<.50)return "other";
  return previous;
}

export function nearbyView(p,q,seconds){
  const a=p.editorial?.viewprint,b=q.editorial?.viewprint;
  if(!a||a.length!==b?.length)return false;
  let cross=0,xx=0,yy=0;
  for(let i=0;i<a.length;i++){cross+=a[i]*b[i];xx+=a[i]*a[i];yy+=b[i]*b[i];}
  const same=p.genre===q.genre,related=["landscape","city","documentary"].includes(p.genre)&&["landscape","city","documentary"].includes(q.genre);
  const cutoff=seconds<75 ? .64 : seconds<200 ? .72 : .88;
  return (same||related)&&cross>Math.sqrt(xx*yy)*(cutoff+(same?0:.06));
}

export function foregroundInterruption(p){
  const rect=p.cropBounds??{x:0,y:0,w:1,h:1};
  if(!["city","landscape","documentary"].includes(p.genre))return false;
  const objects=(p.sceneObjects||[]).filter(b=>{
    const w=Math.max(0,Math.min(b.x+b.w,rect.x+rect.w)-Math.max(b.x,rect.x));
    const h=Math.max(0,Math.min(b.y+b.h,rect.y+rect.h)-Math.max(b.y,rect.y));
    return w*h>.003*rect.w*rect.h;
  });
  const closeToBottom=b=>b.y+b.h>rect.y+.95*rect.h;
  if(p.genre==="landscape"&&p.editorial.roadObstruction>.62&&p.editorial.viewObstruction>.57&&objects.some(b=>
    ["car","truck","bus"].includes(b.label)&&closeToBottom(b)&&area(b)>.032*rect.w*rect.h))return true;
  if(p.genre==="city"&&p.editorial.roadObstruction>.56&&p.editorial.viewObstruction>.65){
    const crossing=objects.filter(b=>b.label==="person"&&closeToBottom(b)&&area(b)>.036*rect.w*rect.h);
    if(crossing.length>=2&&crossing.some(b=>b.x<rect.x+.03*rect.w||b.x+b.w>rect.x+.97*rect.w))return true;
  }
  const phone=objects.some(b=>b.label==="cell phone"&&b.score>.35&&area(b)>.006&&b.y+b.h>rect.y+.54*rect.h);
  if(phone&&p.genre!=="documentary")return true;
  if(p.genre==="city"&&p.sourceFraction<.58&&p.editorial.roadObstruction>.40&&p.editorial.viewObstruction>.52&&
    objects.some(b=>["bus","car","truck"].includes(b.label)&&b.y+b.h>rect.y+.86*rect.h))return true;
  const people=objects.filter(b=>b.label==="person"&&area(b)>.009);
  if(p.genre==="landscape"&&p.editorial.roadObstruction>.48&&p.editorial.pairKeep<.48&&people.some(b=>
    area(b)>.045*rect.w*rect.h&&(b.x<rect.x+.025*rect.w||b.x+b.w>rect.x+.975*rect.w)&&b.y+b.h>rect.y+.85*rect.h))return true;
  if(p.genre==="landscape"&&people.some(b=>b.y>rect.y+.48*rect.h&&b.y+b.h>rect.y+.94*rect.h&&
    (b.x<rect.x+.025*rect.w||b.x+b.w>rect.x+.975*rect.w)&&area(b)>.039*rect.w*rect.h))return true;
  if(p.genre==="documentary"&&!p.action&&people.length>=2&&p.editorial.viewObstruction>.66&&
    p.editorial.roadObstruction>.51&&people.some(b=>area(b)>.12*rect.w*rect.h&&
      b.y>rect.y+.39*rect.h&&b.y+b.h>rect.y+.94*rect.h))return true;
  if(p.genre==="documentary"&&p.editorial.viewObstruction>.75&&people.length>=3&&people.some(b=>
    (b.x<=rect.x+.01*rect.w||b.x+b.w>=rect.x+.99*rect.w)&&b.y+b.h>=rect.y+.95*rect.h))return true;
  // Visitors near the lower edge can provide scale while the landmark remains
  // fully visible. Their number and location alone do not establish obstruction;
  // the checks above require additional visual evidence of a damaged view.
  return false;
}

export function pairFeatures(p){
  const v=p.editorial,frame=finishAssessment(p);
  if(!Number.isFinite(v?.plateKeep)||!frame)return null;
  const objects=p.sceneObjects||[],people=peopleIn(p),food=p.genre==="food",portrait=p.genre==="portrait";
  const vehicle=objects.reduce((a,b)=>vehicles.has(b.label)?Math.max(a,area(b)):a,0);
  const subject=v[topicKey[p.genre]]??.25,source=p.sourceFraction??1;
  // Keep the legacy caption slot neutral for all frames in the trained feature vector.
  return [v.pairKeep,v.pairReject,frame.keep,frame.reject,v.finish??v.keep,v.albumKeep,v.albumReject,
    unit((v.rating-3.2)/2.8),p.focus??.5,p.blur??0,p.clipped??0,p.quality??.5,0,
    source,frame.range,frame.horizontalDetail,frame.skyContrast,frame.highTone,vehicle,
    Math.min(1,people.length/3),people.reduce((a,b)=>Math.max(a,area(b)),0),subject,
    food?1:0,food?v.plateKeep:0,food?v.plateReject:0,food?v.foodCrop:0,
    food?p.foodFit??0:0,food?unit((p.foodFill??0)/.40):0,food?frame.warmArea:0,
    portrait?1:0,portrait?v.portraitIntent:0,p.genre==="landscape"?1:0,
    p.genre==="city"?1:0,p.genre==="documentary"?1:0,p.genre==="detail"?1:0,
    geometricMean(v.topicFood,v.food),0,Math.max(v.sunset,v.night),p.lightingVerified?1:0,
    v.scenicKeep??.5,v.scenicReject??.5,v.viewObstruction??.5,v.emptyView??.5,v.roadObstruction??.5,
    food?v.dishPresentation??.5:0,Number(foregroundInterruption(p))];
}
const assessed=new WeakMap();
export function matchedPreference(p){
  if(assessed.has(p))return assessed.get(p);
  const x=pairFeatures(p);
  if(!x)return null;
  const probability=head=>1/(1+Math.exp(-x.reduce((sum,value,i)=>sum+value*head.w[i],head.b)));
  const score={keep:probability(pairCalibration.keep),reject:probability(pairCalibration.reject)};
  assessed.set(p,score);return score;
}
