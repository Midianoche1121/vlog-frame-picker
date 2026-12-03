import {openVideo,releaseVideo,seekVideo} from "./video-io.mjs";

const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));

// The rail borrows the indexed cover. Browsing it never seeks the main player.
export function attachChapterPreview(list,preview){
  const image=preview.querySelector("img"),name=preview.querySelector("strong"),time=preview.querySelector("time");
  let timer,anchor,active,pointerType;
  function hide(){
    clearTimeout(timer);anchor=null;active=null;preview.hidden=true;
  }
  function position(row){
    const rect=row.getBoundingClientRect(),w=preview.offsetWidth,h=preview.offsetHeight,margin=10;
    const space=Math.max(0,innerWidth-rect.right-margin*2);
    const x=space>=w?rect.right+margin:clamp(rect.left,margin,Math.max(margin,innerWidth-w-margin));
    const y=space>=w?rect.top+(rect.height-h)/2:
      rect.bottom+h+margin*2<=innerHeight?rect.bottom+margin:rect.top-h-margin;
    preview.style.left=x+"px";
    preview.style.top=clamp(y,margin,Math.max(margin,innerHeight-h-margin))+"px";
  }
  function display(row){
    const src=row?.querySelector("img")?.getAttribute("src");
    if(!src||!row.isConnected||!row.getClientRects().length){hide();return;}
    active=row;preview.hidden=false;
    if(image.getAttribute("src")!==src)image.src=src;
    name.textContent=row.querySelector("strong").textContent;
    time.textContent=row.querySelector("small").textContent;
    position(row);
  }
  function schedule(row){
    if(!row||anchor===row)return;
    clearTimeout(timer);anchor=row;
    if(active)display(row);
    else timer=setTimeout(()=>display(row),200);
  }
  list.addEventListener("pointerover",e=>{
    if(e.pointerType!=="touch"&&matchMedia("(any-hover:hover)").matches)schedule(e.target.closest("button[data-chapter]"));
  });
  list.addEventListener("pointerleave",e=>{if(e.pointerType!=="touch")hide();});
  list.addEventListener("focusin",e=>{if(e.target.matches("button:focus-visible"))schedule(e.target);});
  list.addEventListener("focusout",e=>{if(!list.contains(e.relatedTarget))hide();});
  list.addEventListener("pointerdown",e=>{pointerType=e.pointerType;});
  list.addEventListener("click",e=>{
    const row=e.target.closest("button[data-chapter]");
    if(row&&e.detail&&pointerType==="touch"&&e.target.matches("img[src]")){
      e.stopPropagation();clearTimeout(timer);
      if(active===row)hide();else{anchor=row;display(row);}
    }else hide();
  },true);
  document.addEventListener("pointerdown",e=>{if(anchor&&!list.contains(e.target))hide();},true);
  document.addEventListener("keydown",e=>{if(e.key==="Escape"&&anchor)hide();});
  document.addEventListener("scroll",hide,true);
  window.addEventListener("resize",hide);window.addEventListener("blur",hide);
  return hide;
}

export function createRangeStrip({player,readTime,formatTime,onSeek}){
  const root=document.getElementById("range-strip"),track=root.querySelector(".strip-track");
  const canvas=root.querySelector("canvas"),ctx=canvas.getContext("2d");
  const handles=[...track.querySelectorAll("[data-edge]")],captions=root.querySelectorAll(".strip-times span");
  const fields={start:document.getElementById("start"),end:document.getElementById("end")};
  const panel=document.getElementById("range-panel");
  let asset,windowStart=0,windowEnd=0,start=0,end=0,drag=null,timer,load,seekRequest=0;
  function cancelFrames(){
    clearTimeout(timer);
    if(load){load.abort();load=null;}
  }
  function hide(){
    cancelFrames();cancelAnimationFrame(seekRequest);seekRequest=0;
    if(drag&&track.hasPointerCapture(drag.id))track.releasePointerCapture(drag.id);
    drag=null;asset=null;root.hidden=true;delete root.dataset.active;
  }
  // Decode a handful of original thumbnails only when the visible time window changes.
  async function paintFrames(source,first,last,signal){
    let video;
    const dispose=()=>{if(video){releaseVideo(video);video=null;}};
    try{
      video=await openVideo(source.url);
      signal.throwIfAborted();
      signal.addEventListener("abort",dispose,{once:true});
      const count=7,cell=canvas.width/count,scale=Math.max(cell/video.videoWidth,canvas.height/video.videoHeight);
      const sw=cell/scale,sh=canvas.height/scale;
      for(let index=0;index<count;index++){
        await seekVideo(video,first+(last-first)*(index+.5)/count);
        signal.throwIfAborted();
        ctx.drawImage(video,(video.videoWidth-sw)/2,(video.videoHeight-sh)/2,sw,sh,index*cell,0,cell,canvas.height);
      }
    }catch{/* Handles and precise time entry also work without strip thumbnails. */}
    finally{signal.removeEventListener("abort",dispose);dispose();}
  }
  function frameRange(){
    const padding=clamp((end-start)*.5,3,12);
    const first=Math.max(0,start-padding),last=Math.min(asset.duration,end+padding);
    if(first===windowStart&&last===windowEnd&&load)return;
    windowStart=first;windowEnd=last;
    cancelFrames();ctx.clearRect(0,0,canvas.width,canvas.height);
    const marker=new AbortController(),source=asset;
    load=marker;timer=setTimeout(()=>paintFrames(source,first,last,marker.signal),140);
    captions[0].textContent=formatTime(first).split(".")[0];captions[1].textContent=formatTime(last).split(".")[0];
  }
  function paint(){
    const width=windowEnd-windowStart;
    if(width<=0)return;
    const gap=Math.min(.001,asset.duration);
    root.style.setProperty("--in",(start-windowStart)/width*100+"%");
    root.style.setProperty("--out",(end-windowStart)/width*100+"%");
    for(const handle of handles){
      const isStart=handle.dataset.edge==="start",value=isStart?start:end,label=formatTime(value);
      const position=(value-windowStart)/width;
      handle.dataset.align=position<.18?"start":position>.82?"end":"center";
      handle.setAttribute("aria-valuemin",String(isStart?windowStart:Math.min(end,start+gap)));
      handle.setAttribute("aria-valuemax",String(isStart?Math.max(start,end-gap):windowEnd));
      handle.setAttribute("aria-valuenow",String(value));
      handle.setAttribute("aria-valuetext",label);
      handle.querySelector("span").textContent=label;
    }
  }
  function sync(source,reframe=true){
    if(panel.hidden||!source?.duration){hide();return;}
    const nextStart=readTime(fields.start.value),nextEnd=readTime(fields.end.value);
    if(!Number.isFinite(nextStart)||!Number.isFinite(nextEnd)||nextStart<0||nextStart>=nextEnd||nextEnd>source.duration+.00051){
      hide();return;
    }
    if(source!==asset){hide();windowStart=windowEnd=0;asset=source;}
    start=nextStart;end=Math.min(nextEnd,source.duration);root.hidden=false;
    if(reframe||start<windowStart||end>windowEnd)frameRange();
    paint();
  }
  function move(edge,time){
    if(!asset)return;
    const gap=Math.min(.001,asset.duration);
    if(edge==="start")start=clamp(time,windowStart,Math.max(windowStart,end-gap));
    else end=clamp(time,Math.min(windowEnd,start+gap),windowEnd);
    const value=edge==="start"?start:end;
    onSeek(value);
    fields[edge].value=formatTime(value);
    document.getElementById("range-error").textContent="";
    paint();cancelAnimationFrame(seekRequest);
    seekRequest=requestAnimationFrame(()=>{
      if(asset&&player.readyState>=1){
        player.pause();player.currentTime=clamp(value,0,Math.max(0,asset.duration-.001));
      }
    });
  }
  const atX=x=>{
    const rect=track.getBoundingClientRect();
    return windowStart+clamp((x-rect.left)/Math.max(1,rect.width),0,1)*(windowEnd-windowStart);
  };
  track.addEventListener("pointerdown",e=>{
    if(!asset||!e.isPrimary||e.button!==0||drag)return;
    const handle=e.target.closest("[data-edge]"),time=atX(e.clientX);
    const edge=handle?.dataset.edge??(Math.abs(time-start)<=Math.abs(time-end)?"start":"end");
    drag={id:e.pointerId,edge,offset:handle?(edge==="start"?start:end)-time:0};
    e.preventDefault();handles[edge==="start"?0:1].focus({preventScroll:true});
    track.setPointerCapture(e.pointerId);root.dataset.active=edge;move(edge,time+drag.offset);
  });
  track.addEventListener("pointermove",e=>{
    if(drag?.id===e.pointerId)move(drag.edge,atX(e.clientX)+drag.offset);
  });
  function finish(e){
    if(!drag||drag.id!==e.pointerId)return;
    if(e.type==="pointerup")move(drag.edge,atX(e.clientX)+drag.offset);
    drag=null;delete root.dataset.active;
    if(track.hasPointerCapture(e.pointerId))track.releasePointerCapture(e.pointerId);
    if(asset&&(start===windowStart||end===windowEnd))sync(asset);
  }
  for(const event of ["pointerup","pointercancel","lostpointercapture"])track.addEventListener(event,finish);
  for(const handle of handles)handle.addEventListener("keydown",e=>{
    if(!asset)return;
    const edge=handle.dataset.edge,step=e.shiftKey?1:.1,value=edge==="start"?start:end;
    let next;
    if(e.key==="ArrowLeft"||e.key==="ArrowDown")next=value-step;
    else if(e.key==="ArrowRight"||e.key==="ArrowUp")next=value+step;
    else if(e.key==="Home")next=windowStart;
    else if(e.key==="End")next=windowEnd;
    else return;
    e.preventDefault();move(edge,next);
    if(start===windowStart||end===windowEnd)sync(asset);
  });
  return {sync,hide};
}

