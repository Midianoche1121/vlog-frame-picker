import {overviewAlbum} from "./photo-overview.mjs?edition=102";
import {editorialMerit} from "./photo-quality.mjs?edition=102";
import {visualDistance} from "./photo-rank.mjs?edition=101";

// Time and framing only. Both editions of the Camino film are decoded locally.
// Coordinates here refer to its 1280 × 720 edition. There are no answer keys.
const rects = {
  breakfast:[2235,410,104,462,"food"], cup:[2250,316,104,462,"food"],
  knife:[2240.667,428,104,462,"food"], table:[2241.6,472,0,540,"food"],
  bridge:[2273.5,531,0,540,"portrait"], bridgeClose:[2273.5,605,100,435,"portrait"],
  turn:[2275.8,537,0,540,"portrait"], up:[2276.967,538,0,540,"portrait"],
  back:[2272.5,533,0,540,"portrait"], road:[2259.533,334,0,540,"landscape"],
  forest:[1615,370,0,540,"landscape"], forestSide:[1605,247,0,540,"landscape"],
  path:[2257.5,740,0,540,"landscape"], shadow:[2266.433,370,0,540,"landscape"],
  window:[667.5,740,0,540,"city"], glass:[670.733,740,0,540,"city"],
  church:[737.5,114,0,540,"city"], gaze:[741.8,188,0,540,"portrait"],
  mirror:[687.5,129,0,540,"portrait"], mirrorTurn:[688.6,41,0,540,"portrait"],
  receipt:[382.5,247,0,540,"city"], coffee:[344.567,385,104,462,"food"],
  plate:[1975,301,104,462,"food"], meal:[1947.5,460,104,462,"food"],
  terrace:[2176.067,269,0,540,"portrait"], profile:[2180.7,240,0,540,"portrait"],
  sandwich:[2181.733,388,0,540,"food"], bun:[2184.933,217,0,540,"food"],
  encounter:[1217.5,718,0,540,"portrait"], gesture:[1220,493,0,540,"portrait"],
  passer:[2670,699,0,540,"portrait"], facade:[2684.7,303,0,540,"city"],
  facadeLater:[2688,370,0,540,"city"], spoon:[2725,637,0,540,"portrait"],
  bowl:[2723.3,456,104,462,"food"], dish:[2729.5,624,104,462,"food"],
  detail:[2830,600,0,540,"city"], detailLater:[2832.3,617,0,540,"city"],
  close:[2930,397,0,540,"portrait"], closeLater:[2945,540,0,540,"portrait"],
  wing:[2970,470,0,540,"landscape"], wingLater:[2971.1,370,0,540,"landscape"],
  square:[2072.5,386,0,540,"city"], aisle:[982.5,428,0,540,"city"]
};
const comparisons = [
  ["breakfast","cup"],["bridge","bridgeClose"],["forest","forestSide"],["mirror","mirrorTurn"],
  ["window","glass"],["encounter","gesture"],["plate","meal"],["back","turn"],
  ["wing","wingLater"],["sandwich","bun"],["gaze","church"],["terrace","profile"],
  ["bowl","spoon"],["facade","facadeLater"],["path","road"],["knife","table"],
  ["turn","up"],["detail","detailLater"],["close","closeLater"],["shadow","road"],
  ["receipt","coffee"],["passer","bridge"],["square","aisle"],["forest","gaze"],
  ["cup","plate"],["mirror","terrace"],["wing","path"],["encounter","back"],
  ["sandwich","dish"],["facade","forest"]
];

export const filmId = asset => asset.sample?.id || asset.key;
export function cropId(pick){
  const {x,y,w,h}=pick.crop;
  return [Math.round(pick.time*1000),x,y,w,h].join("/");
}
export function shuffle(items){
  const copy=[...items];
  for(let i=copy.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1));
    [copy[i],copy[j]]=[copy[j],copy[i]];
  }
  return copy;
}
export function caminoPairs(asset){
  const scale=asset.width/1280;
  function photo(name){
    const [time,x,y,w,genre]=rects[name],unit=Math.round(w*scale/3);
    return {time,seek:time,exact:false,genre,crop:{x:Math.min(asset.width-3*unit,Math.round(x*scale)),y:Math.min(asset.height-4*unit,Math.round(y*scale)),w:3*unit,h:4*unit}};
  }
  return comparisons.map(([a,b])=>({id:a+"~"+b,a:photo(a),b:photo(b)}));
}

// The saved Camino coordinates above reconstruct earlier votes only. New decks
// use the same measured source crops and selected format for every film.
export function filmPairs(asset,ratio={key:"portrait"},mode="auto"){
  const lists=new Map(),used=new Set();
  const candidates=overviewAlbum(asset,ratio,mode,{includeNearby:true});
  for(const p of candidates){
    const merit=editorialMerit(p);
    if(merit===null||merit<.51||!Number.isFinite(p.focus))continue;
    if(p.genre==="portrait"?!p.portraitProof?.accepted:p.maskChecked===false)continue;
    const list=lists.get(p.genre)||[];
    const key=cropId(p);
    if(used.has(key))continue;
    used.add(key);list.push({...p,merit,ratioKey:ratio.key});lists.set(p.genre,list);
  }
  const byGenre=[];
  for(const list of lists.values()){
    list.sort((a,b)=>b.merit-a.merit||a.time-b.time);
    const pairs=[],taken=new Set();
    for(const first of list){
      if(taken.has(first))continue;
      let best=null,bestScore=-Infinity;
      for(const second of list){
        if(first===second||taken.has(second))continue;
        const distance=visualDistance(first.signature,second.signature);
        const seconds=Math.abs(first.time-second.time),sameShot=first.chapter===second.chapter||seconds<4;
        if(seconds<.45||distance<(seconds<2 ? .22 : sameShot ? .15 : .083))continue;
        // A second real moment in the same shot can show a different pose.
        // Across shots, pair comparable subjects without repeating the same view.
        const score=second.merit+.035*Number(sameShot)+.04*Math.min(1,distance);
        if(score>bestScore){bestScore=score;best=second;}
      }
      if(!best)continue;
      taken.add(first);taken.add(best);
      pairs.push({id:ratio.key+"/"+[cropId(first),cropId(best)].sort().join("~"),a:first,b:best});
    }
    if(pairs.length)byGenre.push(pairs);
  }
  byGenre.sort((a,b)=>b[0].a.merit-a[0].a.merit);
  const pairs=[];
  for(let i=0;byGenre.some(list=>i<list.length);i++)for(const list of byGenre)if(list[i])pairs.push(list[i]);
  return pairs;
}

// A vote refers to a particular crop. It may never have entered the overview index.
export function filmChoices(asset,answers){
  const kept=new Map(),seen=new Set(),feedback=new Map();
  const rows=answers.filter(r=>r.film===filmId(asset));
  if(!rows.length)return {kept:[],seen,feedback};
  const casePairs=asset.sample?.id==="camino"?new Map(caminoPairs(asset).map(p=>[p.id,p])):null;
  const frames=new Map(),genresByCrop=new Map();
  for(const part of asset.parts){
    for(const frame of part.overview||[]){
      frames.set(Math.round(frame.time*1000),{frame,part});
      for(const framing of Object.values(frame.ratios||{})){
        genresByCrop.set(cropId({time:frame.time,crop:framing.crop}),framing.genre??frame.genre);
      }
    }
  }
  for(const row of rows.filter(r=>["a","b","neither"].includes(r.answer))){
    for(const side of ["a","b"]){
      const saved=row[side],original=casePairs?.get(row.pair)?.[side]||saved;
      if(!original?.crop||!Number.isFinite(original.time))continue;
      let pick=original;
      if(!casePairs?.has(row.pair)&&original.width&&original.height&&(original.width!==asset.width||original.height!==asset.height)){
        const sx=asset.width/original.width,sy=asset.height/original.height,c=original.crop;
        const w=Math.min(asset.width,Math.round(c.w*sx)),h=Math.min(asset.height,Math.round(c.h*sy));
        pick={...original,crop:{x:Math.min(asset.width-w,Math.round(c.x*sx)),y:Math.min(asset.height-h,Math.round(c.y*sy)),w,h}};
      }
      const key=cropId(pick);
      seen.add(key);
      if(side!==row.answer||kept.has(key))continue;
      const {time,crop}=pick;
      const indexed=frames.get(Math.round(time*1000));
      const part=indexed?.part||asset.parts.find(p=>p.chapter&&p.start<=time&&time<p.end);
      const frame=indexed?.frame;
      const consistent=frame&&Object.values(frame.ratios||{}).every(f=>(f.genre??frame.genre)===frame.genre);
      const genre=genresByCrop.get(key)??original.genre??(consistent?frame.genre:undefined)??"other";
      kept.set(key,{time,crop,genre,seek:original.seek??indexed?.frame.seek??time,
        exact:original.exact??indexed?.frame.exact??false,chapter:part?.chapter,partName:part?.name,
        aesthetic:saved?.rating,ratioKey:original.ratioKey||"portrait",platform:original.platform,keptBy:"pair"});
    }
  }
  for(const row of rows.filter(r=>r.kind==="photo"&&(r.answer==="more"||r.answer==="less"))){
    const p=row.photo;
    let crop=p.crop;
    if(p.width&&p.height&&(p.width!==asset.width||p.height!==asset.height)){
      const w=Math.min(asset.width,Math.round(crop.w*asset.width/p.width)),h=Math.min(asset.height,Math.round(crop.h*asset.height/p.height));
      crop={x:Math.min(asset.width-w,Math.round(crop.x*asset.width/p.width)),y:Math.min(asset.height-h,Math.round(crop.y*asset.height/p.height)),w,h};
    }
    const pick={time:p.time,seek:p.seek??p.time,exact:!!p.exact,crop,genre:p.genre||"other",aesthetic:p.rating,
      ratioKey:p.ratioKey,platform:p.platform,keptBy:"photo"};
    const key=cropId(pick);
    pick.genre=genresByCrop.get(key)??pick.genre;
    seen.add(key);feedback.set(key,row);
    if(row.answer==="more"&&!kept.has(key))kept.set(key,pick);
  }
  return {kept:[...kept.values()].sort((a,b)=>a.time-b.time||b.crop.w-a.crop.w),seen,feedback};
}

export function keptInScope(kept,ratio,mode,part){
  return kept.filter(p=>(p.ratioKey||"portrait")===ratio&&(mode==="auto"||p.genre===mode)&&(!part||p.time>=part.start&&p.time<part.end));
}
