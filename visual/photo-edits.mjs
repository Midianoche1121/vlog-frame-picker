import {shownSubject} from "./display-subject.mjs?edition=102";
import {photoKey} from "./photo-library.mjs?edition=102";

const allowed=new Set(["portrait","landscape","food","city","documentary","detail","other"]);
const prefix=key=>"frames/genre/"+encodeURIComponent(key)+"/";

export function readGenreEdits(asset){
  if(asset.session){
    const films=asset.session.genres??=new Map();
    if(!films.has(asset.key))films.set(asset.key,new Map());
    return films.get(asset.key);
  }
  const result=new Map(),start=prefix(asset.key);
  try{
    for(let i=0;i<localStorage.length;i++){
      const k=localStorage.key(i);
      if(!k?.startsWith(start))continue;
      try{
        const record=JSON.parse(localStorage.getItem(k));
        if(allowed.has(record.genre)&&record.pick?.crop&&Number.isFinite(record.pick.time))result.set(k.slice(start.length),record);
      }catch{}
    }
  }catch{}
  return result;
}
export function writeGenreEdit(asset,key,record){
  if(record)asset.genreEdits.set(key,record);else asset.genreEdits.delete(key);
  if(asset.session)return true;
  try{
    const k=prefix(asset.key)+key;
    if(record)localStorage.setItem(k,JSON.stringify(record));else localStorage.removeItem(k);
    return true;
  }catch{return false;}
}
export function genreRecord(item,genre){
  const original=item.pick.detectedGenre??item.pick.genre;
  const automatic=shownSubject({...item.pick,genre:original,detectedGenre:undefined});
  if(!allowed.has(genre)||genre===automatic&&genre===original)return null;
  const {sourcePoster,overviewReason,detectedGenre,alternatives,...pick}=item.pick;
  return {genre,ratioKey:item.ratio.key,pick:{...pick,genre:original}};
}
export function correctedPhoto(asset,ratio,pick){
  const record=asset.genreEdits?.get(photoKey(ratio.key,pick));
  if(!record)return pick;
  return {...pick,detectedGenre:record.pick.genre,genre:record.genre,overviewReason:"你已更正这张照片的题材。"};
}
export function includeGenreEdits(asset,ratio,mode,picks,part){
  if(!asset.genreEdits?.size)return picks;
  const seen=new Set(picks.map(p=>photoKey(p.framingRatioKey??ratio.key,p))),out=picks.slice();
  for(const [key,row] of asset.genreEdits){
    const p=row.pick;
    if(row.ratioKey!==ratio.key||seen.has(key)||mode!=="auto"&&mode!==row.genre)continue;
    if(part&&(p.time<part.start||p.time>part.end||part.chapter&&p.chapter&&part.chapter!==p.chapter))continue;
    out.push(correctedPhoto(asset,ratio,{...p,framingRatioKey:ratio.key}));
  }
  return out;
}

// Both lists come from the same immutable candidate array and framing.
export function rankDifference(before,after,items,keyOf,range){
  const first=before.map(index=>keyOf(items[index])),next=after.map(index=>keyOf(items[index]));
  const oldRanks=new Map(first.map((key,index)=>[key,index+1])),newRanks=new Map(next.map((key,index)=>[key,index+1]));
  const front=8,oldFront=first.slice(0,front),newFront=next.slice(0,front);
  if(oldFront.length===newFront.length&&oldFront.every((key,i)=>key===newFront[i]))return {range,rows:[]};
  const indices=new Map([...before,...after].map(i=>[keyOf(items[i]),i]));
  const rows=[...new Set([...newFront,...oldFront])].map(key=>({
    item:items[indices.get(key)],from:oldRanks.get(key),to:newRanks.get(key)
  })).filter(row=>row.from!==row.to);
  const weight=row=>Math.abs((row.from??Math.max(front+1,row.to+1))-(row.to??Math.max(front+1,row.from+1)));
  rows.sort((a,b)=>weight(b)-weight(a)||Math.min(a.to??Infinity,a.from??Infinity)-Math.min(b.to??Infinity,b.from??Infinity));
  return {range,rows:rows.slice(0,3)};
}
