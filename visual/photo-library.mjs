export function readTime(value) {
  const text=String(value).trim();
  if(/^\d+(?:\.\d+)?$/.test(text))return Number(text);
  const match=/^(\d+):([0-5]?\d(?:\.\d+)?)$/.exec(text);
  return match?Number(match[1])*60+Number(match[2]):NaN;
}
export function shotOrder(a,b){return a.start-b.start||a.end-b.end||String(a.chapter).localeCompare(String(b.chapter));}
export function photoKey(ratio,pick){
  const {x,y,w,h}=pick.crop;
  return [ratio,Math.round(pick.time*1000),x,y,w,h].join("/");
}
export function groupedMoments(options){
  const groups=new Map();
  options.forEach((p,index)=>{
    const key=Math.round(p.time*1000);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(index);
  });
  return [...groups.values()];
}
export async function sourceKey(file){
  if(!globalThis.crypto?.subtle)return [file.name,file.size,file.lastModified].join("|");
  const chunk=32768,middle=Math.floor(file.size/2);
  const data=await new Blob([file.slice(0,chunk),file.slice(middle,middle+chunk),file.slice(-chunk)]).arrayBuffer();
  const bytes=new Uint8Array(await crypto.subtle.digest("SHA-256",data));
  return file.size+"-"+Array.from(bytes.subarray(0,14),n=>n.toString(16).padStart(2,"0")).join("");
}
export function manualRanges(key,duration){
  try{
    const values=JSON.parse(localStorage.getItem("frames/manual/"+key)||"[]");
    return values.filter(p=>typeof p.name==="string" && p.chapter?.startsWith("user-") && Number.isFinite(p.start) &&
      Number.isFinite(p.end) && p.start>=0 && p.end<=duration && p.start<p.end).map(p=>({...p,manual:true,results:{}})).sort(shotOrder);
  }catch{return [];}
}
export function saveRanges(key,parts){
  try{localStorage.setItem("frames/manual/"+key,JSON.stringify(parts.filter(p=>p.manual).map(({name,chapter,start,end})=>({name,chapter,start,end}))));return true;}
  catch{return false;}
}
const indexVersion="travel-vision-v86";
let opening;
function library(){
  opening??=new Promise((resolve,reject)=>{
    const req=indexedDB.open("frames-photo-index-3",1);
    req.onupgradeneeded=()=>req.result.createObjectStore("films",{keyPath:"key"});
    req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
  }).catch(error=>{opening=null;throw error;});
  return opening;
}
export async function recallIndex(key){
  try{
    const db=await library();
    return await new Promise((resolve,reject)=>{
      const r=db.transaction("films").objectStore("films").get(key);
      r.onsuccess=()=>resolve(r.result?.version===indexVersion?r.result:null);r.onerror=()=>reject(r.error);
    });
  }catch{return null;}
}
export async function rememberIndex(key,parts,sampled,finalAssessment=null){
  try{
    const db=await library();
    await new Promise((resolve,reject)=>{
      const tx=db.transaction("films","readwrite"),store=tx.objectStore("films");
      const rows=parts.map(({chapter,name,start,end,coverTime,poster,quality,overview})=>({chapter,name,start,end,coverTime,poster,quality,overview}));
      store.put({key,version:indexVersion,parts:rows,sampled,finalAssessment,at:Date.now()});
      const times=[];const cursor=store.openCursor();
      cursor.onsuccess=()=>{const item=cursor.result;if(item){times.push([item.key,item.value.at]);item.continue();}
        else times.sort((a,b)=>b[1]-a[1]).slice(3).forEach(([old])=>store.delete(old));};
      tx.oncomplete=resolve;tx.onerror=tx.onabort=()=>reject(tx.error);
    });
  }catch{/* Private browsing and full local storage still allow an in-memory session. */}
}
