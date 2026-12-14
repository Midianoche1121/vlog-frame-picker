import {prepareImport} from "./video-io.mjs";

// Bind native file selection without waiting for the vision or gallery code.
const $=id=>document.getElementById(id);
const intake=$("intake"), picker=$("file"), message=$("intake-error");
let chosen, ticket=0, depth=0, attempts=0, ready, opening;
const fresh=new URLSearchParams(location.search).get("fresh")==="1";
$("fresh-intro").hidden=!fresh;
const openPicker=()=>picker.click();
$("intake-import").onclick=openPicker;
$("import").onclick=openPicker;
function loading(file){
  $("import-filename").textContent=file.name;
  $("import-message").textContent="正在打开选片台…";
  $("import-decisions").hidden=true;
  $("import-state").hidden=false;
  document.body.classList.add("importing");
  $("cancel-import").focus({preventScroll:true});
}
function idle(){
  $("import-state").hidden=true;
  document.body.classList.remove("importing");
}
$("cancel-import").onclick=()=>{
  ++ticket;opening?.close();opening=null;chosen=null;idle();$("intake-import").focus();
};
async function launch(file){
  const id=++ticket;
  opening?.close();
  const source=opening=file?prepareImport(file):null;
  chosen=file;message.hidden=true;$("restart-app").hidden=true;
  if(!ready&&file)loading(file);
  try{
    // A new URL can recover a failed entry request without discarding the File.
    ready??=await import("./photo-workspace.mjs?edition=119"+(attempts?"&retry="+attempts:""));
  }catch{
    source?.close();
    attempts++;
    if(id!==ticket)return;
    opening=null;idle();
    message.textContent="选片台未能加载，请检查网络后重试。";
    message.hidden=false;
    const retry=$("restart-app");retry.hidden=false;
    retry.textContent=attempts>1?"刷新页面后重新选择":"重新加载";
    retry.onclick=()=>attempts>1?location.reload():launch(chosen);
    retry.focus();
    return;
  }
  if(id!==ticket){source?.close();return;}
  opening=null;chosen=null;
  if(file)await ready.importVideo(file,source);
}
picker.onchange=()=>{const file=picker.files[0];picker.value="";if(file)launch(file);};
const files=e=>Array.from(e.dataTransfer?.types||[]).includes("Files");
function clear(){depth=0;intake.classList.remove("is-over");}
intake.addEventListener("dragenter",e=>{if(files(e)){e.preventDefault();depth++;intake.classList.add("is-over");}});
intake.addEventListener("dragover",e=>{if(files(e)){e.preventDefault();e.dataTransfer.dropEffect="copy";}});
intake.addEventListener("dragleave",()=>{if(--depth<=0)clear();});
intake.addEventListener("drop",e=>{e.preventDefault();clear();if(e.dataTransfer.files[0])launch(e.dataTransfer.files[0]);});
if(["taste","calibrate"].includes(new URLSearchParams(location.search).get("view")))launch(null);

// The preview uses the credited home photographs, never the user's video or history.
const example=$("sample-dialog"), picture=$("sample-photo");
const prints=[...document.querySelectorAll(".archive-print")];
// Precomputed inspectPart crops for the 1200 × 800 photographs. Each tuple
// contains the left offsets for 600 × 800 and 800 × 800, then the 16:9 top.
const examples=[[1,365,181,125],[4,348,267,125],[5,100,67,0]];
let index=0;
function showExample(){
  const [n,portrait,square,wide]=examples[index],print=prints[n],img=print.querySelector("img");
  const [x,y]=({portrait:[portrait/600, .5],square:[square/400,.5],wide:[.5,wide/125]})[example.dataset.format]||[.5,.5];
  if(picture.src!==img.src){
    picture.src=img.src;
    picture.alt=img.alt;
    if(example.open&&picture.animate&&matchMedia("(min-width:880px) and (prefers-reduced-motion:no-preference)").matches)
      picture.animate([{opacity:.68},{opacity:1}],{duration:180,easing:"ease-out"});
  }
  picture.style.objectPosition=100*x+"% "+100*y+"%";
  $("sample-caption").textContent=print.querySelector("figcaption span").textContent;
  const source=print.querySelector("figcaption a");
  $("sample-source").href=source.href;$("sample-source").textContent=source.textContent+" ↗";
  for(const [i,b] of Array.from($("sample-list").children).entries())b.setAttribute("aria-pressed",String(i===index));
}
examples.forEach(([n],i)=>{
  const b=document.createElement("button"),img=prints[n].querySelector("img").cloneNode();
  b.type="button";b.append(img);b.onclick=()=>{if(i!==index){index=i;showExample();}};$("sample-list").append(b);
});
$("open-sample").onclick=()=>{showExample();example.showModal();};
$("sample-use").onclick=()=>{example.close();openPicker();};
$("sample-formats").onclick=e=>{
  const btn=e.target.closest("button[data-format]");
  if(!btn||example.dataset.format===btn.dataset.format)return;
  for(const b of $("sample-formats").children)b.setAttribute("aria-pressed",String(btn===b));
  example.dataset.format=btn.dataset.format;showExample();
};

