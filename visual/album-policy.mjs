import {overviewAlbum} from "./photo-overview.mjs?edition=102";
import {groupedMoments} from "./photo-library.mjs?edition=102";
import {photoRatios,recommendedFormat} from "./photo-destinations.mjs";
import {visibleKeys,queueVersion} from "./progressive-final.mjs?edition=102";
import {finalModelVersion,shownSubject,filterSubjectGroups} from "./display-subject.mjs?edition=102";
import {baselineGroups,fullFilmPicks} from "./preference-rank.mjs?edition=102";
import {editorialMerit} from "./photo-quality.mjs?edition=102";

export function albumFormat(asset,destination){
  const explicit=asset.formats[destination.id];
  const at=key=>photoRatios.find(f=>f.key===key);
  const ratio=at(explicit||recommendedFormat(destination));
  const formats=explicit?undefined:destination.formats.map(at);
  const upright=!!formats&&!!asset.upright?.[destination.id];
  const scope=destination.id+"/"+(explicit||(upright?"upright":"auto"))+"/"+ratio.key;
  return {ratio,formats,scope,upright};
}

// Keep the final queue tied to the real crop pool. An optional display preference
// can choose an equally qualified alternative but never bypass a final rejection.
export function albumSnapshot(asset,format){
  const {ratio,formats,scope,upright}=format;
  const a=asset.finalAssessment;
  const final=a?.scope===scope&&a.version===queueVersion(finalModelVersion);
  const keys=final?visibleKeys(a):undefined;
  const settings={formats,upright,preferFinal:final?finalModelVersion:false,finalKeys:keys};
  function read(includeNearby){
    const picks=overviewAlbum(asset,ratio,"auto",{...settings,includeNearby});
    if(final){picks.finalPortfolio=finalModelVersion;picks.finalPortfolioKeys=keys;}
    return picks;
  }
  const options=read(false);
  let neighbors;
  return {options,ratio,scope,upright,
    label:formats?(upright?"竖图优先":"自动取景"):ratio.label,
    state:final?a.phase:"initial",version:queueVersion(finalModelVersion),
    nearby:()=>neighbors??=read(true)};
}

export function personalPool(snapshot){
  return (snapshot.album?snapshot.album.nearby():snapshot.options)
    .filter(p=>{const merit=editorialMerit(p);return merit!==null&&merit>=.47;});
}
export function defaultPicks(album){
  const options=album.options;
  return baselineGroups(groupedMoments(options),options,true).map(g=>options[g[0]]);
}
export function containsPerson(p){
  if(shownSubject(p)==="portrait"||p.genre==="portrait")return true;
  const c=p.cropBounds;
  if(!c?.w||!c.h)return false;
  const inside=b=>Math.max(0,Math.min(c.x+c.w,b.x+b.w)-Math.max(c.x,b.x))*
    Math.max(0,Math.min(c.y+c.h,b.y+b.h)-Math.max(c.y,b.y));
  const head=p.sourceHead;
  if(head&&inside(head)>=.85*head.w*head.h&&inside(head)>.002*c.w*c.h)return true;
  return (p.sceneObjects||[]).some(b=>b.label==="person"&&b.score>=.55&&
    inside(b)>=.6*b.w*b.h&&inside(b)>=.02*c.w*c.h);
}
export function matchingGroups(groups,picks,topic){
  if(topic!=="people"&&topic!=="portraits")return filterSubjectGroups(groups,picks,topic);
  const match=topic==="people"?containsPerson:p=>p.genre==="portrait";
  return groups.map(g=>g.filter(i=>match(picks[i]))).filter(g=>g.length);
}
export function intentGroups(groups,options,overview,topic){
  if(overview&&topic==="portraits")return fullFilmPicks(matchingGroups(groups,options,topic),options);
  return matchingGroups(baselineGroups(groups,options,overview),options,topic);
}
