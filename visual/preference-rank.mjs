import {mealMarginalScore} from "./meal-novelty.mjs?edition=102";
const mealNoveltyLimits=[0.8084829509042357, 0.9474836297712956];
import {subjectCompetition} from "./subject-consensus.mjs?edition=102";
import {clearlyDifferentFood} from "./food-duplicate.mjs?edition=102";
import {pickKey} from "./progressive-final.mjs?edition=102";
import {selectionAssessment,firstUseQualified} from "./selection-policy.mjs?edition=102";
import {confirmedMeal, matchedPreference, nearbyView} from "./photo-pair.mjs?edition=101";
import {editorialMerit,publishable} from "./photo-quality.mjs?edition=102";
import {cropId} from "./preference-decks.mjs?edition=102";
import {visualDistance} from "./photo-rank.mjs?edition=101";
import {backlitScene,eveningComposition,finishAssessment} from "./photo-finish.mjs?edition=101";

// The stored key identifies the coordinate space shared by previously saved votes and the migrated encoder.
const channels=1024, size=channels+2;
export const featureVersion="nima-pool1024-track2-v1";

export function packFeatures(values,rating,track=[0,0]){
  if(values.length!==channels||!Number.isFinite(rating))throw Error("裁图特征不完整");
  let max=0;
  for(const x of values){if(!Number.isFinite(x))throw Error("裁图特征无效");max=Math.max(max,x);}
  if(max<=0)throw Error("无法读取裁图特征");
  return {v:Uint8Array.from(values,x=>Math.round(255*Math.max(0,x)/max)),rating,track};
}
function vector(sample){
  const out=new Float64Array(size);
  let norm=0;
  for(const x of sample.v)norm+=x*x;
  norm=Math.sqrt(norm)||1;
  for(let i=0;i<channels;i++)out[i]=sample.v[i]/norm;
  out[channels]=sample.track[0]*.40;out[channels+1]=sample.track[1]*.40;
  return out;
}
function dot(weights,input){
  let score=0;
  for(let i=0;i<size;i++)score+=weights[i]*input[i];
  return score;
}
const sigmoid=x=>1/(1+Math.exp(-Math.max(-30,Math.min(30,x))));
const prior=sample=>(sample.rating-4.5)*.50;

// Fit a regularized pairwise logistic model, with the crop rating as a fixed
// prior. Absolute keep/reject examples train a separate, class-balanced gate.
function fit(rows){
  const weights=new Float64Array(size),gradient=new Float64Array(size);
  if(!rows.length)return weights;
  const total=rows.reduce((s,row)=>s+row.weight,0);
  for(let step=0;step<80;step++){
    gradient.fill(0);
    for(const {x,base,label,weight} of rows){
      const err=(label-sigmoid(base+dot(weights,x)))*weight;
      for(let j=0;j<size;j++)gradient[j]+=err*x[j];
    }
    for(let j=0;j<size;j++)weights[j]+=1.5*(gradient[j]/total-.035*weights[j]);
  }
  return weights;
}
export function trainPreference(records){
  const pairs=[],singles=[],keeps=[],rejects=[],votes=new Map(),sources=new Set(),qualityIssues=[];
  for(const r of records){
    if(r.version!==featureVersion)continue;
    if(r.kind==="photo"){
      if(r.answer!=="more"&&r.answer!=="less")continue;
      if(r.answer==="less"&&["occlusion","crop"].includes(r.reason)&&r.photo?.crop){
        qualityIssues.push({film:r.film,reason:r.reason,photo:r.photo});sources.add(r.film);
        continue;
      }
      const input=vector(r.photo),positive=r.answer==="more";
      singles.push({x:input,base:prior(r.photo),label:Number(positive),weight:1});
      (positive?keeps:rejects).push(input);sources.add(r.film);
      continue;
    }
    const rank=r.answer==="a"||r.answer==="b";
    if(!rank&&r.answer!=="neither")continue;
    const a=vector(r.a),b=vector(r.b);
    sources.add(r.film);
    if(rank){
      const winner=r.answer==="a"?r.a:r.b;
      const difference=a.map((v,i)=>v-b[i]);
      pairs.push({x:difference,base:prior(r.a)-prior(r.b),label:Number(r.answer==="a"),weight:1});
      keeps.push(r.answer==="a"?a:b);
      const id=r.film+"|"+winner.key;votes.set(id,(votes.get(id)||0)+1);
    }else{
      rejects.push(a,b);
      for(const sample of [r.a,r.b]){
        const id=r.film+"|"+sample.key;votes.set(id,(votes.get(id)||0)-1);
      }
    }
  }
  if(!pairs.length&&!singles.length&&!qualityIssues.length)return null;
  const weights=fit([...pairs,...singles]);
  const gate=rejects.length&&keeps.length?fit([
    ...keeps.map(x=>({x,base:0,label:1,weight:1/keeps.length})),
    ...rejects.map(x=>({x,base:0,label:0,weight:1/rejects.length}))
  ]):null;
  return {count:pairs.length,feedbackCount:singles.length+qualityIssues.length,sources,weights,gate,votes,qualityIssues};
}
export function preferenceSummary(model){
  return [model.count&&model.count+" 组盲选",model.feedbackCount&&model.feedbackCount+" 次照片反馈"].filter(Boolean).join("和");
}
function sameFlaw(issue,pick,frame){
  const {photo,reason}=issue;
  if(!pick||Math.abs(photo.time-pick.time)>1||photo.chapter&&pick.chapter&&photo.chapter!==pick.chapter)return false;
  if(reason==="occlusion")return true;
  const sx=frame?.width&&photo.width?frame.width/photo.width:1,sy=frame?.height&&photo.height?frame.height/photo.height:1;
  const a=photo.crop,b=pick.crop,x=a.x*sx,y=a.y*sy,w=a.w*sx,h=a.h*sy;
  const overlap=Math.max(0,Math.min(x+w,b.x+b.w)-Math.max(x,b.x))*Math.max(0,Math.min(y+h,b.y+b.h)-Math.max(y,b.y));
  return overlap/(w*h+b.w*b.h-overlap)>=.8;
}
export function scoreCrop(model,sample,film,key,pick,frame){
  const issues=model.qualityIssues||[];
  const x=vector(sample),n=model.count+model.feedbackCount-issues.length;
  const strength=n/(n+4),keep=model.gate?sigmoid(strength*dot(model.gate,x)):.5;
  const eligible=(model.votes.get(film+"|"+key)||0)>=0&&keep>=.38&&!issues.some(issue=>issue.film===film&&sameFlaw(issue,pick,frame));
  return {score:prior(sample)+strength*dot(model.weights,x),eligible};
}

// Compose an album from photographs that independently pass the same quality
// gate. Diversity changes the order; it never fills a missing category with rejects.
// Calibrated on development videos. Apply the bounded adjustments only after
// eligibility checks so a high aesthetic score cannot admit a rejected crop.
export function finalPortfolioMerit(baseMerit,rating,publishScore){
  if(!Number.isFinite(rating))return baseMerit;
  const appearance=Math.max(-1,Math.min(1,(rating-4.5)/1.25));
  const publish=Number.isFinite(publishScore)?Math.max(0,Math.min(1,publishScore))-.5:0;
  return baseMerit+0.0125*appearance+0.14*publish;
}
export function fullFilmPicks(groups,picks,limit=25){
  const ranked=groups.flatMap(group=>{
    const qualified=group.map(i=>({i,p:picks[i],merit:editorialMerit(picks[i])}))
      .filter(({p,merit})=>!p.poseOption&&!p.sameMoment&&(!picks.finalPortfolio||(p.editorial?.finalModel===picks.finalPortfolio&&(!picks.finalPortfolioKeys||picks.finalPortfolioKeys.has(pickKey(p)))&&!((p.genre==="food"||p.editorial.finalCategoryOriginal==="food")&&p.editorial.finalFoodRejected)))&&firstUseQualified(p,merit))
      .map(row=>picks.finalPortfolio&&row.p.editorial?.finalModel===picks.finalPortfolio
        ? {...row,merit:finalPortfolioMerit(row.merit,row.p.editorial.rating,row.p.editorial.finalPublishScore)}
        : row)
      .sort((a,b)=>b.merit-a.merit);
    return qualified.length?[{group:qualified.map(r=>r.i),p:qualified[0].p,merit:qualified[0].merit}]:[];
  }).sort((a,b)=>b.merit-a.merit||a.p.time-b.p.time);
  const chosen=[],scenic=new Set(["landscape","city","documentary"]);
  let remaining=ranked,placeCount=0;
  function priority(row){
    const related=chosen.filter(other=>sameEvent(other.p,row.p)).length;
    const coverage=scenic.has(row.p.genre)&&placeCount<10?.045:0;
    // Category abundance must not demote an otherwise stronger photograph.
    // Diversity comes from distinct views and events, not filling every genre.
    const categoryCount=chosen.filter(other=>other.p.genre===row.p.genre).length;
    // A bounded variety bonus distinguishes otherwise close qualified photos.
    // It cannot admit an unqualified picture or impose a category minimum.
    const portraitFraming=row.p.genre==="portrait"&&Number.isFinite(row.p.editorial?.portraitCrop)
      ? Math.max(0,Math.min(1,row.p.editorial.portraitCrop)):1;
    const variety=.04*portraitFraming/(1+categoryCount);
    const merit=picks.finalPortfolio?mealMarginalScore(row.p,row.merit,subjectCompetition(row.p,row.merit),chosen,mealNoveltyLimits):row.merit;
    return merit+coverage+variety-.14*related;
  }
  while(chosen.length<limit&&remaining.length){
    const next=remaining.reduce((a,b)=>priority(a)>=priority(b)?a:b);
    chosen.push(next);
    const p=next.p;
    if(scenic.has(p.genre))placeCount++;
    remaining=remaining.filter(row=>row!==next&&!duplicateMoment(p,row.p)&&
      (!scenic.has(row.p.genre)||chosen.filter(other=>scenic.has(other.p.genre)&&
        Math.abs(other.p.time-row.p.time)<180&&similarity(other.p,row.p)>.62).length<2));
  }
  return chosen.map(row=>row.group);
}
function similarity(a,b){
  const x=a.sourceEditorial?.viewprint||a.editorial?.viewprint;
  const y=b.sourceEditorial?.viewprint||b.editorial?.viewprint;
  if(!x?.length||x.length!==y?.length)return 0;
  let xy=0,xx=0,yy=0;
  for(let i=0;i<x.length;i++){xy+=x[i]*y[i];xx+=x[i]*x[i];yy+=y[i]*y[i];}
  return xy/Math.sqrt(Math.max(1e-12,xx*yy));
}
function sameEvent(a,b){
  const seconds=Math.abs(a.time-b.time);
  if(seconds>=150)return false;
  const x=a.sourceEditorial?.review?.contentprint,y=b.sourceEditorial?.review?.contentprint;
  let semantic=0;
  if(x?.length&&x.length===y?.length){
    let xy=0,xx=0,yy=0;
    for(let i=0;i<x.length;i++){xy+=x[i]*y[i];xx+=x[i]*x[i];yy+=y[i]*y[i];}
    semantic=xy/Math.sqrt(Math.max(1e-12,xx*yy));
  }
  // A shot may alternate between a landmark, its surroundings and a person.
  // Scene evidence, rather than a category label, determines album repetition.
  return !!(a.chapter&&a.chapter===b.chapter)||similarity(a,b)>.62||seconds<90&&semantic>.86;
}
function duplicateMoment(a,b){
  const seconds=Math.abs(a.time-b.time),same=a.genre===b.genre;
  if(seconds<.6)return true;
  const x=a.sourceEditorial?.review?.contentprint,y=b.sourceEditorial?.review?.contentprint;
  if(x?.length&&x.length===y?.length&&a.sourceSignature?.length&&b.sourceSignature?.length){
    let xy=0,xx=0,yy=0;
    for(let i=0;i<x.length;i++){xy+=x[i]*y[i];xx+=x[i]*x[i];yy+=y[i]*y[i];}
    const content=xy/Math.sqrt(Math.max(1e-12,xx*yy));
    const layout=visualDistance(a.sourceSignature,b.sourceSignature);
    if(seconds<1.25&&content>.80)return true;
    // Intro replays and alternate crops share the source view even across categories.
    // Two views of one location need matching geometry, not just the same topic.
    if(content>.96&&layout<.085||layout<.045&&(content>.90||similarity(a,b)>.90))return true;
    // Replayed shots may differ in a small hand/face motion and even their topic label.
    // Require both semantic agreement and near-identical source layout.
    if(content>.93&&layout<.065&&similarity(a,b)>.90)return true;
    // A person detector can give the same monument multiple genres.
    // Keep different interiors, lighting and viewpoints unless time, content,
    // layout and the dominant monument evidence all agree.
    const as=a.sourceEditorial?.review?.semantics,bs=b.sourceEditorial?.review?.semantics;
    const monument=s=>s&&s.monument>Math.max(s.livingPerson,s.humanScene,s.food,s.landscape)+.025;
    if(seconds<75&&monument(as)&&monument(bs)&&content>.84&&layout<.25&&similarity(a,b)>.50)return true;
    if(monument(as)&&monument(bs)&&content>.86&&layout<.20&&similarity(a,b)>.55)return true;
    if(seconds<3&&content>.72&&layout<.20)return true;
    if(seconds<12&&(a.genre==="portrait"||b.genre==="portrait")&&content>.85&&layout<.24)return true;
    if(seconds<15&&content>.85&&layout<.12)return true;
  }
  // One short shot can change topic labels without becoming a new photograph.
  if(a.chapter&&a.chapter===b.chapter&&seconds<8)return true;
  if(!same)return seconds<8&&a.signature&&b.signature&&visualDistance(a.signature,b.signature)<.061;
  const semantic=similarity(a,b);
  if(a.chapter===b.chapter&&seconds<16)return true;
  if(a.genre==="food"&&seconds<180&&semantic>.68&&!clearlyDifferentFood(a,b,semantic))return true;
  if(["landscape","city"].includes(a.genre)&&seconds<180&&semantic>.83)return true;
  // Semantic similarity alone confuses two views of the same lake. Require
  // matching spatial content as well before removing a distinct composition.
  if(!a.signature||!b.signature)return seconds<5&&semantic>.85;
  const spatial=visualDistance(a.signature,b.signature);
  return spatial<(seconds<75?.105:.065)&&(semantic>.62||seconds<10);
}
export function baselineGroups(groups,picks,overview){
  if(overview)return fullFilmPicks(groups,picks);
  const base=groups.filter(g=>{
    const p=picks[g[0]];
    return !(p.sameMoment||p.poseOption||p.genre==="other")&&(!Number.isFinite(p.sourceRating)||p.sourceRating>=(p.genre==="portrait"?4.15:4.4));
  });
  return base.slice(0,3);
}
export function personalizedGroups(groups,picks,features,model,film,overview,frame){
  const ranked=[];
  for(const group of groups){
    const candidates=group.flatMap(i=>{
      const key=cropId(picks[i]),f=features.get(key);
      if(!f)return [];
      const pick=picks[i],merit=editorialMerit(pick);
      if(pick.editorial?.finalSubjectBlocked||merit===null||merit<.47||!publishable(pick,f.focus))return [];
      const s=scoreCrop(model,f,film,key,pick,frame);
      return s.eligible?[{i,score:s.score+.85*(merit-.55)}]:[];
    }).sort((a,b)=>b.score-a.score);
    if(candidates.length){
      ranked.push({group:candidates.map(c=>c.i),score:candidates[0].score});
    }
  }
  const chosen=[];
  for(const {group} of ranked.sort((a,b)=>b.score-a.score)){
    const pick=picks[group[0]];
    if(chosen.some(g=>{
      const q=picks[g[0]],seconds=Math.abs(pick.time-q.time);
      if(pick.genre!==q.genre)return false;
      if(overview&&pick.chapter&&q.chapter===pick.chapter&&seconds<14||seconds<(overview?7:1.5))return true;
      return !!(pick.signature&&q.signature&&visualDistance(pick.signature,q.signature)<(seconds<75?.105:.066));
    }))continue;
    chosen.push(group);
  }
  return chosen;
}
