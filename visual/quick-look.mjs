import {openWorkerReader} from "./segment-index-reader.mjs";

// Show original frames immediately. They never enter the ranked album or
// training set. A failed optional read cannot delay or abort a real scan.
export function quickLook(asset,root,poster,openAt){
  const grid=root.querySelector("div");
  const {signal}=asset.controller;
  const job=new AbortController();
  const seen=new Set();
  const stamp=t=>Math.floor(t/60)+":"+String(Math.floor(t%60)).padStart(2,"0");
  const add=(src,time)=>{
    const key=Math.round(time*10);
    if(job.signal.aborted||seen.has(key))return;
    seen.add(key);
    const button=document.createElement("button"),label=document.createElement("span"),image=new Image();
    button.type="button";
    image.alt="";image.src=src;
    button.setAttribute("aria-label","查看原片 "+stamp(time));
    button.onclick=()=>openAt(time,true);
    label.textContent=stamp(time);
    button.append(image,label);grid.append(button);
  };
  const close=()=>{
    if(job.signal.aborted)return;
    job.abort();
    signal.removeEventListener("abort",close);
    root.hidden=true;grid.replaceChildren();
  };
  signal.addEventListener("abort",close,{once:true});
  grid.replaceChildren();add(poster,asset.posterTime||0);
  root.hidden=false;
  (async()=>{
    if(asset.duration<.5||document.hidden)return;
    const reader=await openWorkerReader(asset,job.signal);
    if(!reader)return;
    try{
      const times=[.24,.51,.78].map(f=>asset.duration*f);
      await reader.read(times,(image,time)=>{
        const c=document.createElement("canvas");
        c.width=image.width;c.height=image.height;
        c.getContext("2d",{alpha:false}).drawImage(image,0,0);
        add(c.toDataURL("image/jpeg",.88),time);
        return {};
      });
    }finally{reader.close();}
  })().catch(()=>{ /* The source poster still opens the video. */ });
  return close;
}
