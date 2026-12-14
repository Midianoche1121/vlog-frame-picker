import {openSheet} from "./photo-interactions.mjs?edition=101";
import {cropSize,choicesFor} from "./photo-rank.mjs?edition=101";
import {originalFrame} from "./photo-analysis.mjs?edition=101";
import {readTime,shotOrder} from "./photo-library.mjs?edition=102";

const $=id=>document.getElementById(id);
const motion=matchMedia("(prefers-reduced-motion: reduce)");
const clock=t=>Math.floor(t/60)+":"+String(Math.floor(t%60)).padStart(2,"0");
function button(text,action){
  const b=document.createElement("button");b.type="button";b.textContent=text;b.onclick=action;return b;
}

export function attachAtlas({getAsset,openTime,openPart,openAll,onClose}){
  const dialog=$("atlas-dialog"),columns=$("atlas-columns"),time=$("atlas-time");
  function refresh(){
    const a=getAsset();if(!a?.duration||!dialog.open)return;
    const parts=a.parts.filter(p=>p.chapter&&p.poster).sort(shotOrder);
    const span=a.duration>1500?600:a.duration>360?120:a.duration>90?30:Math.max(4,Math.ceil(a.duration/4));
    const bins=Array.from({length:Math.ceil(a.duration/span)},()=>[]);
    for(const part of parts){
      const t=part.coverTime??part.start;bins[Math.min(bins.length-1,Math.floor(t/span))]?.push(part);
    }
    const focus=document.activeElement?.dataset.location;
    const fragment=document.createDocumentFragment();
    bins.forEach((entries,i)=>{
      const section=document.createElement("section"),start=i*span,end=Math.min(a.duration,start+span);
      const label=clock(start)+" – "+clock(end);
      const heading=document.createElement("h3"),seek=button(label,()=>{dialog.close();openTime(start);});
      seek.title="从 "+clock(start)+" 回看原片";seek.dataset.location="t"+i;heading.append(seek);section.append(heading);
      if(!entries.length){
        const entire=button("从这里看原片",()=>{dialog.close();openTime(start);});
        entire.className="atlas-gap";entire.dataset.location="gap"+i;section.append(entire);
      }else{
        const count=Math.min(4,entries.length);
        for(let j=0;j<count;j++){
          const part=entries[count===1?0:Math.round(j*(entries.length-1)/(count-1))];
          const pick=button("",()=>{dialog.close();openPart(part);}),img=new Image(),caption=document.createElement("span");
          img.alt="";img.src=part.poster;img.loading="lazy";pick.dataset.location=part.chapter;
          caption.textContent=clock(part.coverTime??part.start)+" · "+part.name;
          pick.className="atlas-frame";pick.append(img,caption);section.append(pick);
        }
      }
      fragment.append(section);
    });
    columns.replaceChildren(fragment);
    if(focus)columns.querySelector('[data-location="'+CSS.escape(focus)+'"]')?.focus({preventScroll:true});
    $("atlas-meta").textContent=clock(a.duration)+" · "+parts.length+" 个片段有预览";
  }
  $("atlas-open").onclick=e=>{if(!getAsset()?.duration)return;openSheet(dialog,e.currentTarget);time.value="";time.setCustomValidity("");refresh();};
  $("atlas-all").onclick=()=>{dialog.close();openAll();};
  time.oninput=()=>time.setCustomValidity("");
  $("atlas-locate").onsubmit=e=>{
    e.preventDefault();const t=readTime(time.value),a=getAsset();
    if(!a||!Number.isFinite(t)||t<0||t>a.duration){time.setCustomValidity("请输入原片范围内的时间");time.reportValidity();return;}
    dialog.close();openTime(t);
  };
  dialog.addEventListener("close",()=>{
    if(dialog.open)return;
    columns.replaceChildren();
    onClose();
  });
  return refresh;
}

// The desktop drawer and the mobile sheet share one dialog and one preference session.
export function attachSheetHandle(dialog){
  const grip=document.createElement("button");grip.type="button";grip.className="sheet-grip";grip.setAttribute("aria-label","收起面板");
  dialog.prepend(grip);let point=null;
  grip.onclick=()=>dialog.close();
  grip.onpointerdown=e=>{point={id:e.pointerId,y:e.clientY};grip.setPointerCapture(e.pointerId);};
  grip.onpointermove=e=>{if(point?.id===e.pointerId&&!motion.matches)dialog.style.translate="0 "+Math.max(0,Math.min(90,e.clientY-point.y))+"px";};
  grip.onpointerup=e=>{if(point?.id===e.pointerId&&e.clientY-point.y>36)dialog.close();point=null;dialog.style.removeProperty("translate");};
  grip.onpointercancel=grip.onlostpointercapture=()=>{point=null;dialog.style.removeProperty("translate");};
}

let wipe=null;
export async function coverImport(){
  const node=$("import-wipe");wipe?.cancel();node.hidden=true;
  if(document.hidden||!document.hasFocus()||motion.matches||!node.animate)return;
  node.hidden=false;
  wipe=node.animate([{transform:"translateX(-100%)"},{transform:"translateX(0)"}],{duration:205,easing:"cubic-bezier(.6,.04,.35,1)",fill:"both"});
  const entering=wipe;
  // Never let an animation frame gate the import in a covered window.
  const finish=()=>{if(entering.playState==="running")entering.finish();};
  const timeout=setTimeout(finish,400);
  document.addEventListener("visibilitychange",finish);
  window.addEventListener("blur",finish);
  try{await entering.finished.catch(()=>{});}
  finally{
    clearTimeout(timeout);
    document.removeEventListener("visibilitychange",finish);
    window.removeEventListener("blur",finish);
  }
}
export function uncoverImport(){
  const node=$("import-wipe");if(node.hidden)return;
  wipe?.cancel();
  if(document.hidden||!document.hasFocus()||motion.matches||!node.animate){node.hidden=true;return;}
  const departure=node.animate([{transform:"translateX(0)"},{transform:"translateX(101%)"}],{duration:265,easing:"cubic-bezier(.5,.06,.21,1)",fill:"both"});
  wipe=departure;departure.finished.then(()=>{if(wipe===departure){node.hidden=true;wipe=null;departure.cancel();}},()=>{});
}

export function formatLabels(ratios,selected,suggested,name){
  return ratios.map(r=>{
    const label=document.createElement("label"),input=document.createElement("input"),tile=document.createElement("span");
    input.type="radio";input.name=name;input.value=r.key;input.checked=r.key===selected;
    label.dataset.format=r.key;tile.className="format-tile";tile.setAttribute("aria-hidden","true");
    if(r.key==="auto"){tile.textContent="◩";label.title="根据每张照片的主体与构图选择画幅";}
    const caption=document.createElement("span");caption.textContent=r.label;label.append(input,tile,caption);
    if(r.key===suggested){label.title=r.label+" · 平台建议";}return label;
  });
}
function cropFor(asset,item,ratio){
  const p=item.pick;
  if(item.ratio?.key===ratio.key)return {crop:p.crop,measured:true};
  const t=Math.round(p.time*1000);
  for(const part of asset.parts){
    if(p.time<part.start-.01||p.time>part.end+.01)continue;
    const frame=part.overview?.find(f=>Math.round(f.time*1000)===t);
    const fit=frame?.ratios[ratio.key];if(fit)return {crop:fit.crop,measured:true};
    for(const result of Object.values(part.results||{})){
      const candidate=[...(result.reviewed?.[ratio.key]||[]),...choicesFor(result.picks?.[ratio.key])].find(f=>Math.round(f.time*1000)===t);
      if(candidate)return {crop:candidate.crop,measured:true};
    }
  }
  // A framing study for a ratio without an indexed crop, anchored on this subject.
  const {w,h}=cropSize(asset,ratio),{x,y,w:oldW,h:oldH}=p.crop;
  return {crop:{x:Math.max(0,Math.min(asset.width-w,Math.round(x+(oldW-w)/2))),y:Math.max(0,Math.min(asset.height-h,Math.round(y+(oldH-h)/2))),w,h},measured:false};
}
export function createFormatPreviews(){
  let current=null;
  return {
    close(){current?.abort();current=null;},
    async fill(container,asset,item,ratios){
      current?.abort();const control=new AbortController();current=control;
      if(!asset||!item)return;
      let frame;
      try{
        frame=await originalFrame(asset,item.pick,control.signal);control.signal.throwIfAborted();
        for(const ratio of ratios){
          const label=container.querySelector('[data-format="'+ratio.key+'"]');if(!label)continue;
          const {crop,measured}=cropFor(asset,item,ratio),tile=label.querySelector(".format-tile");
          const canvas=document.createElement("canvas"),factor=Math.min(1,204/Math.max(crop.w,crop.h));
          canvas.width=Math.max(1,Math.round(crop.w*factor));canvas.height=Math.max(1,Math.round(crop.h*factor));
          const sx=frame.width/asset.width,sy=frame.height/asset.height,ctx=canvas.getContext("2d");
          ctx.drawImage(frame,crop.x*sx,crop.y*sy,crop.w*sx,crop.h*sy,0,0,canvas.width,canvas.height);
          tile.replaceChildren(canvas);label.title=ratio.label+" · "+(measured?"当前帧的候选取景":"按当前主体试取景");
          if(!measured){const note=document.createElement("small");note.textContent="试取景";tile.append(note);}
        }
      }catch{if(!control.signal.aborted){for(const tile of container.querySelectorAll(".format-tile"))tile.textContent="预览暂不可用";}}
      finally{if(frame)frame.width=frame.height=1;}
    }
  };
}
