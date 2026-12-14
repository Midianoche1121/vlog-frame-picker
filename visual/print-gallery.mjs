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
const pointerMotion=matchMedia("(min-width: 880px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)");

// The original six-blade stop is also the lens. Both the case and the button
// sit outside the text flow so opening the camera never moves the headline.
const stop=heading.querySelector(".aperture-stop");
const shutter=document.createElement("button");
shutter.type="button";
shutter.className="print-shutter";
shutter.setAttribute("aria-label","按下快门，翻到下一张明信片");
shutter.setAttribute("aria-controls",stack.id);
const camera=document.createElementNS("http://www.w3.org/2000/svg","svg");
camera.setAttribute("viewBox","0 0 56 42");
camera.setAttribute("aria-hidden","true");
camera.classList.add("camera-case");
const body=document.createElementNS(camera.namespaceURI,"path");
body.setAttribute("d","M8 10H14L17 5Q18 3 21 3H34Q37 3 38 5L41 10H48Q54 10 54 16V34Q54 40 48 40H8Q2 40 2 34V16Q2 10 8 10Z M8 6H11 M45 16H47");
camera.append(body);
stop.append(camera,shutter);
let clickMotion;
shutter.addEventListener("click",()=>{
  clickMotion?.cancel();
  if(!reduced.matches&&iris?.animate){
    clickMotion=iris.animate([
      {transform:"rotate(15deg) scale(1.15)"},
      {offset:.35,transform:"rotate(50deg) scale(.07)"},
      {transform:"rotate(75deg) scale(1.15)"}
    ],{duration:330,easing:"cubic-bezier(.24,.7,.36,1)"});
  }
  turnTo(wrap(front+1),1,true);
});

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

let front=0,flight=null,pending=null,tiltFrame=0;
const wrap=index=>(index+prints.length)%prints.length;

// Only track the foreground print while the pointer is moving. Use the
// stationary button as the coordinate space, never the transformed image.
let pointerX=0,pointerY=0,tilted=null;
function resetTilt(){
  cancelAnimationFrame(tiltFrame);
  tiltFrame=0;
  tilted?.style.removeProperty("--print-tilt");
  tilted=null;
}
function tilt(){
  tiltFrame=0;
  const {left,top,width,height}=button.getBoundingClientRect();
  if(!width||!height||flight)return;
  const x=(pointerX-left)/width-.5,y=(pointerY-top)/height-.5;
  tilted=prints[front];
  tilted.style.setProperty("--print-tilt","rotateX("+(-3.5*y).toFixed(2)+"deg) rotateY("+(4*x).toFixed(2)+"deg)");
}
button.addEventListener("pointermove",event=>{
  if(!pointerMotion.matches||event.pointerType==="touch"||flight)return;
  pointerX=event.clientX;pointerY=event.clientY;
  if(!tiltFrame)tiltFrame=requestAnimationFrame(tilt);
});
button.addEventListener("pointerleave",resetTilt);
pointerMotion.addEventListener("change",resetTilt);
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
  resetTilt();
  if(flight){
    if(manual)pending={index,direction};
    return;
  }
  if(index===front)return;
  const moving=direction>0?prints[index]:prints[front];
  const animate=index===wrap(front+direction)&&!reduced.matches&&typeof moving.animate==="function";
  if(stack.querySelector("a:focus"))button.focus({preventScroll:true});
  if(animate)moving.classList.add("turning");
  front=index;
  for(const [i,print] of prints.entries()){
    print.dataset.depth=String(wrap(front-i));
    if(animate){print.inert=true;print.setAttribute("aria-hidden","true");}
  }
  if(!animate){present(manual);return;}

  const animation=moving.animate(lift,{duration:610,direction:direction>0?"normal":"reverse",fill:"both"});
  const followers=prints.filter(print=>print!==moving&&Number(print.dataset.depth)<=2).slice(0,2).map((print,i)=>{
    const dx=direction*(i?2.5:4),dy=i?1.5:-2;
    return print.animate([
      {offset:0,translate:"0 0",rotate:"0deg"},
      {offset:.31,translate:dx+"px "+dy+"px",rotate:direction*(i ? .32 : .48)+"deg"},
      {offset:.84,translate:-dx*.36+"px "+(-dy*.4)+"px",rotate:-direction*.18+"deg"},
      {offset:1,translate:"0 0",rotate:"0deg"}
    ],{duration:600+i*16,easing:"cubic-bezier(.3,.65,.35,1)"});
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
  }
  animation.onfinish=animation.oncancel=settle;
}

button.addEventListener("click",event=>{
  if(event.detail&&performance.now()<suppressClickUntil)return;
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
  event.preventDefault();turnTo(index,direction,true);
});

let touch=null,suppressClickUntil=0;
button.addEventListener("pointerdown",event=>{
  if(event.pointerType!=="touch"||!event.isPrimary)return;
  suppressClickUntil=0;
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
  if(document.hidden||reduced.matches){resetTilt();clickMotion?.cancel();pending=null;flight?.finish();}
}
document.addEventListener("visibilitychange",refreshMotion);
reduced.addEventListener("change",refreshMotion);
present(false);

