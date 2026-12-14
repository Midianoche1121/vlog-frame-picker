// Small, local line drawings. The buttons keep their text names for keyboard
// and screen reader access, including when the dock uses compact captions.
const drawings={
  lens:"M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM15 15l6 6M7 10h6m-3-3v6",
  back:"M20 12H4m7-7-7 7 7 7",
  previous:"m15 5-7 7 7 7",next:"m9 5 7 7-7 7",
  expand:"M9 4H5a1 1 0 0 0-1 1v4m11-5h4a1 1 0 0 1 1 1v4M4 15v4a1 1 0 0 0 1 1h4m6 0h4a1 1 0 0 0 1-1v-4",
  restore:"M9 3v6H3m12-6v6h6M3 15h6v6m6 0v-6h6",
  stack:"M4 7.5h13a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2ZM6 4h13a3 3 0 0 1 3 3v8m-15-2 2.3 2.3 4.9-5",
  heart:"M12 20.6 4 13C-2 7.1 6.5-.8 12 5.8 17.5-.8 26 7.1 20 13Z",
  less:"M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM8 12h8",
  split:"M12 2v20M9 5H4.5A1.5 1.5 0 0 0 3 6.5v11A1.5 1.5 0 0 0 4.5 19H9m6-14h4.5A1.5 1.5 0 0 1 21 6.5v11a1.5 1.5 0 0 1-1.5 1.5H15",
  single:"M4.5 5h15A1.5 1.5 0 0 1 21 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5v-11A1.5 1.5 0 0 1 4.5 5ZM8 12h8",
  add:"M6 3h6M6 3a1 1 0 0 0-1 1v17l7-4 7 4V12M18 2v7m-3.5-3.5h7",check:"m4 12 5.3 5.3L20 6.6",
  tune:"M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Zm7 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z",
  save:"M12 3v12m-5-5 5 5 5-5M3.5 15.5V19A1.5 1.5 0 0 0 5 20.5h14a1.5 1.5 0 0 0 1.5-1.5v-3.5",
  more:"M5 12h.01M12 12h.01M19 12h.01",close:"m6 6 12 12M18 6 6 18",
  frames:"M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm2 0v16M17 4v16M3 9h4m10 0h4M3 15h4m10 0h4M7 12h10",
  crop:"M7 3v14h14M3 7h14v14",
  source:"M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM3 17l5-5 4 4 3-3 6 6M17 9a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0Z",
  focus:"M8 4H4v4m12-4h4v4M4 16v4h4m8 0h4v-4M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z",
};
function glyph(name){
  const ns="http://www.w3.org/2000/svg";
  const icon=document.createElementNS(ns,"svg"),path=document.createElementNS(ns,"path");
  icon.setAttribute("viewBox","0 0 24 24");
  icon.setAttribute("aria-hidden","true");
  icon.setAttribute("class","review-icon icon-"+name);
  path.setAttribute("d",drawings[name]);
  icon.append(path);return icon;
}
export function reviewTool(button,name,label,short,description=label){
  if(button.dataset.glyph!==name){
    button.dataset.glyph=name;
    button.replaceChildren(glyph(name),document.createElement("span"));
  }
  const caption=button.lastElementChild;
  if(caption.textContent!==label)caption.textContent=label;
  button.setAttribute("aria-label",description);
  button.title=description;
  if(short)button.dataset.short=short;
}
export function reviewSelection(button,selected){
  button.setAttribute("aria-pressed",String(selected));
  reviewTool(button,selected?"check":"add",selected?"已选中":"加入已选",selected?"已选":"选入",
    selected?"从已选移除（空格）":"加入已选（空格）");
}

// Indices refer to visible groups, never to the model's candidate order.
export function reviewStep(from,delta,length,pinned=-1){
  const next=from+delta===pinned?from+2*delta:from+delta;
  return next>=0&&next<length?next:-1;
}

// The dial walks the same visible order as the arrow keys. Convert through
// an order with the pinned frame removed so dragging back never lands on A.
export function dialStep(from,offset,length,pinned=-1){
  const paired=pinned>=0&&pinned<length;
  const last=length-1-Number(paired);
  if(last<0||from<0||from>=length||from===pinned)return -1;
  const start=from-Number(paired&&from>pinned);
  const target=Math.min(last,Math.max(0,start+offset));
  return target+Number(paired&&target>=pinned);
}

function connectDial(dial,index,length,pinned,film,go,center){
  const indicator=dial.querySelector("i"),value=dial.querySelector("b"),help=dial.querySelector("span");
  const count=length-Number(pinned>=0);
  let drag=null,preview=index,delta=0;
  function paint(i,dragging){
    film.children[preview]?.removeAttribute("data-seeking");
    preview=i;
    const order=i-Number(pinned>=0&&i>pinned);
    indicator.style.transform="rotate("+(order*30-60)+"deg)";
    value.textContent=String(i+1).padStart(2,"0");
    dial.setAttribute("aria-valuenow",String(order+1));
    dial.setAttribute("aria-valuetext","第 "+(i+1)+" 张，共 "+length+" 张");
    help.textContent=dragging?film.children[i].title:"横拖或滚动翻片";
    if(dragging)film.children[i].setAttribute("data-seeking","");
  }
  paint(index,false);
  dial.removeAttribute("aria-disabled");dial.tabIndex=0;
  dial.setAttribute("aria-valuemax",String(count));
  if(count<2){
    dial.setAttribute("aria-disabled","true");dial.tabIndex=-1;
    help.textContent="没有其他候选";return;
  }
  function commit(offset){
    const target=dialStep(index,offset,length,pinned);
    if(target>=0&&target!==index)go(target);
  }
  dial.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0)return;
    dial.setPointerCapture(e.pointerId);
    drag={id:e.pointerId,x:e.clientX};
    dial.toggleAttribute("data-drag",true);
  };
  dial.onpointermove=e=>{
    if(drag?.id!==e.pointerId)return;
    const i=dialStep(index,Math.round((e.clientX-drag.x)/22),length,pinned);
    if(i===preview)return;
    paint(i,true);center(i);
  };
  function finish(e){
    if(drag?.id!==e.pointerId)return;
    const next=e.type==="pointerup"?preview:index;
    drag=null;dial.removeAttribute("data-drag");paint(index,false);
    if(next!==index)go(next);else center();
  }
  dial.onpointerup=dial.onlostpointercapture=dial.onpointercancel=finish;
  dial.onwheel=e=>{
    if(e.ctrlKey||drag)return;
    e.preventDefault();
    delta+=e.deltaY*(e.deltaMode?32:1);
    if(Math.abs(delta)>=42){commit(Math.sign(delta));delta=0;}
  };
  dial.onkeydown=e=>{
    const d={ArrowUp:1,ArrowDown:-1,Home:-length,End:length}[e.key];
    if(d){e.preventDefault();commit(d);}
    // Left/right already go through gallery.navigate, including key repeats.
  };
}

// Reuse the original JPG that is already open. No extra video seek, canvas
// readback or continuously running animation in the scan path.
function connectLoupe(stage,button){
  const photo=stage.querySelector(".photo"),well=photo.closest(".photo-well");
  const lens=document.createElement("div");
  lens.className="review-loupe";lens.setAttribute("aria-hidden","true");lens.hidden=true;
  well.append(lens);
  const render=(event)=>{
    if(lens.hidden)return;
    const r=photo.getBoundingClientRect(),p=well.getBoundingClientRect();
    if(!r.width||!r.height)return;
    const left=r.left-p.left,top=r.top-p.top;
    const x=event?Math.max(0,Math.min(r.width,event.clientX-r.left)):r.width/2;
    const y=event?Math.max(0,Math.min(r.height,event.clientY-r.top)):r.height/2;
    const size=Math.min(220,Math.max(84,r.width*.27),p.width,p.height);
    const cx=Math.min(p.width-size/2,Math.max(size/2,left+x));
    const cy=Math.min(p.height-size/2,Math.max(size/2,top+y));
    const zoom=2.2;
    Object.assign(lens.style,{width:size+"px",height:size+"px",left:cx+"px",top:cy+"px",
      backgroundSize:r.width*zoom+"px "+r.height*zoom+"px",
      backgroundPosition:(size/2+left+x-cx-x*zoom)+"px "+(size/2+top+y-cy-y*zoom)+"px"});
  };
  function toggle(on){
    button.setAttribute("aria-pressed",String(on));
    reviewTool(button,"lens",on?"关放大":"放大镜",on?"关闭":"放大",on?"关闭放大镜":"放大镜，移动查看当前照片细节");
    lens.hidden=!on;
    well.toggleAttribute("data-loupe",on);
    lens.style.backgroundImage=on?'url("'+photo.src+'")':"";
    if(on)render();
  }
  button.onclick=()=>toggle(lens.hidden);
  photo.onpointermove=render;photo.onpointerdown=render;
  photo.addEventListener("load",()=>render());
  toggle(false);
  return ()=>render();
}

export function createReview({dialog,stage,film,go,thumbnail,empty,stamp,itemAt,keyOf,voteOf,openTray}){
  const find=id=>dialog.querySelector("#"+id);
  const anchor=find("review-anchor"),clean=find("review-clean"),restore=find("review-restore");
  for(const control of dialog.querySelectorAll("[data-review-icon]"))control.prepend(glyph(control.dataset.reviewIcon));
  const previous=find("pick-prev"),next=find("pick-next");
  let groups=null,index=-1,pinned=-1,activeKey="",pinnedKey="",selected=null;
  const step=(delta,from=index)=>reviewStep(from,delta,groups.length,pinned);
  const stack=find("review-stack"),tray=find("review-count");
  let stackKey="";
  tray.onclick=()=>openTray(tray);
  function positionFilm(pos=index){
    const b=film.children[pos];
    if(!b||!film.clientWidth)return;
    const x=b.offsetLeft+b.offsetWidth/2-film.clientWidth/2;
    film.scrollLeft=Math.max(0,x);
  }
  new ResizeObserver(()=>positionFilm()).observe(film);
  let repositionLens;
  new ResizeObserver(()=>repositionLens?.()).observe(find("review-board"));
  function markVote(b,vote){
    if(!b)return;
    if(vote)b.dataset.vote=vote;else delete b.dataset.vote;
  }
  function makeFilm(){
    empty(film);
    const fragment=document.createDocumentFragment();
    groups.forEach(([i],pos)=>{
      const item=itemAt(i),b=document.createElement("button");
      b.type="button";b.dataset.key=keyOf(item);
      b.title=(pos+1)+" / "+groups.length+"　"+stamp(item.pick.time);
      b.setAttribute("aria-label","第 "+(pos+1)+" 张　"+stamp(item.pick.time));
      markVote(b,voteOf(item));
      b.append(thumbnail(item));b.onclick=()=>{if(pos!==index&&pos!==pinned)go(pos);};
      fragment.append(b);
    });
    film.append(fragment);
  }
  function sync(set){
    selected=set;
    find("review-total").textContent="已选 "+set.size;
    tray.disabled=!set.size;
    tray.setAttribute("aria-label","查看已选 "+set.size+" 张");
    const latest=Array.from(set.keys()).slice(-3),signature=latest.join("|");
    if(signature!==stackKey){
      empty(stack);stackKey=signature;
      for(const key of latest)stack.append(thumbnail(set.get(key)));
    }
    for(const [i,b] of Array.from(film.children).entries()){
      b.toggleAttribute("data-selected",set.has(i===index?activeKey:i===pinned?pinnedKey:b.dataset.key));
      if(b.disabled!==(i===pinned))b.disabled=i===pinned;
      const current=String(i===index);
      if(b.getAttribute("aria-current")!==current){
        b.setAttribute("aria-current",current);
        b.tabIndex=i===index?0:-1;
      }
    }
  }
  function refresh(){
    const button=find("review-pin"),paired=pinned>=0;
    dialog.toggleAttribute("data-paired",paired);
    anchor.hidden=!paired;
    if(button){
      button.setAttribute("aria-pressed",String(paired));
      reviewTool(button,paired?"single":"split",paired?"结束比较":"固定比较",paired?"结束":"对比",
        paired?"结束比较，保留当前照片":"固定比较，逐张切换另一张照片");
      find("review-lens").disabled=!stage.querySelector("a.download[href]");
      button.disabled=!paired&&(groups.length<2||!stage.querySelector("a.download[href]"));
    }
    const focused=document.activeElement;
    previous.disabled=step(-1)<0;next.disabled=step(1)<0;
    if(focused===previous&&previous.disabled||focused===next&&next.disabled)clean.focus({preventScroll:true});
    sync(selected);
  }
  function clearPin(){
    pinned=-1;pinnedKey="";
    anchor.querySelector("img").removeAttribute("src");
    anchor.querySelector("figcaption").textContent="";
    anchor.hidden=true;
    dialog.removeAttribute("data-paired");
  }
  function togglePin(){
    if(pinned>=0){leaveLayer();return;}
    const url=stage.querySelector("a.download[href]")?.href;
    const dest=step(1)>=0?step(1):step(-1);
    if(!url||dest<0||stage.firstElementChild.inert)return;
    pinned=index;pinnedKey=activeKey;
    const img=anchor.querySelector("img");
    img.src=url;img.alt="固定照片　"+stage.querySelector(".photo").alt;
    anchor.querySelector("figcaption").textContent="A 固定　"+stage.querySelector(".stamp").textContent;
    go(dest);
  }
  let cleanTimer;
  const desktop=matchMedia("(min-width:880px) and (hover:hover)");
  function wakeControls(){
    clearTimeout(cleanTimer);
    restore.removeAttribute("data-idle");
    if(!restore.hidden&&desktop.matches)cleanTimer=setTimeout(()=>{
      if(!restore.hidden&&!restore.matches(":hover,:focus-visible"))restore.setAttribute("data-idle","");
    },1800);
  }
  function watchClean(on){
    clearTimeout(cleanTimer);
    restore.removeAttribute("data-idle");
    for(const event of ["pointermove","keydown","focusin"]){
      if(on)dialog.addEventListener(event,wakeControls,{passive:true});
      else dialog.removeEventListener(event,wakeControls);
    }
    if(on)wakeControls();
  }
  function hideControls(hide){
    if(hide&&find("review-lens")?.getAttribute("aria-pressed")==="true")find("review-lens").click();
    dialog.toggleAttribute("data-clean",hide);
    restore.hidden=!hide;
    watchClean(hide);
    (hide?restore:clean).focus({preventScroll:true});
    if(!hide)positionFilm();
  }
  clean.onclick=()=>hideControls(true);
  restore.onclick=()=>hideControls(false);
  document.addEventListener("keydown",event=>{
    if(!dialog.open||(!dialog.contains(event.target)&&event.target!==document.body)||document.querySelector("dialog[open]:not(#photo-preview)"))return;
    if(event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||event.isComposing||
       event.target.closest("input,textarea,select,[contenteditable=true]")||dialog.hasAttribute("data-closing"))return;
    if(event.key==="Escape"&&find("review-lens")?.getAttribute("aria-pressed")==="true"){
      event.preventDefault();find("review-lens").click();
    }else if(event.key==="Escape"&&(!restore.hidden||pinned>=0)){
      event.preventDefault();
      if(!event.repeat)leaveLayer();
    }else if(event.key.toLowerCase()==="h"){
      event.preventDefault();
      if(!event.repeat)hideControls(restore.hidden);
    }else if(event.key===" "){
      event.preventDefault();
      if(!event.repeat&&!stage.firstElementChild?.inert)stage.querySelector(".viewer-add")?.click();
    }
  });
  function leaveLayer(){
    if(!restore.hidden)hideControls(false);
    else {clearPin();connectDial(find("review-dial"),index,groups.length,pinned,film,go,positionFilm);refresh();}
  }
  // Back gestures can also trigger the native dialog cancel.
  dialog.addEventListener("cancel",event=>{
    if(restore.hidden&&pinned<0)return;
    event.preventDefault();event.stopImmediatePropagation();
    leaveLayer();
  },true);
  function reset(){
    repositionLens=null;clearPin();empty(film);empty(stack);stackKey="";groups=null;index=-1;activeKey="";
    watchClean(false);dialog.removeAttribute("data-clean");restore.hidden=true;
  }
  return {
    step,sync,reset,refresh,
    updateVote(item,vote){
      if(activeKey===keyOf(item))markVote(film.children[index],vote);
    },
    show(list,pos,key,basket){
      if(groups!==list){reset();groups=list;makeFilm();}
      index=pos;activeKey=key;selected=basket;
      find("review-pin").onclick=togglePin;
      repositionLens=connectLoupe(stage,find("review-lens"));
      connectDial(find("review-dial"),index,groups.length,pinned,film,go,positionFilm);
      markVote(film.children[index],stage.querySelector(".vote-actions [aria-pressed=true]")?.dataset.vote);
      refresh();positionFilm();
    }
  };
}
