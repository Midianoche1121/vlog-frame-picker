import {looks,controls,measureColor,recipeFor,recommendLook,colorTransform,applyColor,colorNote,isOriginal} from "./photo-color.mjs";
import {openSheet} from "./photo-interactions.mjs?edition=101";

const el=id=>document.getElementById(id),dialog=el("retouch");
const ctx=canvas=>canvas.getContext("2d",{alpha:false,willReadFrequently:true});
const saved=new WeakMap(),previews=new Map(),sliders=new Map();
const groupButtons=new Map();
const collections=new Map();
for(const look of looks.filter(look=>look.group)){
  if(!collections.has(look.group))collections.set(look.group,[]);
  collections.get(look.group).push(look.id);
}
let editor=null,paintId=0;
function action(id,label,before){
  const button=document.createElement("button");
  button.type="button";button.id=id;button.textContent=label;
  el(before).before(button);return button;
}
const hold=action("ret-hold","按住看原色","ret-compare-toggle");
const undo=action("ret-undo","撤销切换","ret-auto");
hold.setAttribute("aria-pressed","false");undo.disabled=true;
const resetTip=document.createElement("p");
resetTip.id="ret-adjust-tip";resetTip.textContent="双击名称还原单项 · 方向键微调";
el("ret-sliders").before(resetTip);
const nextFrame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
function tile(width,height){
  const c=document.createElement("canvas");c.width=width;c.height=height;return c;
}
function syncDivider() {
  const enabled=!el("ret-comparison").hidden;
  const v=enabled?Number(el("ret-compare").value):0;
  el("ret-frame").style.setProperty("--cut",v+"%");
  el("ret-line").hidden=!enabled||v===0||v===100;
  el("ret-compare-toggle").setAttribute("aria-pressed",String(enabled));
  const description=v===0?"整张精修":v===100?"整张原色":"左侧原色 "+v+"%，右侧精修";
  el("ret-split").textContent=enabled?"拖动照片上的分界线，对照原色与精修":"整张显示精修效果";
  el("ret-compare").setAttribute("aria-valuetext",description);
  el("ret-comparison").querySelector(".tag-before").hidden=v<18;
  el("ret-comparison").querySelector(".tag-after").hidden=v>82;
  el("ret-compare-toggle").textContent="分屏对照";
}
// The proof never enters state, saved recipes, undo history or the export pipeline.
// Keep one reusable scratch buffer at preview resolution. The committed pixels
// remain available for an immediate restore, even when the pointer moves rapidly.
function render(v,state,pixels){
  pixels.data.set(v.source.data);
  ctx(el("ret-result")).putImageData(applyColor(pixels,colorTransform(state),v.pick.faceBox),0,0);
}
function cancelProof(v){
  if(!v?.proof)return;
  clearTimeout(v.proof.timer);
  if(v.proof.shown){
    ctx(el("ret-result")).putImageData(v.committed,0,0);
    el("ret-current").textContent=v.caption;
    delete el("ret-current").dataset.preview;
  }
  v.proof=null;
}
function sameRecipe(a,b){
  return a.id===b.id&&controls.every(c=>a[c.key]===b[c.key]);
}
function preview(look){
  const v=editor;
  if(!v?.source||el("ret-save").disabled||v.holding||v.proof?.id===look.id)return;
  cancelProof(v);
  // Clicking the active preset resets its manual adjustments. Preview that
  // same reset on hover, including when the current strength is zero.
  if(look.id===v.state.id&&sameRecipe(v.state,recipeFor(look.id,v.stats)))return;
  const proof={id:look.id};v.proof=proof;
  proof.timer=setTimeout(()=>{
    if(editor!==v||v.proof!==proof||!v.committed||!dialog.open||dialog.hasAttribute("data-closing")||document.hidden)return;
    v.scratch??=new ImageData(v.source.width,v.source.height);
    render(v,recipeFor(look.id,v.stats),v.scratch);
    proof.shown=true;
    el("ret-current").textContent="预览 · "+look.name;
    el("ret-current").dataset.preview="";
  },180);
}
function showOriginal(active){
  const v=editor;if(!v?.source||!!v.holding===active)return;
  cancelProof(v);v.holding=active;
  el("ret-frame").toggleAttribute("data-original",active);
  hold.setAttribute("aria-pressed",String(active));
  el("ret-current").textContent=active?"原色":v.caption;
}
hold.onpointerdown=e=>{
  if(e.isPrimary&&e.button===0){hold.setPointerCapture(e.pointerId);showOriginal(true);}
};
hold.onpointerup=hold.onpointercancel=hold.onlostpointercapture=hold.onblur=()=>showOriginal(false);
hold.onkeydown=hold.onkeyup=e=>{
  if(e.key===" "||e.key==="Enter"){e.preventDefault();showOriginal(e.type==="keydown");}
};
function endPreview(){cancelProof(editor);showOriginal(false);}
window.addEventListener("blur",endPreview);
document.addEventListener("visibilitychange",()=>{if(document.hidden)endPreview();});
function displayValue(control,value){
  if(control.key==="exposure")return (value>0?"+":"")+value.toFixed(2)+" EV";
  if(control.key==="strength")return value+"%";
  return (value>0?"+":"")+value;
}
function settingsChanged(alreadyPainted=false){
  const v=editor;if(!v?.source)return;
  endPreview();
  v.revision++;saved.set(v.pick,{...v.state});if(v.revision>1)v.onEdit?.({...v.state});el("ret-status").textContent="";
  for(const [id,{button}] of previews)button.setAttribute("aria-pressed",String(id===v.state.id));
  const style=looks.find(look=>look.id===v.state.id);
  const defaults=recipeFor(style.id,v.stats);
  const title=style.id==="original"&&!isOriginal(v.state)?"手动精修":style.name;
  v.caption=v.state.strength===0?"原色 · 强度 0%":title+(style.id==="original"?"":" · "+v.state.strength+"%");
  el("ret-current").textContent=v.caption;
  undo.disabled=!v.previous;
  el("ret-strength").toggleAttribute("data-zero",v.state.strength===0);
  for(const [key,{input,out,control,row}] of sliders){
    const disabled=v.state.id==="mono" && (key==="saturation"||key==="warmth");
    input.disabled=disabled||(key!=="strength"&&v.state.strength===0);
    input.value=String(v.state[key]);out.value=disabled?"黑白":displayValue(control,v.state[key]);
    row.toggleAttribute("data-adjusted",v.state[key]!==defaults[key]);
  }
  el("ret-note").textContent=v.state.strength===0?"已保留手动参数，调高风格强度后可继续调整。":colorNote(v.state,v.stats,v.pick);
  cancelAnimationFrame(paintId);
  if(alreadyPainted)return;
  paintId=requestAnimationFrame(()=>{
    if(editor!==v)return;
    v.committed??=new ImageData(v.source.width,v.source.height);
    render(v,v.state,v.committed);
  });
}
function choose(id,group){
  const v=editor;if(!v?.stats)return;
  // Promote an exact preview without processing the photo a second time.
  const alreadyPainted=v.proof?.shown&&v.proof.id===id;
  if(alreadyPainted)[v.committed,v.scratch]=[v.scratch,v.committed];
  endPreview();
  const next=recipeFor(id,v.stats);
  if(sameRecipe(v.state,next)){
    if(group)showGroup(group);
    return;
  }
  const visible=el("ret-styles").contains(previews.get(v.state.id).button);
  const priorGroup=visible?v.group:looks.find(look=>look.id===v.state.id).group||"精选";
  v.previous={state:{...v.state},group:priorGroup};
  v.state=next;
  if(group)showGroup(group);
  settingsChanged(alreadyPainted);
}
undo.onclick=()=>{
  const v=editor;if(!v?.previous)return;
  const {state,group}=v.previous;v.previous=null;v.state=state;
  showGroup(group);settingsChanged();
};
function showGroup(group){
  const v=editor;if(!v?.thumbSource)return;
  cancelProof(v);v.group=group;
  const suggested=recommendLook(v.pick,v.stats);
  const accents=v.pick.genre==="food"?["toast","market","leak","teal","pop"]:
    v.pick.genre==="portrait"?["petal","silver","garnet","leak","riso"]:["dusk","pine","infrared","neon","cyanotype"];
  const ids=group==="精选"?[...new Set([suggested,...accents,"original"])]:collections.get(group);
  for(const [key,b] of groupButtons)b.setAttribute("aria-pressed",String(key===group));
  el("ret-styles").replaceChildren(...ids.map(id=>{
    const {button,thumb}=previews.get(id);
    if(!v.drawn.has(id)){
      const source=v.thumbSource;
      thumb.width=source.width;thumb.height=source.height;
      const pixels=new ImageData(new Uint8ClampedArray(source.data),source.width,source.height);
      ctx(thumb).putImageData(applyColor(pixels,colorTransform(recipeFor(id,v.stats)),v.pick.faceBox),0,0);
      v.drawn.add(id);
    }
    return button;
  }));
}
for(const group of ["精选",...collections.keys()]){
  const button=document.createElement("button");button.type="button";button.textContent=group;
  button.onclick=()=>showGroup(group);el("ret-groups").append(button);groupButtons.set(group,button);
}
for(const look of looks){
  const button=document.createElement("button"),thumb=tile(86,52),name=document.createElement("span");
  button.type="button";button.className="ret-look";button.dataset.look=look.id;button.onclick=()=>choose(look.id);
  button.onpointerenter=e=>{if(e.pointerType==="mouse"&&!e.buttons)preview(look);};
  button.onfocus=()=>{if(button.matches(":focus-visible"))preview(look);};
  button.onpointerleave=button.onpointercancel=button.onblur=()=>{
    if(editor?.proof?.id===look.id)cancelProof(editor);
  };
  name.textContent=look.name;thumb.setAttribute("aria-hidden","true");button.append(thumb,name);
  previews.set(look.id,{button,thumb});
}
for(const control of controls){
  const row=document.createElement("label"),name=document.createElement("span"),out=document.createElement("output"),input=document.createElement("input");
  name.textContent=control.name;input.type="range";input.min=control.min;input.max=control.max;input.step=control.step;input.id="adj-"+control.key;
  row.htmlFor=input.id;row.append(name,out,input);input.oninput=()=>{
    if(!editor?.source)return;editor.state={...editor.state,[control.key]:input.valueAsNumber};settingsChanged();
  };
  name.title="双击还原"+control.name;input.setAttribute("aria-label",control.name);
  function reset(){
    const v=editor;if(!v?.source||input.disabled)return;
    const value=recipeFor(v.state.id,v.stats)[control.key];
    if(value!==v.state[control.key]){input.value=String(value);input.oninput();}
  }
  name.ondblclick=reset;
  input.onkeydown=e=>{if(e.key==="Delete"||e.key==="Backspace"){e.preventDefault();reset();}};
  el(control.key==="strength"?"ret-strength":"ret-sliders").append(row);sliders.set(control.key,{input,out,control,row});
}
const divider=el("ret-compare");
const panel=dialog.querySelector(".ret-controls");
el("ret-details").ontoggle=()=>{
  if(!el("ret-details").open||!dialog.open||panel.scrollHeight<=panel.clientHeight)return;
  panel.scrollTo({
    top:panel.scrollTop+el("ret-strength").getBoundingClientRect().top-panel.getBoundingClientRect().top-14,
    behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"
  });
};
let grabOffset=0;
divider.oninput=syncDivider;
function setDividerFromPointer(event){
  const bounds=el("ret-frame").getBoundingClientRect();
  divider.value=String(Math.round(Math.min(1,Math.max(0,(event.clientX+grabOffset-bounds.left)/bounds.width))*100));
  syncDivider();
}
divider.onpointerdown=event=>{
  if(!event.isPrimary || event.button!==0)return;
  const bounds=el("ret-frame").getBoundingClientRect();
  const offset=bounds.left+bounds.width*Number(divider.value)/100-event.clientX;
  grabOffset=event.pointerType!=="mouse"&&Math.abs(offset)<=26?offset:0;
  event.preventDefault();divider.focus({preventScroll:true});divider.setPointerCapture(event.pointerId);
  setDividerFromPointer(event);
};
divider.onpointermove=event=>{if(divider.hasPointerCapture(event.pointerId))setDividerFromPointer(event);};
divider.onpointerup=event=>{
  if(divider.hasPointerCapture(event.pointerId)){setDividerFromPointer(event);divider.releasePointerCapture(event.pointerId);}
};
divider.addEventListener("lostpointercapture",()=>{grabOffset=0;});
el("ret-compare-toggle").onclick=()=>{el("ret-comparison").hidden=!el("ret-comparison").hidden;syncDivider();};
el("ret-auto").onclick=()=>{if(editor?.stats)choose(recommendLook(editor.pick,editor.stats),"精选");};
el("ret-reset").onclick=()=>choose("original","精选");
function teardown(){
  endPreview();undo.disabled=true;
  // The preset buttons are reused across photos. Release their old bitmaps
  // on close, including those belonging to a group no longer in the DOM.
  if(editor)for(const id of editor.drawn){
    const {thumb}=previews.get(id);thumb.width=thumb.height=1;
  }
  editor=null;cancelAnimationFrame(paintId);el("ret-save").disabled=true;
  el("ret-save").textContent="下载精修 JPG";
  for(const id of ["ret-base","ret-result"]){const c=el(id);c.width=c.height=1;}
}
dialog.addEventListener("close",()=>{if(!dialog.open)teardown();});
export function closeRetouch(){if(dialog.open)dialog.close();teardown();}

export async function openRetouch({pick,source,name,label,filename,timeLabel,opener,recipe,onEdit}){
  closeRetouch();
  if(recipe&&looks.some(l=>l.id===recipe.id))saved.set(pick,{...recipe});
  const v={pick,filename,onEdit,url:source,revision:0,drawn:new Set()};editor=v;
  panel.inert=true;
  el("ret-title").textContent="照片精修";el("ret-meta").textContent=timeLabel+" · "+label+" · "+pick.crop.w+" × "+pick.crop.h+" px";el("ret-meta").title=name;
  el("ret-status").textContent="正在读取原色照片…";el("ret-note").textContent="";el("ret-details").open=false;
  el("ret-comparison").hidden=true;el("ret-compare").value=50;syncDivider();el("ret-current").textContent="";
  el("ret-styles").replaceChildren();el("ret-save").disabled=true;openSheet(dialog,opener);panel.scrollTop=0;
  try{
    v.img=new Image();v.img.src=source;await v.img.decode();
    if(v!==editor)return;
    const k=Math.min(1,740/Math.max(v.img.naturalWidth,v.img.naturalHeight));
    const w=Math.max(1,Math.round(v.img.naturalWidth*k)),h=Math.max(1,Math.round(v.img.naturalHeight*k));
    for(const id of ["ret-base","ret-result"]){el(id).width=w;el(id).height=h;}
    el("ret-frame").style.setProperty("--img-ratio",String(w/h));
    const original=ctx(el("ret-base"));original.drawImage(v.img,0,0,w,h);v.source=original.getImageData(0,0,w,h);
    v.stats=measureColor(v.source,pick.faceBox);v.state=saved.get(pick)||recipeFor(recommendLook(pick,v.stats),v.stats);
    const scale=Math.min(1,200/Math.max(w,h));
    const small=tile(Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale))),c=ctx(small);
    c.drawImage(el("ret-base"),0,0,small.width,small.height);v.thumbSource=c.getImageData(0,0,small.width,small.height);
    const previous=looks.find(style=>style.id===v.state.id);
    showGroup(saved.has(pick)&&previous.group?previous.group:"精选");
    panel.inert=false;el("ret-save").disabled=false;settingsChanged();
  }catch{if(v===editor)el("ret-status").textContent="照片读取失败，请关闭后重新打开。";}
}
function jpeg(c){return new Promise((ok,fail)=>c.toBlob(b=>b?ok(b):fail(Error("浏览器未能编码 JPG。")),"image/jpeg",.96));}
el("ret-save").onclick=async()=>{
  const v=editor;if(!v?.source)return;
  endPreview();v.scratch=null;
  const revision=v.revision,state={...v.state};el("ret-save").disabled=true;el("ret-save").textContent="正在导出…";el("ret-status").textContent="";
  const current=()=>v===editor&&revision===v.revision&&dialog.open&&!dialog.hasAttribute("data-closing");
  let temporary=null,output;
  try {
    let href=v.url;
    if(!isOriginal(state)){
      await nextFrame();if(!current())return;
      const w=v.img.naturalWidth,h=v.img.naturalHeight;output=tile(w,h);
      const c=ctx(output);c.drawImage(v.img,0,0);
      const transform=colorTransform(state),rows=Math.max(12,Math.floor(180000/w));
      for(let y=0;y<h;y+=rows){
        if(!current())return;
        const strip=c.getImageData(0,y,w,Math.min(h-y,rows));
        c.putImageData(applyColor(strip,transform,v.pick.faceBox,y,h),0,y);
        await nextFrame();
      }
      if(!current())return;
      const blob=await jpeg(output);if(!current())return;
      temporary=URL.createObjectURL(blob);href=temporary;
    }
    if(!current())return;
    const a=document.createElement("a"),look=looks.find(l=>l.id===state.id);
    a.href=href;a.download=v.filename.replace(/\.jpg$/i,"")+"_"+(isOriginal(state)?"原色":look.id==="original"?"手动精修":look.name)+".jpg";
    document.body.append(a);a.click();a.remove();
    el("ret-status").textContent="已生成 "+v.img.naturalWidth+" × "+v.img.naturalHeight+" JPG。";
  }catch(error){if(v===editor)el("ret-status").textContent=error.message||"导出失败，请重试。";}
  finally{
    if(output)output.width=output.height=1;
    if(temporary)setTimeout(()=>URL.revokeObjectURL(temporary),60000);
    if(v===editor){
      el("ret-save").disabled=false;el("ret-save").textContent="下载精修 JPG";
      if(revision!==v.revision)el("ret-status").textContent="参数已更改，请重新下载。";
    }
  }
};
