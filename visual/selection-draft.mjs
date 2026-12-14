import {destinations,photoRatios} from "./photo-destinations.mjs";
import {storeDraft,loadDraft,photoKey} from "./photo-library.mjs?edition=102";

const ratioByKey=key=>photoRatios.find(r=>r.key===key);
const pending=new Map();
export function draftContents(a,platform,items,manual,edits){
  const photos=items.map(({pick:p,platform,ratio})=>({
    platform,ratio:ratio.key,pick:{time:p.time,seek:p.seek,exact:!!p.exact,crop:{...p.crop},
      genre:p.genre,chapter:p.chapter,partName:p.partName,framing:p.framing,faceBox:p.faceBox}
  }));
  return {key:a.key,version:1,width:a.width,height:a.height,duration:a.duration,platform,
    formats:{...a.formats},upright:{...a.upright},manual,photos,edits:[...edits]};
}
export function unpackDraft(d,width,height,duration){
  if(!d||d.version!==1||d.width!==width||d.height!==height||Math.abs(d.duration-duration)>.001||!Array.isArray(d.photos))return null;
  const formats={},upright={};
  for(const p of destinations){
    const key=d.formats?.[p.id];
    if(p.formats.includes(key))formats[p.id]=key;
    if(d.upright?.[p.id])upright[p.id]=true;
  }
  const seen=new Set(),photos=[];
  for(const row of d.photos){
    const p=row.pick,c=p?.crop,ratio=ratioByKey(row.ratio);
    if(!ratio||!c||![p.time,p.seek,c.x,c.y,c.w,c.h].every(Number.isFinite)||
      p.time<0||p.time>duration+.001||p.seek<0||p.seek>duration+.001||c.w<=0||c.h<=0||
      c.x<0||c.y<0||c.x+c.w>width||c.y+c.h>height)continue;
    const id=photoKey(ratio.key,p);
    if(!seen.has(id))photos.push({...row,ratio});
    seen.add(id);
  }
  return {platform:destinations.find(p=>p.id===d.platform),formats,upright,photos,
    manual:!!d.manual,edits:new Map(d.edits||[]),missing:d.photos.length-photos.length,at:d.at};
}
export async function readSelection(key,w,h,duration){
  await pending.get(key);
  return unpackDraft(await loadDraft(key),w,h,duration);
}
// Serialize writes for a film, including a fast switch back to the same file.
export function saveSelection(a,platform,items,manual,edits,notice){
  if(!a?.key||!a.width||a.session||a.controller.signal.aborted||!a.draftReady)return;
  // Merely opening a film (even if loading then fails) is not a selection.
  // Always allow a previous draft to be cleared deliberately.
  if(!a.hasDraft&&!a.lastDraft&&!items.length&&!edits.size&&!Object.keys(a.formats).length&&
    !Object.values(a.upright).some(Boolean)&&platform===destinations[0].id)return;
  const data=draftContents(a,platform,items,manual,edits);
  const signature=JSON.stringify(data);
  if(signature===a.lastDraft)return;
  a.lastDraft=signature;
  const current=()=>!a.controller.signal.aborted&&a.lastDraft===signature;
  const job=(pending.get(a.key)||Promise.resolve()).then(()=>storeDraft({...data,at:Date.now()})).then(()=>{
    a.hasDraft=true;
    if(current())notice("",false);
  },()=>{
    if(current()){a.lastDraft=null;notice("本机空间或存储权限不足，本次更改只在当前页面有效。",true);}
  });
  pending.set(a.key,job);
  job.finally(()=>{if(pending.get(a.key)===job)pending.delete(a.key);});
}
