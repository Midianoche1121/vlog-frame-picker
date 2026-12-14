import {openSheet} from "./photo-interactions.mjs?edition=101";
import {photoThumbnail} from "./photo-overview.mjs?edition=102";

const $=id=>document.getElementById(id);
function button(label,click){
  const node=document.createElement("button");node.type="button";node.textContent=label;node.onclick=click;return node;
}
export function createLighttable({getAsset,keyOf,stamp,cached,smallImages,fullImage,alternatives,ordered,remember,remove,move,onClose}){
  const tray=$("basket-dialog"),comparison=$("compare-dialog"),pair=$("compare-pair"),film=$("compare-film");
  let candidates=[],left=null,right=null,run=null,sideJobs=[],generation=0,thumbRun=null;
  let recent=[],pairMarks=[],oldTray="",oldStack="",dragged=null;
  const list=$("tray-photos"),undo=button("撤销移除",restore),status=document.createElement("output");
  const animate=()=>!matchMedia("(prefers-reduced-motion:reduce)").matches&&typeof Element.prototype.animate==="function";
  let removed=null,dragTarget=-1;
  undo.id="tray-undo";undo.hidden=true;
  status.id="tray-notice";status.setAttribute("role","status");status.setAttribute("aria-live","polite");
  $("basket-clear").after(status,undo);
  function clearUndo(){
    removed=null;undo.hidden=true;status.textContent="";
  }
  function restore(){
    if(!removed)return;
    const {item,index,marks}=removed,key=keyOf(item);
    clearUndo();
    if(ordered().some(p=>keyOf(p)===key))return;
    pairMarks=marks;remember(item);
    const restored=ordered()[index];
    if(restored&&keyOf(restored)!==key)move(key,index);
    const row=list.querySelector('[data-key="'+CSS.escape(key)+'"]');
    row?.querySelector('[data-action="remove"]')?.focus({preventScroll:true});
    status.textContent="已恢复第 "+(index+1)+" 张";
  }
  function discard(item,index,row){
    const key=keyOf(item);
    removed={item,index,marks:pairMarks.slice()};undo.hidden=false;
    status.textContent="已移除 "+stamp(item.pick.time);
    // The model changes synchronously. A short-lived inert copy fades out over the new order.
    if(animate()){
      const copy=row.cloneNode(true),rect=row.getBoundingClientRect(),box=tray.getBoundingClientRect();
      copy.className="tray-leaving";delete copy.dataset.key;copy.inert=true;copy.setAttribute("aria-hidden","true");
      Object.assign(copy.style,{left:rect.left-box.left+"px",top:rect.top-box.top+tray.scrollTop+"px",width:rect.width+"px"});
      tray.append(copy);
      copy.animate([{transform:"none",opacity:1},{transform:"scale(.93)",opacity:0}],{duration:145,easing:"ease-out"}).finished.then(()=>copy.remove(),()=>copy.remove());
    }
    remove(key);
    undo.focus({preventScroll:true});
  }
  // Move the contents, not the drag targets. The pointer stays over a stable slot.
  function previewOrder(to){
    if(dragTarget===to)return;
    dragTarget=to;
    const rows=Array.from(list.children),from=rows.findIndex(row=>row.dataset.key===dragged);
    if(from<0)return;
    const slots=rows.map(row=>[row.offsetLeft,row.offsetTop]);
    rows.forEach((row,i)=>{
      const target=i===from?to:from<i&&i<=to?i-1:to<=i&&i<from?i+1:i;
      row.style.setProperty("--slide-x",slots[target][0]-slots[i][0]+"px");
      row.style.setProperty("--slide-y",slots[target][1]-slots[i][1]+"px");
    });
  }
  function endDrag(){
    if(!dragged)return;
    dragged=null;dragTarget=-1;delete list.dataset.dragging;
    for(const row of list.children){
      row.style.removeProperty("--slide-x");row.style.removeProperty("--slide-y");delete row.dataset.lifted;
    }
  }
  function markComparison(){
    const n=pairMarks.length;
    $("tray-compare").disabled=n!==2;
    $("tray-compare").textContent=n===2?"比较 A 与 B":"比较 "+n+" / 2";
    for(const row of list.children){
      const toggle=row.querySelector(".tray-pick");if(!toggle)continue;
      const index=pairMarks.indexOf(row.dataset.key),tag=index<0?"":index?"B":"A";
      toggle.querySelector("i").textContent=tag||"比较";
      toggle.setAttribute("aria-pressed",String(index>=0));
      toggle.setAttribute("aria-label",(tag?"取消比较 "+tag:"加入比较")+" · "+row.querySelector("strong").textContent);
      toggle.disabled=(n===2&&index<0)||list.children.length<2;
    }
  }
  const jobs=new Map(),imageItems=new WeakMap(),seenKeys=new Set();
  const observer=new IntersectionObserver(entries=>{
    for(const e of entries){
      if(e.isIntersecting)jobs.set(e.target,imageItems.get(e.target));else jobs.delete(e.target);
    }
    if(jobs.size&&!thumbRun)drain();
  },{rootMargin:"75px"});
  async function drain(){
    const source=getAsset();if(!source)return;
    const controller=new AbortController();thumbRun=controller;
    try{
      while(jobs.size){
        const list=[...jobs].slice(0,5);
        for(const [img] of list){jobs.delete(img);observer.unobserve(img);}
        const live=list.filter(([img,item])=>item&&img.isConnected&&img.getClientRects().length);
        if(!live.length)continue;
        const batch=await smallImages(source,live.map(p=>p[1]),controller.signal);
        controller.signal.throwIfAborted();
        for(const [img,item] of live){const url=batch.get(keyOf(item));if(url&&img.isConnected)img.src=url;}
      }
    }catch{/* Other visible cells can continue even if one source frame is unavailable. */}
    finally{if(thumbRun===controller){thumbRun=null;if(jobs.size)drain();}}
  }
  function mini(item){
    const window=document.createElement("span"),img=new Image(),url=cached(item);
    window.className="mini-window";window.style.setProperty("--mini-ratio",String(item.pick.crop.w/item.pick.crop.h));
    img.alt="";img.decoding="async";img.draggable=false;
    if(url)img.src=url;
    else if(item.pick.sourcePoster)photoThumbnail(img,item.pick,getAsset());
    else{imageItems.set(img,item);observer.observe(img);}
    window.append(img);return window;
  }
  function empty(node){
    for(const img of node.querySelectorAll("img")){observer.unobserve(img);jobs.delete(img);}
    node.replaceChildren();
  }
  function sync(exporting=false){
    const items=ordered(),keys=items.map(keyOf),set=new Set(keys);
    recent=recent.filter(k=>set.has(k));for(const k of keys)if(!seenKeys.has(k))recent.push(k);
    seenKeys.clear();keys.forEach(k=>seenKeys.add(k));
    pairMarks=pairMarks.filter(k=>set.has(k));
    const latest=recent.slice(-3),stampKey=latest.join("|");
    if(stampKey!==oldStack){
      const added=latest.length&&!oldStack.split("|").includes(latest.at(-1));
      const stack=$("basket-stack");empty(stack);
      for(const k of latest){const item=items.find(v=>keyOf(v)===k);if(item)stack.append(mini(item));}
      if(added&&stack.lastElementChild&&animate())stack.lastElementChild.animate(
        [{transform:"translateY(5px) scale(.85) rotate(-6deg)",opacity:0},{transform:"rotate(3deg)",opacity:1}],
        {duration:195,easing:"cubic-bezier(.22,.78,.25,1)"});
      oldStack=stampKey;
    }
    $("tray-export").disabled=exporting||!items.length;$("basket-clear").disabled=exporting||!items.length;
    $("tray-export").textContent=exporting?"导出中…":items.length?"导出全部 "+items.length+" 张":"导出原色图";
    $("tray-compare").disabled=pairMarks.length!==2;
    if(!tray.open)return;
    if(exporting||!$("undo-clear").hidden)clearUndo();
    $("basket-title").textContent="已选照片 · "+items.length+" 张";
    $("tray-caption").textContent=items.length>1?"拖动调整导出顺序，点两张照片进行比较。导出保留取景，不含调色。":items.length?"导出保留取景，不含调色。":"还没有选入照片";
    $("tray-compare").hidden=items.length<2;
    const signature=keys.join("|")+";"+exporting;
    if(signature===oldTray)return;oldTray=signature;
    const settling=!!dragged;
    endDrag();
    const focus=document.activeElement?.closest("[data-key]");
    const previous=new Map();
    if(!settling&&animate()&&items.length)for(const node of list.children){
      if(node.dataset.key)previous.set(node.dataset.key,[node.offsetLeft,node.offsetTop]);
    }
    const focusKey=focus?.dataset.key,action=document.activeElement?.dataset.action;
    // Preserve decoded previews and any in-flight thumbnail requests across reorder/removal.
    const thumbs=new Map();
    for(const node of list.children){
      if(!set.has(node.dataset.key))continue;
      const preview=node.querySelector(".mini-window");
      if(preview){thumbs.set(node.dataset.key,preview);preview.remove();}
    }
    empty(list);
    if(!items.length){list.append(button("回图库挑照片",()=>tray.close()));return;}
    for(const [index,item] of items.entries()){
      const key=keys[index],row=document.createElement("li");row.dataset.key=key;row.draggable=!exporting;
      const toggle=button("",()=>{
        if(pairMarks.includes(key))pairMarks=pairMarks.filter(k=>k!==key);
        else if(pairMarks.length<2)pairMarks.push(key);
        markComparison();
      });
      toggle.className="tray-pick";toggle.dataset.action="mark";
      toggle.append(thumbs.get(key)||mini(item));const check=document.createElement("i");check.setAttribute("aria-hidden","true");toggle.append(check);
      const caption=document.createElement("strong");caption.textContent=String(index+1).padStart(2,"0")+" · "+stamp(item.pick.time)+" · "+item.ratio.label;
      const tools=document.createElement("div");tools.className="tray-tools";
      for(const [d,label] of [[-1,"前移"],[1,"后移"]]){
        const control=button(label,()=>move(key,index+d));control.dataset.action=d<0?"earlier":"later";
        control.disabled=exporting||index+d<0||index+d>=items.length;tools.append(control);
      }
      const drop=button("移除",()=>discard(item,index,row));drop.dataset.action="remove";drop.disabled=exporting;tools.append(drop);
      row.ondragstart=e=>{
        if(exporting){e.preventDefault();return;}
        dragged=key;e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",key);
        list.dataset.dragging="";row.dataset.lifted="";
      };
      row.ondragover=e=>{if(dragged){e.preventDefault();previewOrder(index);}};
      row.ondrop=e=>{e.preventDefault();const from=dragged;if(from&&from!==key)move(from,index);endDrag();};
      row.ondragend=endDrag;
      row.append(toggle,caption,tools);list.append(row);
    }
    markComparison();
    if(previous.size)for(const row of list.children){
      const slot=previous.get(row.dataset.key);if(!slot)continue;
      const x=slot[0]-row.offsetLeft,y=slot[1]-row.offsetTop;
      if(x||y)row.animate([{transform:"translate("+x+"px,"+y+"px)"},{transform:"none"}],{duration:190,easing:"cubic-bezier(.22,.78,.25,1)"});
    }
    if(focusKey&&action)list.querySelector('[data-key="'+CSS.escape(focusKey)+'"] [data-action="'+action+'"]')?.focus({preventScroll:true});
  }
  function openTray(opener){openSheet(tray,opener);oldTray="";sync($("album-download").disabled);}
  $("basket-open").onclick=e=>openTray(e.currentTarget);
  $("tray-export").onclick=()=>{tray.close();$("album-download").click();};
  $("tray-compare").onclick=e=>{
    const items=pairMarks.map(k=>ordered().find(p=>keyOf(p)===k)).filter(Boolean);
    if(items.length===2)openCompare(items[0],e.currentTarget,items);
  };
  tray.addEventListener("close",()=>{if(!tray.open){endDrag();clearUndo();oldTray="";empty($("tray-photos"));onClose?.();}});

  function mobileSide(side){
    pair.dataset.side=side;
    for(const b of $("compare-switch").querySelectorAll("button"))b.setAttribute("aria-pressed",String(b.dataset.side===side));
  }
  for(const b of $("compare-switch").querySelectorAll("button"))b.onclick=()=>mobileSide(b.dataset.side);
  let held=null;
  pair.addEventListener("pointerdown",e=>{
    if(e.pointerType==="mouse"||!right||!matchMedia("(max-width:650px)").matches)return;
    held={id:e.pointerId,side:pair.dataset.side};pair.setPointerCapture(e.pointerId);mobileSide("a");
  });
  function release(e){if(held?.id===e.pointerId){mobileSide(held.side);held=null;}}
  pair.addEventListener("pointerup",release);pair.addEventListener("pointercancel",release);pair.addEventListener("lostpointercapture",release);
  function showSide(side,item){
    const index=side==="a"?0:1;sideJobs[index]?.abort();
    const fig=pair.querySelector('figure[data-side="'+side+'"]'),surface=fig.querySelector("div"),caption=fig.querySelector("figcaption");
    empty(surface);caption.textContent=item?(index?"B 正在比较":"A 留作参照")+" · "+stamp(item.pick.time)+" · "+item.ratio.label:"";
    if(!item)return;
    const control=new AbortController();sideJobs[index]=control;
    const img=new Image();img.alt=caption.textContent;
    const preview=cached(item);if(preview)img.src=preview;
    surface.append(img);
    fullImage(getAsset(),item,control.signal).then(url=>{if(!control.signal.aborted)img.src=url;},()=>{
      if(!control.signal.aborted)caption.append(" · 原图暂不可用");
    });
  }
  function chooseRight(item){
    right=item;showSide("b",right);mobileSide("b");$("compare-keep").disabled=!right;
    pair.dataset.hasRight=String(!!right);$("compare-switch").querySelector('[data-side="b"]').disabled=!right;
    for(const b of film.children){
      b.disabled=b.dataset.key===keyOf(left);b.setAttribute("aria-pressed",String(!!right&&b.dataset.key===keyOf(right)));
    }
  }
  function drawFilm(){
    empty(film);
    for(const item of candidates){
      const key=keyOf(item),b=button("",()=>chooseRight(item));b.dataset.key=key;b.title=stamp(item.pick.time)+" · "+item.ratio.label;
      b.setAttribute("aria-label",b.title);b.append(mini(item));film.append(b);
    }
  }
  function addLabel(){
    const exists=left&&ordered().some(p=>keyOf(p)===keyOf(left));
    $("compare-add").disabled=!left||exists;$("compare-add").textContent=exists?"A 已选入":"将 A 加入已选";
  }
  async function openCompare(item,opener,fixed){
    run?.abort();const control=new AbortController();run=control;const revision=++generation;
    left=item;right=null;candidates=[];empty(film);openSheet(comparison,opener);showSide("a",left);chooseRight(null);addLabel();
    $("compare-title").textContent=fixed?"已选照片对比":"同段照片对比";
    $("compare-scope").textContent=fixed?"交换参照不会改变导出顺序":item.pick.partName||"同一片段";
    $("compare-keep").textContent=fixed?"交换 A 与 B":"将 B 留作参照";
    film.hidden=!!fixed;$("compare-add").hidden=!!fixed;
    $("compare-status").textContent=fixed?"":"正在整理同段候选…";
    try{
      const found=fixed||await alternatives(item,control.signal);control.signal.throwIfAborted();
      const unique=new Map([[keyOf(item),item]]);for(const x of found)if(!unique.has(keyOf(x)))unique.set(keyOf(x),x);
      candidates=[...unique.values()].sort((a,b)=>a.pick.time-b.pick.time);
      if(!fixed)drawFilm();chooseRight(fixed?.[1]||candidates.find(x=>keyOf(x)!==keyOf(left))||null);
      if(!right)mobileSide("a");
      $("compare-status").textContent=right?"":"这一段只有一张可比较的照片。也可以从已选中挑两张。";
    }catch{if(revision===generation&&!control.signal.aborted){mobileSide("a");$("compare-status").textContent="同段候选读取失败，可收起后重试。";}}
  }
  $("compare-add").onclick=()=>{if(left){remember(left);addLabel();}};
  $("compare-keep").onclick=()=>{
    if(!right)return;
    const old=left;left=right;showSide("a",left);const index=candidates.findIndex(x=>keyOf(x)===keyOf(left));
    const remaining=[...candidates.slice(index+1),...candidates.slice(0,index)];
    chooseRight(remaining.find(x=>keyOf(x)!==keyOf(old))||old);addLabel();$("compare-status").textContent="已将 "+stamp(left.pick.time)+" 留作参照";
  };
  comparison.addEventListener("close",()=>{if(comparison.open)return;generation++;run?.abort();sideJobs.forEach(c=>c.abort());empty(film);left=right=null;candidates=[];onClose?.();});
  return {mini,empty,sync,openCompare,openTray,reset(){
    generation++;run?.abort();sideJobs.forEach(c=>c.abort());thumbRun?.abort();jobs.clear();observer.disconnect();
    if(comparison.open)comparison.close();if(tray.open)tray.close();
    endDrag();clearUndo();oldStack=oldTray="";recent=[];pairMarks=[];seenKeys.clear();empty($("basket-stack"));
  }};
}
