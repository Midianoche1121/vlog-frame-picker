const stack=document.getElementById("print-stack");
const prints=[...stack.querySelectorAll(".archive-print")];
const button=document.getElementById("turn-print");
const page=document.getElementById("print-page");
const description=document.getElementById("print-current");
const heading=document.getElementById("intake-title");
heading.addEventListener("animationend",event=>{
  if(event.animationName==="ink-underline")heading.dataset.marked="";
});
const reduced=matchMedia("(prefers-reduced-motion: reduce)");
const iris=heading.querySelector(".aperture-iris");
if(!reduced.matches && iris?.animate){
  const settle=iris.animate([
    {transform:"scale(1.24) rotate(-5deg)"},
    {transform:"scale(.96) rotate(1deg)",offset:.76},
    {transform:"none"}
  ],{duration:260,delay:300,easing:"cubic-bezier(.36,0,.28,1)",fill:"backwards"});
  const honorMotionPreference=()=>{if(reduced.matches)settle.cancel();};
  reduced.addEventListener("change",honorMotionPreference);
  settle.finished.catch(()=>{}).finally(()=>reduced.removeEventListener("change",honorMotionPreference));
}
const hoverDevice=matchMedia("(any-hover: hover)");

const poses=getComputedStyle(stack);
const restingShadow=poses.getPropertyValue("--paper-shadow").trim();
const liftedShadow="0 4px 8px #34352c16, 0 20px 32px -12px #30352965";
const edge="translate(62%,-8%) rotate(-1deg) perspective(1100px) rotateY(-87deg) rotateX(2deg) scale(.985)";
// Change the paper order when the moving print is edge-on and clear of the stack.
const aboveStack=String(prints.length+1);
const lift=[
  {offset:0,transform:poses.getPropertyValue("--back-pose"),boxShadow:restingShadow,zIndex:"0",easing:"cubic-bezier(.43,0,.73,.50)"},
  {offset:.26,transform:"translate(23%,-5%) rotate(2deg) perspective(1100px) rotateY(-42deg) rotateX(3deg) scale(.978)",boxShadow:liftedShadow,zIndex:"0",easing:"cubic-bezier(.35,.35,.55,1)"},
  {offset:.49,transform:edge,boxShadow:liftedShadow,zIndex:"0"},
  {offset:.50,transform:edge,boxShadow:liftedShadow,zIndex:aboveStack,easing:"cubic-bezier(.36,0,.60,.66)"},
  {offset:.72,transform:"translate(27%,-8%) rotate(-3.4deg) perspective(1100px) rotateY(-50deg) rotateX(5deg) scale(1.008)",boxShadow:liftedShadow,zIndex:aboveStack,easing:"cubic-bezier(.22,.60,.33,1)"},
  {offset:.91,transform:"translate(-.55%,-.35%) rotate(-1.6deg) perspective(1100px) rotateY(1.8deg) rotateX(.5deg) scale(1.001)",boxShadow:restingShadow,zIndex:aboveStack,easing:"ease-out"},
  {offset:1,transform:poses.getPropertyValue("--front-pose"),boxShadow:restingShadow,zIndex:aboveStack}
];

let front=0,flight=null,pending=null,hovering=false,timer;
const wrap=index=>(index+prints.length)%prints.length;

function scheduleHover(delay=1650){
  clearTimeout(timer);
  if(!hovering||flight||document.hidden||reduced.matches||!hoverDevice.matches)return;
  timer=setTimeout(()=>{
    if(hovering&&!document.hidden&&stack.getClientRects().length&&!stack.querySelector("a:focus"))
      turnTo(wrap(front+1),1,false);
  },delay);
}
function present(manual){
  prints.forEach((print,index)=>{
    print.inert=index!==front;
    if(print.inert)print.setAttribute("aria-hidden","true");
    else print.removeAttribute("aria-hidden");
  });
  const title=prints[front].querySelector("figcaption span").textContent;
  page.textContent=String(front+1).padStart(2,"0")+" / "+String(prints.length).padStart(2,"0");
  description.setAttribute("aria-live",manual?"polite":"off");
  description.textContent="第 "+(front+1)+" 张，共 "+prints.length+" 张，"+title+"。";
}

function turnTo(index,direction,manual){
  clearTimeout(timer);
  if(flight){
    if(manual)pending={index,direction};
    return;
  }
  if(index===front){scheduleHover();return;}
  const moving=direction>0?prints[index]:prints[front];
  const animate=index===wrap(front+direction)&&!reduced.matches&&typeof moving.animate==="function";
  if(stack.querySelector("a:focus"))button.focus({preventScroll:true});
  if(animate)moving.classList.add("turning");
  front=index;
  for(const [i,print] of prints.entries()){
    print.dataset.depth=String(wrap(front-i));
    if(animate){print.inert=true;print.setAttribute("aria-hidden","true");}
  }
  if(!animate){present(manual);scheduleHover();return;}

  const animation=moving.animate(lift,{duration:940,direction:direction>0?"normal":"reverse",fill:"both"});
  const followers=prints.filter(print=>print!==moving&&Number(print.dataset.depth)<=2).slice(0,2).map((print,i)=>{
    const dx=direction*(i?2.5:4),dy=i?1.5:-2;
    return print.animate([
      {offset:0,translate:"0 0",rotate:"0deg"},
      {offset:.31,translate:dx+"px "+dy+"px",rotate:direction*(i ? .32 : .48)+"deg"},
      {offset:.84,translate:-dx*.36+"px "+(-dy*.4)+"px",rotate:-direction*.18+"deg"},
      {offset:1,translate:"0 0",rotate:"0deg"}
    ],{duration:975+i*35,easing:"cubic-bezier(.3,.65,.35,1)"});
  });
  flight=animation;
  function settle(){
    if(flight!==animation)return;
    flight=null;
    animation.onfinish=animation.oncancel=null;
    animation.cancel();
    if(reduced.matches||document.hidden)followers.forEach(follower=>follower.cancel());
    moving.classList.remove("turning");
    present(manual);
    const follow=pending;pending=null;
    if(follow)turnTo(follow.index,follow.direction,true);
    else scheduleHover();
  }
  animation.onfinish=animation.oncancel=settle;
}

// The button stays still under the sheets. Moving edges never retrigger hover;
// moving onto the photographer's link gives the reader time to follow it.
button.addEventListener("pointerenter",event=>{
  if(event.pointerType==="touch"||!hoverDevice.matches)return;
  hovering=true;scheduleHover(300);
});
button.addEventListener("pointerleave",()=>{hovering=false;clearTimeout(timer);});
button.addEventListener("click",event=>{
  if(event.detail&&performance.now()<suppressClickUntil)return;
  if(!event.detail)hovering=false;
  turnTo(wrap(front+1),1,true);
});
button.addEventListener("keydown",event=>{
  if(event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
  let index,direction=1;
  switch(event.key){
    case "ArrowLeft": direction=-1;index=wrap(front-1);break;
    case "ArrowRight": index=wrap(front+1);break;
    case "Home": index=0;break;
    case "End": index=prints.length-1;break;
    default:return;
  }
  event.preventDefault();hovering=false;turnTo(index,direction,true);
});

let touch=null,suppressClickUntil=0;
button.addEventListener("pointerdown",event=>{
  if(event.pointerType!=="touch"||!event.isPrimary)return;
  hovering=false;clearTimeout(timer);suppressClickUntil=0;
  touch={id:event.pointerId,x:event.clientX,y:event.clientY};
});
button.addEventListener("pointerup",event=>{
  if(!touch||touch.id!==event.pointerId)return;
  const dx=event.clientX-touch.x,dy=event.clientY-touch.y;touch=null;
  if(Math.abs(dx)<35||Math.abs(dx)<Math.abs(dy)*1.5)return;
  suppressClickUntil=performance.now()+450;
  const direction=dx<0?1:-1;turnTo(wrap(front+direction),direction,true);
});
button.addEventListener("pointercancel",()=>{touch=null;});

function refreshMotion(){
  if(document.hidden||reduced.matches){clearTimeout(timer);pending=null;flight?.finish();}
  else scheduleHover(300);
}
document.addEventListener("visibilitychange",refreshMotion);
reduced.addEventListener("change",refreshMotion);
hoverDevice.addEventListener("change",()=>scheduleHover(300));
present(false);
