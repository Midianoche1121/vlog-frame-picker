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
// The draft database has its own retention policy; the scan index is disposable.
const connections=new Map();
async function transaction(name,storeName,mode,request){
  for(let attempt=0;attempt<2;attempt++){
    let open=connections.get(name);
    if(!open){
      open=new Promise((resolve,reject)=>{
        const req=indexedDB.open(name,1);
        req.onupgradeneeded=()=>req.result.createObjectStore(storeName,{keyPath:"key"});
        req.onsuccess=()=>{
          const db=req.result;
          const forget=()=>{if(connections.get(name)===open)connections.delete(name);};
          db.onversionchange=()=>{forget();db.close();};db.onclose=forget;
          resolve(db);
        };
        req.onerror=()=>reject(req.error);
      });
      connections.set(name,open);
    }
    let db;
    try{
      db=await open;
      return await new Promise((resolve,reject)=>{
        const tx=db.transaction(storeName,mode);
        const result=request(tx.objectStore(storeName));
        tx.oncomplete=()=>resolve(result?.result);
        tx.onabort=tx.onerror=()=>reject(tx.error||Error("无法保存本机记录"));
      });
    }catch(error){
      if(!db||error?.name==="InvalidStateError"){
        if(connections.get(name)===open)connections.delete(name);
        if(!attempt&&db)continue;
      }
      throw error;
    }
  }
}
const index=(mode,request)=>transaction("frames-photo-index-3","films",mode,request);
export async function recallIndex(key){
  try{
    const row=await index("readonly",s=>s.get(key));
    return row?.version===indexVersion?row:null;
  }catch{return null;}
}
export async function rememberIndex(key,parts,sampled,finalAssessment=null,checkpoint=null){
  try{
    const rows=parts.map(({chapter,name,start,end,coverTime,poster,quality,overview})=>({chapter,name,start,end,coverTime,poster,quality,overview}));
    await index("readwrite",store=>{
      store.put({key,version:indexVersion,parts:rows,sampled,finalAssessment,checkpoint,at:Date.now()});
      // A checkpoint can include many JPEGs. Avoid cloning the previous
      // three full scans into JS on every save just to find their dates.
      const count=store.count();
      count.onsuccess=()=>{
        if(count.result<=3)return;
        const times=[],cursor=store.openCursor();
        cursor.onsuccess=()=>{
          const item=cursor.result;
          if(item){if(item.key!==key)times.push([item.key,item.value.at]);item.continue();}
          else times.sort((a,b)=>b[1]-a[1]).slice(2).forEach(([old])=>store.delete(old));
        };
      };
    });
    return true;
  }catch{return false;}
}
const drafts=(mode,request)=>transaction("frames-drafts-1","drafts",mode,request);
export const loadDraft=key=>drafts("readonly",s=>s.get(key));
export const storeDraft=draft=>drafts("readwrite",s=>s.put(draft));
