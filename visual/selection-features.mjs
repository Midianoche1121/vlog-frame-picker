import {finishAssessment} from "./photo-finish.mjs?edition=101";
import {matchedPreference} from "./photo-pair.mjs?edition=101";

export const selectionFields=[
  "rating","keep","reject","finish","albumKeep","albumReject","pairKeep","pairReject",
  "plateKeep","plateReject","scenicKeep","scenicReject","viewObstruction","emptyView","roadObstruction",
  "dishPresentation","portraitIntent","foodIntent","storyIntent","placeIntent","landmarkIntent","detailIntent",
  "portraitCrop","foodCrop","topicPortrait","topicFood","topicCity","topicLandscape","topicDocumentary","topicDetail",
  "night","sunset","source.keep","source.reject","source.finish","source.portraitCrop","source.foodCrop",
  "source.placeIntent","source.foodIntent","source.portraitIntent",
  "focus","quality","composition","clipped","blur","sourceFraction","subjectFit","headFit","bodyFit","foodFit","foodFill",
  "proof.stable","proof.face","proof.environmental","proof.merit","proof.damaged","proof.incidental",
  "finish.keep","finish.reject","finish.range","finish.horizontalDetail","finish.peak","finish.highTone",
  "judged.keep","judged.reject","subject.coverage","subject.fill","subject.center","subject.cut","subject.count",
  "people.coverage","people.fill","people.count","utensil.fill","frame.width","frame.height"
];
const unit=n=>Math.max(0,Math.min(1,Number(n)||0));
const subjects={
  food:new Set(["bowl","pizza","sandwich","cake","donut","hot dog","apple","orange","banana"]),
  portrait:new Set(["person"]),
  detail:new Set(["dog","cat","cow","horse","sheep","bird","boat","bicycle","cup","wine glass"])
};
function objectFeatures(p){
  const crop=p.cropBounds||{x:0,y:0,w:1,h:1},area=crop.w*crop.h;
  const chosen=[],people=[];let utensil=0;
  for(const b of p.sceneObjects||[]){
    if(b.score<.35||b.w*b.h<=0)continue;
    const overlap=Math.max(0,Math.min(crop.x+crop.w,b.x+b.w)-Math.max(crop.x,b.x))*
      Math.max(0,Math.min(crop.y+crop.h,b.y+b.h)-Math.max(crop.y,b.y));
    if(!overlap)continue;
    const fill=overlap/area,coverage=overlap/(b.w*b.h);
    const center=unit(1-Math.abs((b.x+b.w/2-crop.x)/crop.w-.5)-Math.abs((b.y+b.h/2-crop.y)/crop.h-.5));
    const row={fill,coverage,center,weight:fill*b.score};
    if(subjects[p.genre]?.has(b.label))chosen.push(row);
    if(b.label==="person")people.push(row);
    if(["spoon","fork","knife"].includes(b.label))utensil=Math.max(utensil,fill);
  }
  chosen.sort((a,b)=>b.weight-a.weight);people.sort((a,b)=>b.weight-a.weight);
  const lead=chosen[0],sum=people.reduce((s,r)=>s+r.fill,0);
  return {
    subject:{coverage:lead?.coverage,fill:lead?.fill,center:lead?.center,cut:lead?(1-lead.coverage)*Math.sqrt(lead.fill):0,count:chosen.length/4},
    people:{coverage:sum?people.reduce((s,r)=>s+r.fill*r.coverage,0)/sum:0,fill:sum,count:people.length/4},
    utensil:{fill:utensil},frame:{width:crop.w,height:crop.h}
  };
}
export function selectionFeatures(p){
  const v=p.editorial||{},extra=objectFeatures(p),groups={source:p.sourceEditorial||{},proof:p.portraitProof||{},finish:finishAssessment(p)||{},judged:matchedPreference(p)||{},...extra};
  const values=selectionFields.map(key=>{
    if(key==="rating")return unit((v.rating-3.2)/3);
    const [group,name]=key.split(".");
    return unit(name?groups[group]?.[name]:p[key]??v[key]);
  });
  values.push(...["landscape","city","documentary","portrait","food","detail","other"].map(g=>Number(p.genre===g)));
  values.push(...Array.from({length:48},(_,i)=>(v.viewprint?.[i]??0)/96));
  return values;
}
